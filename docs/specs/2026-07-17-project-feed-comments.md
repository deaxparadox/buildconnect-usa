# Project Feed — Comments — Design Spec

**Branch:** `feature/project-feed-comments` (base: `master`)

## Problem

Sub-project 3 of 4 in the Project Feed series (core browsing and likes shipped 2026-07-17; saves remains). Users should be able to comment on a project shown in `/feed`.

## Goal

A per-project comment thread: anyone can read comments (matching the feed's own ungated trust level), signed-in users can post and delete their own, admins can delete any comment as a moderation backstop.

## Non-Goals

- No editing an existing comment — delete and repost instead, keeping this simpler than Reviews (which needed edit because a review is one-per-pair and worth preserving history via `updated_at`; a comment is cheap to just redo).
- No comments on the contractor profile page's own Projects section (`ContractorProjectsSection`) — feed-only for this sub-project, matching the likes sub-project's identical scope decision. Can extend later the same way.
- No notifications on being commented on — deferred to the separate, later "Notifications" V1.1+ item.
- No comment-count badge on directory cards (`/contractors`) — a second surface, not needed to deliver the core feature (same reasoning Reviews used for its own rating badge).
- No pagination within a single project's comment list — matches Reviews' "no pagination in V1, revisit if it ever matters" call. A brand-new feed feature won't have deep comment threads yet.
- No optimistic UI update — same convention as likes: the action disables while the RPC round-trips, then local state updates from the real response.

## Design

### 1. New table: `project_comments`

Zero direct grants — RPC-only, following the same convention as `project_likes`.

```sql
create table public.project_comments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  comment text not null check (length(trim(comment)) > 0 and length(comment) <= 1000),
  created_at timestamptz not null default now()
);

alter table public.project_comments enable row level security;
```

No RLS policies needed — with zero grant to `anon`/`authenticated` at all, the table is only ever reachable through the `SECURITY DEFINER` functions below (matching `project_likes`'s and `verification_document_ai_results`'s established reasoning: RLS-enabled-with-zero-policies is a no-op given the zero grants, kept as defense-in-depth against a future accidental direct grant).

Unlike `project_likes` (composite PK, one row per user per project), this table allows **multiple comments per user per project** — no uniqueness constraint on `(project_id, user_id)`, since a comment thread is append-only, not a toggle.

### 2. New RPC: `post_project_comment`

```sql
create or replace function public.post_project_comment(p_project_id uuid, p_comment text)
returns table (id uuid, comment text, created_at timestamptz)
language plpgsql security definer set search_path=public as $$
declare
  v_user_id uuid := auth.uid();
  v_trimmed text := trim(p_comment);
begin
  if v_user_id is null then
    raise exception 'must be signed in to comment on a project';
  end if;

  if length(v_trimmed) = 0 or length(v_trimmed) > 1000 then
    raise exception 'comment must be between 1 and 1000 characters';
  end if;

  return query
    insert into public.project_comments (project_id, user_id, comment)
    values (p_project_id, v_user_id, v_trimmed)
    returning project_comments.id, project_comments.comment, project_comments.created_at;
end;
$$;

revoke execute on function public.post_project_comment(uuid, text) from public;
grant execute on function public.post_project_comment(uuid, text) to authenticated;
```

Not granted to `anon` — same double-guard as `toggle_project_like` (grant-layer AND a null-`auth.uid()` body check), holding even against a hostile client calling the RPC directly. The length/non-blank check is enforced here too, not just in the table's `CHECK` constraint, so a rejection produces a clean RPC error instead of a raw constraint-violation message.

### 3. New RPC: `get_project_comments`

```sql
create type public.project_comment_with_author as (
  id uuid,
  comment text,
  created_at timestamptz,
  author_user_id uuid,
  author_company_name text,
  author_slug text,
  author_logo_url text
);

create or replace function public.get_project_comments(p_project_id uuid)
returns setof public.project_comment_with_author
language sql security definer set search_path=public stable as $$
  select
    c.id, c.comment, c.created_at,
    c.user_id as author_user_id,
    cp.company_name as author_company_name,
    cp.slug as author_slug,
    cp.logo_url as author_logo_url
  from public.project_comments c
  left join public.contractor_profiles cp on cp.user_id = c.user_id
  where c.project_id = p_project_id
  order by c.created_at asc;
$$;

revoke execute on function public.get_project_comments(uuid) from public;
grant execute on function public.get_project_comments(uuid) to anon, authenticated;
```

`LEFT JOIN` (not inner) — matching `get_reviews_for_contractor`'s established reasoning: a commenter may have no `contractor_profiles` row (signup only creates `profiles`/`user_roles`), and an inner join would silently drop their comment from the thread instead of just showing it with a fallback label. Ungated read, matching the feed's own public trust level — same reasoning as `like_count` being visible to everyone.

### 4. New RPC: `delete_project_comment`

```sql
create or replace function public.delete_project_comment(p_comment_id uuid)
returns void
language plpgsql security definer set search_path=public as $$
declare
  target public.project_comments;
begin
  select * into target from public.project_comments where id = p_comment_id;
  if target.id is null then
    raise exception 'comment not found';
  end if;
  if auth.uid() <> target.user_id and not public.has_role(auth.uid(), 'admin') then
    raise exception 'not authorized to delete this comment';
  end if;
  delete from public.project_comments where id = p_comment_id;
end;
$$;

revoke execute on function public.delete_project_comment(uuid) from public;
grant execute on function public.delete_project_comment(uuid) to authenticated;
```

Same shape as `delete_review`: author-or-admin, `SECURITY DEFINER`, no direct grant on the table at all.

**Composite-null footgun note:** `post_project_comment` returns `table(...)` (implicitly `SETOF`), so a zero-row case (which can't actually happen here — the insert either succeeds or the function raises) is not a concern the way it was for `get_my_review_status`'s non-`SETOF` composite return. No special null-check needed on the frontend beyond the normal error-vs-success branch.

### 5. Extend `get_project_feed`'s return shape

`project_feed_item` gains one more attribute:

```sql
alter type public.project_feed_item add attribute comment_count int;
```

`get_project_feed()`'s function body (unchanged signature, `create or replace`) adds one new select-list expression:

```sql
    (select count(*) from public.project_comments pc where pc.project_id = p.id) as comment_count,
```

A count is a single bounded value (like `like_count`), so it's cheap to embed directly — unlike the full comment list, which is unbounded and fetched separately, on demand, only when a card's thread is expanded.

### 6. Frontend (`src/routes/feed.tsx`)

Each `FeedItem` gains `comment_count: number`. Below the like button, a "💬 N — View comments" toggle (collapsed by default):

- Clicking it fetches `get_project_comments(project_id)` (only on first expand — collapsing and re-expanding reuses the already-fetched list) and shows:
  - The comment list, oldest-first: each entry shows the author (company name + logo, linking to their profile via `author_slug`, or "A BuildConnect member" if `author_company_name` is null) and the comment text.
  - A delete action per comment, shown only if `user?.id === comment.author_user_id` or the viewer is an admin (via the existing `useIsAdmin()` hook, same pattern Reviews' admin backstop uses).
  - A composer below the list, gated the same way the like button is: `authLoading ? null : user ? (<textarea/> + Post button) : (<Link to sign in>)`.
- Posting: disables the Post button until `post_project_comment` responds, then re-fetches that card's comment list via `get_project_comments` and increments `comment_count` by 1. A full re-fetch (rather than locally appending the RPC's returned row) is deliberate: `post_project_comment` only returns `id`/`comment`/`created_at`, not the author's company name/logo/slug, and `feed.tsx` has no other source for the current user's own contractor-profile display fields — re-fetching gets a correctly-populated row for free instead of rendering a placeholder or blank author for your own just-posted comment.
- Deleting: removes the comment from that card's local list and decrements `comment_count`.

## Testing

Hostile-client checks (direct RPC/table calls bypassing the UI):
- `post_project_comment` rejected with no session (no `Authorization`); rejected with a comment over 1000 chars or empty/whitespace-only; accepted for a real signed-in user.
- `delete_project_comment` rejected for a non-author non-admin; accepted for the author; accepted for an admin deleting someone else's comment.
- Direct `SELECT`/`INSERT`/`UPDATE`/`DELETE` on `public.project_comments` from `anon`/`authenticated` all rejected (no grant exists).
- `get_project_comments` callable while fully signed out.

Real-browser checks (two fresh test accounts, matching this project's established end-to-end pattern):
1. Visit `/feed` signed out. Confirm each card shows a comment count (even "0") and, on expanding, existing comments are visible with no composer — a "Sign in to comment" prompt instead.
2. Sign in as account A. Post a comment. Confirm it appears in the list immediately and the count increments, without a full page reload.
3. Reload the page, expand the same card again. Confirm the comment persisted (real server-side storage, not client memory).
4. Sign in as account B (different account). Confirm B sees A's comment in the list, but has no delete action on it.
5. B posts their own comment. Confirm both comments now show, in the order posted (oldest first).
6. B deletes their own comment. Confirm it disappears and the count decrements.
7. Sign in as an admin. Confirm the admin sees a delete action on account A's comment (not just their own) and deleting it works.
8. Regression: confirm likes, infinite scroll, and contractor-link navigation are all unaffected by this change.

## Global Constraints

- `post_project_comment`/`delete_project_comment` must reject a signed-out caller server-side, not just hide the composer/delete action client-side.
- No direct grant on `project_comments` to `anon`/`authenticated` — RPC-only, zero exceptions.
- No changes to `get_projects_for_contractor()` or `ContractorProjectsSection` — feed-only for this sub-project.
- `docs/FLOWS.md`'s `/feed` row should be updated in the same commit to mention comments are now part of the feature.
