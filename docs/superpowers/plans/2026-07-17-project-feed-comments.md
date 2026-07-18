# Project Feed — Comments Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a per-project comment thread to `/feed` — anyone can read, signed-in users can post and delete their own, admins can delete any comment.

**Architecture:** One new table (`project_comments`, zero direct grants — RPC-only), three new RPCs (`post_project_comment`, `get_project_comments`, `delete_project_comment`), and a one-attribute extension of the existing `project_feed_item`/`get_project_feed()` to carry a bounded `comment_count`. Frontend adds a collapsed-by-default comment thread + composer to each `feed.tsx` card.

**Tech Stack:** Supabase Postgres (SQL migration, `plpgsql`/`sql` functions, `SECURITY DEFINER`), React 19 + TanStack Router (`src/routes/feed.tsx`), `@supabase/supabase-js` via `(supabase as any).rpc(...)`.

**Spec:** `docs/specs/2026-07-17-project-feed-comments.md` (approved, no changes requested).

## Global Constraints

- `post_project_comment`/`delete_project_comment` must reject a signed-out caller server-side, not just hide the composer/delete action client-side.
- No direct grant on `project_comments` to `anon`/`authenticated` — RPC-only, zero exceptions.
- No changes to `get_projects_for_contractor()` or `ContractorProjectsSection` — feed-only for this sub-project.
- `docs/FLOWS.md`'s `/feed` row must be updated in the same commit as Task 2 to mention comments are now part of the feature.
- **Never run `supabase db push` yourself, under any circumstance, even if you believe it would be helpful or the fix is obviously correct.** This project's database migrations are applied only by a human. This is a zero-exceptions rule already violated once earlier in this project's history — do not repeat it.

---

## Task 1: Migration — `project_comments` table + 3 RPCs + feed extension

**Files:**
- Create: `supabase/migrations/20260717100200_project_feed_comments.sql`

**Interfaces:**
- Produces: `public.project_comments` table; `public.post_project_comment(p_project_id uuid, p_comment text) returns table (id uuid, comment text, created_at timestamptz)`; `public.project_comment_with_author` composite type; `public.get_project_comments(p_project_id uuid) returns setof public.project_comment_with_author`; `public.delete_project_comment(p_comment_id uuid) returns void`; `public.project_feed_item` gains a `comment_count int` attribute; `public.get_project_feed(...)` (same signature as before) now also returns `comment_count`.
- Consumes: `public.projects`, `public.contractor_profiles`, `public.has_role(uuid, text)` (already exists — used by `delete_review` in `docs/specs/2026-07-12-reviews.md`'s migration; grep the repo for `has_role` if you want to see its exact definition before use, but do not modify it), `public.project_feed_item` and `public.get_project_feed(...)` as they exist today in `supabase/migrations/20260717100100_project_feed_likes.sql` (reproduced in full below — this task's `create or replace function get_project_feed` must keep every line of that body byte-identical except for the one new `comment_count` select-list expression).

This is a database-only task. **You must never run `supabase db push` or connect to any live database.** There is no local Supabase instance in this environment — verify your SQL by careful reading and by direct comparison against the two closest precedents already in this repo: `supabase/migrations/20260717100100_project_feed_likes.sql` (the `project_likes` table + `toggle_project_like` — same zero-grant convention, same "reject null auth.uid()" pattern) and the Reviews migration (`delete_review`'s author-or-admin check via `has_role`) referenced in `docs/specs/2026-07-12-reviews.md`. If you want to read the actual Reviews migration file rather than just the spec's embedded SQL, it's the migration whose filename contains `reviews` under `supabase/migrations/` — read it, don't guess its name.

- [ ] **Step 1: Write the migration file**

Create `supabase/migrations/20260717100200_project_feed_comments.sql` with exactly this content:

```sql
-- Project Feed, sub-project 3 of 4 (comments). See
-- docs/specs/2026-07-17-project-feed-comments.md.

create table public.project_comments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  comment text not null check (length(trim(comment)) > 0 and length(comment) <= 1000),
  created_at timestamptz not null default now()
);

alter table public.project_comments enable row level security;

-- Zero direct grants -- RPC-only, matching project_likes' convention. No
-- uniqueness constraint on (project_id, user_id): unlike project_likes
-- (a toggle, one row per user per project), this is an append-only
-- comment thread -- a user may post multiple comments on the same
-- project. No RLS policies needed: with no grant to anon/authenticated
-- at all, the table is only ever reachable through the SECURITY DEFINER
-- functions below.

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

-- Extend get_project_feed's existing return shape with a bounded count
-- (cheap to embed directly, unlike the full comment list which is
-- unbounded and fetched separately via get_project_comments on demand).
alter type public.project_feed_item add attribute comment_count int;

create or replace function public.get_project_feed(
  cursor_created_at timestamptz default null,
  cursor_id uuid default null,
  page_size int default 20
)
returns setof public.project_feed_item
language sql security definer set search_path=public stable as $$
  select
    p.id, p.title, p.description, p.created_at,
    coalesce(
      (select jsonb_agg(jsonb_build_object('id', ph.id, 'photo_url', ph.photo_url, 'created_at', ph.created_at) order by ph.created_at)
       from public.project_photos ph where ph.project_id = p.id),
      '[]'::jsonb
    ) as photos,
    cp.id as contractor_id, cp.company_name, cp.logo_url, cp.slug,
    (select count(*) from public.project_likes pl where pl.project_id = p.id) as like_count,
    exists (select 1 from public.project_likes pl where pl.project_id = p.id and pl.user_id = auth.uid()) as liked_by_me,
    (select count(*) from public.project_comments pc where pc.project_id = p.id) as comment_count
  from public.projects p
  join public.contractor_profiles cp on cp.id = p.contractor_id
  where cursor_created_at is null
     or (p.created_at, p.id) < (cursor_created_at, cursor_id)
  order by p.created_at desc, p.id desc
  limit least(page_size, 50);
$$;

revoke execute on function public.get_project_feed(timestamptz, uuid, int) from public;
grant execute on function public.get_project_feed(timestamptz, uuid, int) to anon, authenticated;
```

- [ ] **Step 2: Self-review against precedent (no live database available)**

Read `supabase/migrations/20260717100100_project_feed_likes.sql` side-by-side with your new file. Confirm:
- Every line of `get_project_feed`'s body above is byte-identical to the version in `20260717100100_project_feed_likes.sql` except for the one new `comment_count` line and its trailing comma placement.
- `post_project_comment`, `get_project_comments`, `delete_project_comment` all `revoke ... from public` before `grant ... to` the correct role(s) — `post_project_comment`/`delete_project_comment` to `authenticated` only (never `anon`), `get_project_comments` to both `anon` and `authenticated`.
- `project_comments` has `enable row level security` and zero `grant` statements anywhere for the table itself.

- [ ] **Step 3: Commit**

```bash
git add supabase/migrations/20260717100200_project_feed_comments.sql
git commit -m "Add project_comments table, post/get/delete comment RPCs, extend get_project_feed"
```

- [ ] **Step 4: STOP — do not push this migration yourself**

Report back that Task 1 is complete and the migration is written and committed, but **not applied to any database**. A human must run `supabase db push` before Task 3 (live verification) can happen. Do not attempt to verify this task by connecting to a database, local or remote.

---

## Task 2: Frontend — comment thread + composer in `feed.tsx`

**Files:**
- Modify: `src/routes/feed.tsx` (full current content reproduced below — work from this exact content, it already includes the like button from the just-merged likes sub-project)
- Modify: `docs/FLOWS.md` (the `/feed` row — exact current text given below)

**Interfaces:**
- Consumes: `post_project_comment(p_project_id uuid, p_comment text)`, `get_project_comments(p_project_id uuid)`, `delete_project_comment(p_comment_id uuid)`, and `get_project_feed(...)`'s new `comment_count` field — all from Task 1. Also consumes `useIsAdmin()` from `src/hooks/use-is-admin.ts`, whose exact current signature is:

```ts
export function useIsAdmin() {
  // ...
  return { isAdmin: data ?? false, isLoading: !userId ? false : isLoading };
}
```

Only `isAdmin` is needed for this task (the boolean); its own internal loading state is not needed here since the delete button's visibility only depends on whether the current viewer is an admin once that resolves — showing no delete button until `isAdmin` resolves to `true` is fine (matches the same "render nothing extra while unresolved" caution already used for other loading states in this file, though unlike `authLoading` this one does not need an explicit gate because `isAdmin` defaults to `false` while loading, which is the correct fail-closed default).

- Produces: nothing further downstream — this is the last file this sub-project touches besides docs.

The current full content of `src/routes/feed.tsx` (201 lines) is:

```tsx
import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";

export const Route = createFileRoute("/feed")({
  head: () => ({
    meta: [
      { title: "Project Feed — BuildConnect USA" },
      { name: "description", content: "Real construction projects from verified pros across America." },
    ],
  }),
  component: ProjectFeed,
});

interface FeedItem {
  id: string;
  title: string;
  description: string | null;
  created_at: string;
  photos: { id: string; photo_url: string; created_at: string }[];
  contractor_id: string;
  company_name: string;
  logo_url: string | null;
  slug: string;
  like_count: number;
  liked_by_me: boolean;
}

const PAGE_SIZE = 20;

async function fetchFeedPage(cursor: { created_at: string; id: string } | null): Promise<FeedItem[]> {
  const { data, error } = await (supabase as any).rpc("get_project_feed", {
    cursor_created_at: cursor?.created_at ?? null,
    cursor_id: cursor?.id ?? null,
    page_size: PAGE_SIZE,
  });
  if (error) throw error;
  return (data ?? []) as FeedItem[];
}

function ProjectFeed() {
  const { user, loading: authLoading } = useAuth();
  const [items, setItems] = useState<FeedItem[]>([]);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState(false);
  const [togglingLikeId, setTogglingLikeId] = useState<string | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const fetchingRef = useRef(false);
  const itemsRef = useRef<FeedItem[]>([]);

  async function handleToggleLike(projectId: string) {
    setTogglingLikeId(projectId);
    try {
      const { data: nowLiked, error: toggleError } = await (supabase as any).rpc("toggle_project_like", {
        p_project_id: projectId,
      });
      if (toggleError) throw toggleError;
      setItems((prev) =>
        prev.map((item) =>
          item.id === projectId
            ? { ...item, liked_by_me: nowLiked, like_count: item.like_count + (nowLiked ? 1 : -1) }
            : item,
        ),
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update like");
    } finally {
      setTogglingLikeId(null);
    }
  }

  useEffect(() => {
    fetchFeedPage(null)
      .then((page) => {
        setItems(page);
        setHasMore(page.length === PAGE_SIZE);
      })
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : "Failed to load the feed");
        setError(true);
      })
      .finally(() => setLoadingInitial(false));
  }, []);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    if (loadingInitial || !hasMore) return;
    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return;
        if (fetchingRef.current) return;
        const last = itemsRef.current[itemsRef.current.length - 1];
        if (!last) return;
        fetchingRef.current = true;
        setLoadingMore(true);
        fetchFeedPage({ created_at: last.created_at, id: last.id })
          .then((page) => {
            setItems((prev) => [...prev, ...page]);
            setHasMore(page.length === PAGE_SIZE);
          })
          .catch((err) => {
            toast.error(err instanceof Error ? err.message : "Failed to load more projects");
            setHasMore(false);
          })
          .finally(() => {
            setLoadingMore(false);
            fetchingRef.current = false;
          });
      },
      { rootMargin: "200px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loadingInitial, hasMore]);

  if (loadingInitial) {
    return (
      <div className="container-app flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="container-app py-16">
      <h1 className="font-display text-4xl font-bold uppercase">Project Feed</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        Photos, before/afters, and jobsite updates from contractors on the network.
      </p>

      {error ? (
        <p className="mt-8 text-destructive">Something went wrong loading the feed. Please try again.</p>
      ) : items.length === 0 ? (
        <p className="mt-8 text-muted-foreground">No projects yet.</p>
      ) : (
        <div className="mt-8 space-y-6">
          {items.map((item) => (
            <div key={item.id} className="border border-border bg-card p-4">
              <Link to="/contractor/$slug" params={{ slug: item.slug }} className="flex items-center gap-3">
                {item.logo_url ? (
                  <img src={item.logo_url} alt={item.company_name} className="h-10 w-10 object-cover" />
                ) : (
                  <div className="h-10 w-10 bg-muted" />
                )}
                <span className="font-medium">{item.company_name}</span>
              </Link>
              <div className="mt-3">
                <p className="font-medium">{item.title}</p>
                {item.description && <p className="mt-1 text-sm text-foreground/80">{item.description}</p>}
              </div>
              <div className="mt-3 flex flex-wrap gap-3">
                {item.photos.map((photo) => (
                  <a key={photo.id} href={photo.photo_url} target="_blank" rel="noreferrer">
                    <img src={photo.photo_url} alt={item.title} className="h-24 w-24 object-cover" />
                  </a>
                ))}
              </div>
              <div className="mt-3">
                {authLoading ? null : user ? (
                  <button
                    onClick={() => handleToggleLike(item.id)}
                    disabled={togglingLikeId === item.id}
                    className="text-sm text-muted-foreground hover:text-foreground"
                  >
                    {item.liked_by_me ? "♥" : "♡"} {item.like_count}
                  </button>
                ) : (
                  <Link
                    to="/auth"
                    search={{ mode: "signin" }}
                    className="text-sm text-muted-foreground underline hover:text-foreground"
                  >
                    ♡ {item.like_count} — Sign in to like
                  </Link>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {hasMore && (
        <div ref={sentinelRef} className="mt-6 flex items-center justify-center py-4">
          {loadingMore && <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />}
        </div>
      )}
    </div>
  );
}
```

The current `/feed` row in `docs/FLOWS.md` (line 126) is:

```
| `/feed` page | ✅ | `feed.tsx`, `get_project_feed()` RPC, `toggle_project_like()` RPC | Aggregates all contractors' projects into one paginated, ungated feed (open to signed-out visitors too), newest first, via keyset pagination + infinite scroll. Sub-project 1, core browsing, fixed 2026-07-17 (`docs/specs/2026-07-17-project-feed-core.md`). Sub-project 2, likes, added 2026-07-17 (`docs/specs/2026-07-17-project-feed-likes.md`) -- like count visible to everyone, toggling requires sign-in (rejected server-side for a signed-out caller, not just hidden client-side). Comments/saves not yet built, see `TODO.md`. |
```

- [ ] **Step 1: Update `FeedItem` and add the `Comment` interface**

In `src/routes/feed.tsx`, change the `FeedItem` interface to add `comment_count`:

```tsx
interface FeedItem {
  id: string;
  title: string;
  description: string | null;
  created_at: string;
  photos: { id: string; photo_url: string; created_at: string }[];
  contractor_id: string;
  company_name: string;
  logo_url: string | null;
  slug: string;
  like_count: number;
  liked_by_me: boolean;
  comment_count: number;
}

interface Comment {
  id: string;
  comment: string;
  created_at: string;
  author_user_id: string;
  author_company_name: string | null;
  author_slug: string | null;
  author_logo_url: string | null;
}
```

- [ ] **Step 2: Add the `useIsAdmin` import and new state**

Add this import alongside the existing `useAuth` import:

```tsx
import { useIsAdmin } from "@/hooks/use-is-admin";
```

Inside `ProjectFeed()`, right after the existing `const { user, loading: authLoading } = useAuth();` line, add:

```tsx
  const { isAdmin } = useIsAdmin();
  const [expandedCommentIds, setExpandedCommentIds] = useState<Set<string>>(new Set());
  const [commentsByProjectId, setCommentsByProjectId] = useState<Record<string, Comment[]>>({});
  const [loadingCommentsId, setLoadingCommentsId] = useState<string | null>(null);
  const [newCommentText, setNewCommentText] = useState<Record<string, string>>({});
  const [postingCommentId, setPostingCommentId] = useState<string | null>(null);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);
```

- [ ] **Step 3: Add the three comment handler functions**

Right after the existing `handleToggleLike` function (before the first `useEffect`), add:

```tsx
  async function handleToggleComments(projectId: string) {
    const isCurrentlyExpanded = expandedCommentIds.has(projectId);
    setExpandedCommentIds((prev) => {
      const next = new Set(prev);
      if (isCurrentlyExpanded) {
        next.delete(projectId);
      } else {
        next.add(projectId);
      }
      return next;
    });

    if (isCurrentlyExpanded || commentsByProjectId[projectId]) return;

    setLoadingCommentsId(projectId);
    try {
      const { data, error: fetchError } = await (supabase as any).rpc("get_project_comments", {
        p_project_id: projectId,
      });
      if (fetchError) throw fetchError;
      setCommentsByProjectId((prev) => ({ ...prev, [projectId]: (data ?? []) as Comment[] }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load comments");
    } finally {
      setLoadingCommentsId(null);
    }
  }

  async function handlePostComment(projectId: string) {
    const text = (newCommentText[projectId] ?? "").trim();
    if (!text) return;

    setPostingCommentId(projectId);
    try {
      const { error: postError } = await (supabase as any).rpc("post_project_comment", {
        p_project_id: projectId,
        p_comment: text,
      });
      if (postError) throw postError;

      const { data, error: fetchError } = await (supabase as any).rpc("get_project_comments", {
        p_project_id: projectId,
      });
      if (fetchError) throw fetchError;
      setCommentsByProjectId((prev) => ({ ...prev, [projectId]: (data ?? []) as Comment[] }));
      setItems((prev) =>
        prev.map((item) => (item.id === projectId ? { ...item, comment_count: item.comment_count + 1 } : item)),
      );
      setNewCommentText((prev) => ({ ...prev, [projectId]: "" }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to post comment");
    } finally {
      setPostingCommentId(null);
    }
  }

  async function handleDeleteComment(projectId: string, commentId: string) {
    setDeletingCommentId(commentId);
    try {
      const { error: deleteError } = await (supabase as any).rpc("delete_project_comment", {
        p_comment_id: commentId,
      });
      if (deleteError) throw deleteError;
      setCommentsByProjectId((prev) => ({
        ...prev,
        [projectId]: (prev[projectId] ?? []).filter((c) => c.id !== commentId),
      }));
      setItems((prev) =>
        prev.map((item) => (item.id === projectId ? { ...item, comment_count: item.comment_count - 1 } : item)),
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete comment");
    } finally {
      setDeletingCommentId(null);
    }
  }
```

Note: `post_project_comment`'s own returned row (`id`/`comment`/`created_at`) is deliberately discarded — this function re-fetches the whole thread via `get_project_comments` instead, because the RPC does not return the author's company name/logo/slug and this file has no other source for the current user's own contractor-profile display fields. This is a documented, deliberate choice from the spec, not a missed optimization.

- [ ] **Step 4: Add the comment thread JSX under the like button**

Find this block (the closing of the like-button `<div className="mt-3">`):

```tsx
              <div className="mt-3">
                {authLoading ? null : user ? (
                  <button
                    onClick={() => handleToggleLike(item.id)}
                    disabled={togglingLikeId === item.id}
                    className="text-sm text-muted-foreground hover:text-foreground"
                  >
                    {item.liked_by_me ? "♥" : "♡"} {item.like_count}
                  </button>
                ) : (
                  <Link
                    to="/auth"
                    search={{ mode: "signin" }}
                    className="text-sm text-muted-foreground underline hover:text-foreground"
                  >
                    ♡ {item.like_count} — Sign in to like
                  </Link>
                )}
              </div>
```

Immediately after this `</div>` (still inside the card's outer `<div key={item.id} ...>`), add:

```tsx
              <div className="mt-3">
                <button
                  onClick={() => handleToggleComments(item.id)}
                  className="text-sm text-muted-foreground hover:text-foreground"
                >
                  💬 {item.comment_count} — {expandedCommentIds.has(item.id) ? "Hide comments" : "View comments"}
                </button>

                {expandedCommentIds.has(item.id) && (
                  <div className="mt-2 space-y-2 border-t border-border pt-2">
                    {loadingCommentsId === item.id ? (
                      <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                    ) : (
                      (commentsByProjectId[item.id] ?? []).map((comment) => (
                        <div key={comment.id} className="flex items-start justify-between gap-2 text-sm">
                          <div>
                            {comment.author_slug ? (
                              <Link
                                to="/contractor/$slug"
                                params={{ slug: comment.author_slug }}
                                className="font-medium hover:underline"
                              >
                                {comment.author_company_name ?? "A BuildConnect member"}
                              </Link>
                            ) : (
                              <span className="font-medium">A BuildConnect member</span>
                            )}
                            <p className="text-foreground/80">{comment.comment}</p>
                          </div>
                          {(user?.id === comment.author_user_id || isAdmin) && (
                            <button
                              onClick={() => handleDeleteComment(item.id, comment.id)}
                              disabled={deletingCommentId === comment.id}
                              className="shrink-0 text-xs text-muted-foreground hover:text-destructive"
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      ))
                    )}

                    {authLoading ? null : user ? (
                      <div className="flex gap-2">
                        <textarea
                          value={newCommentText[item.id] ?? ""}
                          onChange={(e) =>
                            setNewCommentText((prev) => ({ ...prev, [item.id]: e.target.value }))
                          }
                          placeholder="Add a comment…"
                          className="flex-1 border border-border bg-background p-2 text-sm"
                          rows={1}
                          maxLength={1000}
                        />
                        <button
                          onClick={() => handlePostComment(item.id)}
                          disabled={
                            postingCommentId === item.id || !(newCommentText[item.id] ?? "").trim()
                          }
                          className="shrink-0 text-sm text-muted-foreground hover:text-foreground"
                        >
                          Post
                        </button>
                      </div>
                    ) : (
                      <Link
                        to="/auth"
                        search={{ mode: "signin" }}
                        className="text-sm text-muted-foreground underline hover:text-foreground"
                      >
                        Sign in to comment
                      </Link>
                    )}
                  </div>
                )}
              </div>
```

- [ ] **Step 5: Update `docs/FLOWS.md`'s `/feed` row**

Replace the current row (reproduced above) with:

```
| `/feed` page | ✅ | `feed.tsx`, `get_project_feed()` RPC, `toggle_project_like()` RPC, `post_project_comment()`/`get_project_comments()`/`delete_project_comment()` RPCs | Aggregates all contractors' projects into one paginated, ungated feed (open to signed-out visitors too), newest first, via keyset pagination + infinite scroll. Sub-project 1, core browsing, fixed 2026-07-17 (`docs/specs/2026-07-17-project-feed-core.md`). Sub-project 2, likes, added 2026-07-17 (`docs/specs/2026-07-17-project-feed-likes.md`) -- like count visible to everyone, toggling requires sign-in (rejected server-side for a signed-out caller, not just hidden client-side). Sub-project 3, comments, added 2026-07-17 (`docs/specs/2026-07-17-project-feed-comments.md`) -- comment thread visible to everyone (collapsed by default, "View comments" expands it), posting requires sign-in (rejected server-side), delete is author-or-admin only. Saves not yet built, see `TODO.md`. |
```

- [ ] **Step 6: Typecheck**

Run: `bunx tsc --noEmit`
Expected: no new errors introduced by this task's changes (pre-existing errors, if any, are out of scope).

- [ ] **Step 7: Commit**

```bash
git add src/routes/feed.tsx docs/FLOWS.md
git commit -m "feed.tsx: add comment thread + composer (post/get/delete_project_comment)"
```

---

## Task 3: Live verification (human-gated)

This task has no code changes. Before attempting anything in this task:

1. **Ask the human whether Task 1's migration (`20260717100200_project_feed_comments.sql`) has actually been applied via `supabase db push`.** Do not assume — confirm explicitly. If it hasn't been pushed yet, stop and wait.
2. Once confirmed live, run the spec's 8-point testing checklist (`docs/specs/2026-07-17-project-feed-comments.md`, "Testing" section) using real browser interaction against the real dev server, with at least 2 real signed-in test accounts.
3. **Point 7 of the checklist needs a real admin-role account** (to confirm an admin can delete someone else's comment) — this sub-project is the first in the Project Feed series to need one. Ask the human whether an existing admin test account/credentials can be reused (one may already exist from earlier admin-panel verification work this project has done), or whether a new one needs to be created/granted. Do not attempt to self-grant the admin role to any test account — `user_roles` writes are not something any RPC in this app exposes to a non-admin caller, by design.
4. Also run the hostile-client checks from the same "Testing" section (direct RPC calls with no `Authorization` header, rejected for `post_project_comment`/`delete_project_comment`; direct table access rejected for all of `SELECT`/`INSERT`/`UPDATE`/`DELETE`).
5. Report each checklist point as PASS/FAIL with what was observed. Do not claim success without having actually run the check.
