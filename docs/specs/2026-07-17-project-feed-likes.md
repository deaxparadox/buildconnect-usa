# Project Feed — Likes — Design Spec

**Branch:** `feature/project-feed-likes` (base: `master`)

## Problem

Sub-project 2 of 4 in the Project Feed series (core browsing shipped 2026-07-17; likes → comments → saves remain, each its own spec/plan/implementation cycle). Users should be able to like a project shown in `/feed`.

## Goal

A toggle-able like on each feed item, with a visible like count (open to everyone, since the feed itself is ungated) and the ability to like/unlike (requiring sign-in).

## Non-Goals

- No likes on the per-contractor profile page's Projects section (`ContractorProjectsSection`) yet — feed-only for this sub-project, confirmed with the user. A fast follow-up can extend `get_projects_for_contractor()` the same way later if wanted.
- No notifications on being liked — that's the separate, later "Notifications" V1.1+ item.
- No like-count-based ranking or sorting — the feed stays purely chronological, per the core-browsing sub-project's own decision.
- No optimistic UI update — click disables the button, awaits the RPC round-trip, then updates state. Simpler and consistent with this codebase's other write-then-refetch actions (no existing optimistic-UI pattern to match).

## Design

### 1. New table: `project_likes`

Zero direct grants — RPC-only access, following this codebase's stricter, more recent convention (Reviews, Portfolio) rather than the older `contractor_trades`-style direct-grant pattern.

```sql
create table public.project_likes (
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (project_id, user_id)
);
```

The composite primary key naturally prevents a user liking the same project twice. No RLS policies are needed if there is zero grant to `anon`/`authenticated` at all (matching `verification_document_ai_results`'s "zero grant, RPC-only" pattern) — the table is only ever touched by `SECURITY DEFINER` functions, which run with the privileges of their owner regardless of the calling role's own grants.

### 2. New RPC: `toggle_project_like`

```sql
create or replace function public.toggle_project_like(p_project_id uuid)
returns boolean
language plpgsql security definer set search_path=public as $$
declare
  v_user_id uuid := auth.uid();
  v_now_liked boolean;
begin
  if v_user_id is null then
    raise exception 'must be signed in to like a project';
  end if;

  if exists (select 1 from public.project_likes where project_id = p_project_id and user_id = v_user_id) then
    delete from public.project_likes where project_id = p_project_id and user_id = v_user_id;
    v_now_liked := false;
  else
    insert into public.project_likes (project_id, user_id) values (p_project_id, v_user_id);
    v_now_liked := true;
  end if;

  return v_now_liked;
end;
$$;

revoke execute on function public.toggle_project_like(uuid) from public;
grant execute on function public.toggle_project_like(uuid) to authenticated;
```

Note: **not** granted to `anon` — a signed-out caller has no `auth.uid()` and the function explicitly rejects a null caller server-side (not just hidden in the UI — this must hold even if a hostile client calls the RPC directly, per this project's standing adversarial-reasoning rule).

### 3. Extend `get_project_feed`'s return shape

`project_feed_item` (the existing composite type) gains two new attributes via `ALTER TYPE ... ADD ATTRIBUTE` (not a breaking type replacement, since the type already exists and other code doesn't need touching):

```sql
alter type public.project_feed_item add attribute like_count int;
alter type public.project_feed_item add attribute liked_by_me boolean;
```

`get_project_feed()`'s function body (unchanged signature, `create or replace`) adds two new select-list expressions:

```sql
    (select count(*) from public.project_likes pl where pl.project_id = p.id) as like_count,
    exists (select 1 from public.project_likes pl where pl.project_id = p.id and pl.user_id = auth.uid()) as liked_by_me,
```

For a signed-out caller, `auth.uid()` is `null`, so the `exists(...)` correctly evaluates to `false` — no special-casing needed. The `like_count` subquery is visible to everyone regardless of sign-in state, matching the feed's existing open trust level (same reasoning as project photos/titles already being visible to signed-out visitors).

### 4. Frontend (`src/routes/feed.tsx`)

Each `FeedItem` gains `like_count: number` and `liked_by_me: boolean` (matching the RPC's new fields). A like button renders per card, using this codebase's established sign-in-gating pattern:

```tsx
{authLoading ? null : user ? (
  <button onClick={() => handleToggleLike(item.id)} disabled={togglingLikeId === item.id}>
    {item.liked_by_me ? "♥" : "♡"} {item.like_count}
  </button>
) : (
  <Link to="/auth" search={{ mode: "signin" }}>Sign in to like</Link>
)}
```

`handleToggleLike` calls `toggle_project_like`, and on success updates the corresponding item's `like_count`/`liked_by_me` in local state directly (increment/decrement + flip the boolean based on the RPC's returned new-liked-state) rather than re-fetching the whole feed page. No optimistic update — the button is disabled (tracked via a `togglingLikeId` state, matching the existing `error`-toast convention already used in this file) until the RPC responds.

## Testing

Real browser click-through, no mocking, signed-out AND signed-in:

1. Visit `/feed` signed out. Confirm each card shows a like count (even 0) and a "Sign in to like" prompt instead of a clickable like button.
2. Sign in as a real test contractor. Confirm the like button now renders (heart icon + count), clickable.
3. Click it. Confirm the count increments and the icon fills in, without a full page reload.
4. Click it again. Confirm the count decrements and the icon empties — a genuine toggle, not a one-way action.
5. Reload the page. Confirm the liked state persists correctly (matches whatever the last toggle left it at) — this exercises `get_project_feed`'s `liked_by_me` computation actually reflecting real stored state, not just optimistic client-side memory.
6. Sign in as a SECOND different test contractor and like the same project. Confirm the count reflects both likes, and this second account's own `liked_by_me` correctly starts unliked before they click (their like state isn't shared with the first account's).
7. Regression: confirm the rest of the feed (infinite scroll, contractor-link navigation, existing card content) is completely unaffected by this change.

## Global Constraints

- `toggle_project_like` must reject a signed-out caller (`auth.uid() is null`) server-side, not just hide the button client-side — verify this holds via a direct hostile-client RPC call with no `Authorization` header.
- No direct grant on `project_likes` to `anon`/`authenticated` — RPC-only, zero exceptions.
- No changes to `get_projects_for_contractor()` or `ContractorProjectsSection` — feed-only for this sub-project.
- `docs/FLOWS.md`'s `/feed` row should be updated in the same commit to mention likes are now part of the feature.
