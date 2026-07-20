# Project Feed — Saves Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a private save/unsave toggle to each `/feed` card, plus a page to view your currently-saved projects — the final sub-project (4 of 4) in the Project Feed series.

**Architecture:** One new table (`project_saves`, zero direct grants — RPC-only, WITH the explicit revoke from day one), two new RPCs (`toggle_project_save`, `get_saved_projects`), one extension of `project_feed_item`/`get_project_feed` (`saved_by_me`). On the frontend, extract the per-card rendering/logic that currently lives inline in `feed.tsx` (photos, like button, comment thread) into a shared `ProjectFeedCard` component — adding the save toggle to it — so both `/feed` and the new saved-projects page render cards identically without duplicating ~250 lines of logic.

**Tech Stack:** Supabase Postgres (SQL migration, `plpgsql`/`sql` functions, `SECURITY DEFINER`), React 19 + TanStack Router, `@supabase/supabase-js` via `(supabase as any).rpc(...)`.

**Spec:** `docs/specs/2026-07-18-project-feed-saves.md` (approved, no changes requested).

## Global Constraints

- `toggle_project_save`/`get_saved_projects` must reject a signed-out caller server-side, not just hide the UI client-side.
- `project_saves` must have an explicit `revoke all ... from anon, authenticated` in its **original** migration, not deferred to a follow-up fix (unlike `project_likes`/`project_comments`, which shipped without one and needed a later fix migration).
- No save count exposed anywhere — private-only.
- No changes to `get_projects_for_contractor()` or `ContractorProjectsSection` — feed-only for this sub-project.
- The `ProjectFeedCard` extraction must not change `feed.tsx`'s existing behavior (infinite scroll, pagination, likes, comments) — this is a refactor, not a rewrite.
- **Never run `supabase db push` yourself, under any circumstance.** This project's database migrations are applied only by a human — a zero-exceptions rule.

---

## Task 1: Migration — `project_saves` table + 2 RPCs + feed extension

**Files:**
- Create: `supabase/migrations/20260718100000_project_feed_saves.sql`

**Interfaces:**
- Produces: `public.project_saves` table; `public.toggle_project_save(p_project_id uuid) returns boolean`; `public.project_feed_item` gains a `saved_by_me boolean` attribute (the last attribute, appended after `comment_count`); `public.get_project_feed(...)` (same signature as before) now also returns `saved_by_me`; `public.get_saved_projects() returns setof public.project_feed_item`.
- Consumes: `public.projects`, `public.contractor_profiles`, `public.project_likes`, `public.project_comments`, and `public.project_feed_item`/`public.get_project_feed(...)` exactly as they exist today in `supabase/migrations/20260717100200_project_feed_comments.sql` (reproduced in full below — the only later migration, `20260717100300_project_feed_grant_lockdown.sql`, added two `revoke` statements and did not touch `get_project_feed` or `project_feed_item`, so that file is the correct baseline to diff against).

This is a database-only task. **You must never run `supabase db push` or connect to any live database.** Verify your SQL by careful reading and by direct comparison against `supabase/migrations/20260717100100_project_feed_likes.sql` (the `project_likes` table + `toggle_project_like` — same double-guard pattern) and `supabase/migrations/20260717100300_project_feed_grant_lockdown.sql` (the explicit `revoke all ... from anon, authenticated` pattern this new table must include from the start).

- [ ] **Step 1: Write the migration file**

Create `supabase/migrations/20260718100000_project_feed_saves.sql` with exactly this content:

```sql
-- Project Feed, sub-project 4 of 4 (saves). See
-- docs/specs/2026-07-18-project-feed-saves.md.

create table public.project_saves (
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (project_id, user_id)
);

alter table public.project_saves enable row level security;
revoke all on public.project_saves from anon, authenticated;

-- Zero direct grants -- RPC-only, same convention as project_likes, but
-- with the explicit revoke included from the start (project_likes and
-- project_comments originally shipped with only a comment claiming "zero
-- grants" and no actual revoke -- Supabase auto-grants anon/authenticated
-- on new public-schema tables by default, so both silently carried a live
-- grant until a follow-up migration fixed it, see
-- 20260717100300_project_feed_grant_lockdown.sql). This table does not
-- repeat that gap.

create or replace function public.toggle_project_save(p_project_id uuid)
returns boolean
language plpgsql security definer set search_path=public as $$
declare
  v_user_id uuid := auth.uid();
  v_now_saved boolean;
begin
  if v_user_id is null then
    raise exception 'must be signed in to save a project';
  end if;

  if exists (select 1 from public.project_saves where project_id = p_project_id and user_id = v_user_id) then
    delete from public.project_saves where project_id = p_project_id and user_id = v_user_id;
    v_now_saved := false;
  else
    insert into public.project_saves (project_id, user_id) values (p_project_id, v_user_id);
    v_now_saved := true;
  end if;

  return v_now_saved;
end;
$$;

revoke execute on function public.toggle_project_save(uuid) from public;
grant execute on function public.toggle_project_save(uuid) to authenticated;

-- Extend get_project_feed's existing return shape with a private flag --
-- no save_count exists anywhere (saves are private, unlike likes).
alter type public.project_feed_item add attribute saved_by_me boolean;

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
    (select count(*) from public.project_comments pc where pc.project_id = p.id) as comment_count,
    exists (select 1 from public.project_saves ps where ps.project_id = p.id and ps.user_id = auth.uid()) as saved_by_me
  from public.projects p
  join public.contractor_profiles cp on cp.id = p.contractor_id
  where cursor_created_at is null
     or (p.created_at, p.id) < (cursor_created_at, cursor_id)
  order by p.created_at desc, p.id desc
  limit least(page_size, 50);
$$;

revoke execute on function public.get_project_feed(timestamptz, uuid, int) from public;
grant execute on function public.get_project_feed(timestamptz, uuid, int) to anon, authenticated;

create or replace function public.get_saved_projects()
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
    (select count(*) from public.project_comments pc where pc.project_id = p.id) as comment_count,
    true as saved_by_me
  from public.project_saves ps
  join public.projects p on p.id = ps.project_id
  join public.contractor_profiles cp on cp.id = p.contractor_id
  where ps.user_id = auth.uid()
  order by ps.created_at desc;
$$;

revoke execute on function public.get_saved_projects() from public;
grant execute on function public.get_saved_projects() to authenticated;
```

- [ ] **Step 2: Self-review against precedent (no live database available)**

Read `supabase/migrations/20260717100100_project_feed_likes.sql` and `supabase/migrations/20260717100300_project_feed_grant_lockdown.sql` side-by-side with your new file. Confirm:
- `project_saves` has both `enable row level security` AND `revoke all on public.project_saves from anon, authenticated` — unlike `project_likes`'s original migration, which only had the RLS-enable and relied on a comment claiming "zero grants."
- `toggle_project_save`'s body has the null-`auth.uid()` guard as its first statement, and its execute grant is `authenticated`-only (never `anon`), matching `toggle_project_like`.
- `get_project_feed`'s body is byte-identical to the version in `20260717100200_project_feed_comments.sql` except the one new `saved_by_me` line appended last and its preceding comma.
- `get_saved_projects` is granted to `authenticated` only (not `anon`) and orders by `ps.created_at desc`, not `p.created_at desc` — confirm you didn't accidentally copy `get_project_feed`'s ordering.

- [ ] **Step 3: Commit**

```bash
git add supabase/migrations/20260718100000_project_feed_saves.sql
git commit -m "Add project_saves table, toggle_project_save + get_saved_projects RPCs, extend get_project_feed"
```

- [ ] **Step 4: STOP — do not push this migration yourself**

Report back that Task 1 is complete and committed, but **not applied to any database**. A human must run `supabase db push` before Task 4 (live verification) can happen.

---

## Task 2: Extract `ProjectFeedCard`, add save toggle, refactor `feed.tsx`

**Files:**
- Create: `src/components/project-feed-card.tsx`
- Modify: `src/routes/feed.tsx` (full current content reproduced below — work from this exact content)

**Interfaces:**
- Consumes: `toggle_project_save(p_project_id uuid)`, `get_project_feed(...)`'s new `saved_by_me` field — both from Task 1. Also consumes `useAuth()` (`{ session, user, loading }`) and `useIsAdmin()` (`{ isAdmin, isLoading }`) exactly as already used in the current `feed.tsx`.
- Produces: `export interface FeedItem { ...; saved_by_me: boolean }` and `export function ProjectFeedCard(props: ProjectFeedCardProps)` from `src/components/project-feed-card.tsx` — Task 3 imports both.

The current full content of `src/routes/feed.tsx` (373 lines, post-comments-merge) is:

```tsx
import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useIsAdmin } from "@/hooks/use-is-admin";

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
  const { isAdmin } = useIsAdmin();
  const [expandedCommentIds, setExpandedCommentIds] = useState<Set<string>>(new Set());
  const [commentsByProjectId, setCommentsByProjectId] = useState<Record<string, Comment[]>>({});
  const [loadingCommentsId, setLoadingCommentsId] = useState<string | null>(null);
  const [newCommentText, setNewCommentText] = useState<Record<string, string>>({});
  const [postingCommentId, setPostingCommentId] = useState<string | null>(null);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);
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

- [ ] **Step 1: Create `src/components/project-feed-card.tsx`**

Write this exact content:

```tsx
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

export interface FeedItem {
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
  saved_by_me: boolean;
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

interface ProjectFeedCardProps {
  item: FeedItem;
  user: { id: string } | null;
  authLoading: boolean;
  isAdmin: boolean;
  onItemChange: (updated: FeedItem) => void;
}

export function ProjectFeedCard({ item, user, authLoading, isAdmin, onItemChange }: ProjectFeedCardProps) {
  const [togglingLike, setTogglingLike] = useState(false);
  const [togglingSave, setTogglingSave] = useState(false);
  const [expandedComments, setExpandedComments] = useState(false);
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [loadingComments, setLoadingComments] = useState(false);
  const [newCommentText, setNewCommentText] = useState("");
  const [postingComment, setPostingComment] = useState(false);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);

  async function handleToggleLike() {
    setTogglingLike(true);
    try {
      const { data: nowLiked, error } = await (supabase as any).rpc("toggle_project_like", {
        p_project_id: item.id,
      });
      if (error) throw error;
      onItemChange({ ...item, liked_by_me: nowLiked, like_count: item.like_count + (nowLiked ? 1 : -1) });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update like");
    } finally {
      setTogglingLike(false);
    }
  }

  async function handleToggleSave() {
    setTogglingSave(true);
    try {
      const { data: nowSaved, error } = await (supabase as any).rpc("toggle_project_save", {
        p_project_id: item.id,
      });
      if (error) throw error;
      onItemChange({ ...item, saved_by_me: nowSaved });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update save");
    } finally {
      setTogglingSave(false);
    }
  }

  async function handleToggleComments() {
    const wasExpanded = expandedComments;
    setExpandedComments(!wasExpanded);

    if (wasExpanded || comments !== null) return;

    setLoadingComments(true);
    try {
      const { data, error } = await (supabase as any).rpc("get_project_comments", {
        p_project_id: item.id,
      });
      if (error) throw error;
      setComments((data ?? []) as Comment[]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load comments");
    } finally {
      setLoadingComments(false);
    }
  }

  async function handlePostComment() {
    const text = newCommentText.trim();
    if (!text) return;

    setPostingComment(true);
    try {
      const { error: postError } = await (supabase as any).rpc("post_project_comment", {
        p_project_id: item.id,
        p_comment: text,
      });
      if (postError) throw postError;

      const { data, error: fetchError } = await (supabase as any).rpc("get_project_comments", {
        p_project_id: item.id,
      });
      if (fetchError) throw fetchError;
      setComments((data ?? []) as Comment[]);
      onItemChange({ ...item, comment_count: item.comment_count + 1 });
      setNewCommentText("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to post comment");
    } finally {
      setPostingComment(false);
    }
  }

  async function handleDeleteComment(commentId: string) {
    setDeletingCommentId(commentId);
    try {
      const { error } = await (supabase as any).rpc("delete_project_comment", {
        p_comment_id: commentId,
      });
      if (error) throw error;
      setComments((prev) => (prev ?? []).filter((c) => c.id !== commentId));
      onItemChange({ ...item, comment_count: item.comment_count - 1 });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete comment");
    } finally {
      setDeletingCommentId(null);
    }
  }

  return (
    <div className="border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-3">
        <Link to="/contractor/$slug" params={{ slug: item.slug }} className="flex items-center gap-3">
          {item.logo_url ? (
            <img src={item.logo_url} alt={item.company_name} className="h-10 w-10 object-cover" />
          ) : (
            <div className="h-10 w-10 bg-muted" />
          )}
          <span className="font-medium">{item.company_name}</span>
        </Link>
        {!authLoading && user && (
          <button
            onClick={handleToggleSave}
            disabled={togglingSave}
            className="text-sm text-muted-foreground hover:text-foreground"
            aria-label={item.saved_by_me ? "Unsave project" : "Save project"}
          >
            {item.saved_by_me ? "🔖" : "📑"}
          </button>
        )}
      </div>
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
            onClick={handleToggleLike}
            disabled={togglingLike}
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
      <div className="mt-3">
        <button
          onClick={handleToggleComments}
          className="text-sm text-muted-foreground hover:text-foreground"
        >
          💬 {item.comment_count} — {expandedComments ? "Hide comments" : "View comments"}
        </button>

        {expandedComments && (
          <div className="mt-2 space-y-2 border-t border-border pt-2">
            {loadingComments ? (
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            ) : (
              (comments ?? []).map((comment) => (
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
                      onClick={() => handleDeleteComment(comment.id)}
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
                  value={newCommentText}
                  onChange={(e) => setNewCommentText(e.target.value)}
                  placeholder="Add a comment…"
                  className="flex-1 border border-border bg-background p-2 text-sm"
                  rows={1}
                  maxLength={1000}
                />
                <button
                  onClick={handlePostComment}
                  disabled={postingComment || !newCommentText.trim()}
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
    </div>
  );
}
```

Note: the save toggle deliberately shows nothing to a signed-out visitor (no "sign in to save" prompt) — unlike like/comment, which show a sign-in link. This matches the spec's framing of saving as a lower-stakes secondary action, not a primary CTA needing its own prompt.

- [ ] **Step 2: Replace `src/routes/feed.tsx` with this exact content**

```tsx
import { useEffect, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { ProjectFeedCard, type FeedItem } from "@/components/project-feed-card";

export const Route = createFileRoute("/feed")({
  head: () => ({
    meta: [
      { title: "Project Feed — BuildConnect USA" },
      { name: "description", content: "Real construction projects from verified pros across America." },
    ],
  }),
  component: ProjectFeed,
});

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
  const { isAdmin } = useIsAdmin();
  const [items, setItems] = useState<FeedItem[]>([]);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const fetchingRef = useRef(false);
  const itemsRef = useRef<FeedItem[]>([]);

  function handleItemChange(updated: FeedItem) {
    setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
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
            <ProjectFeedCard
              key={item.id}
              item={item}
              user={user}
              authLoading={authLoading}
              isAdmin={isAdmin}
              onItemChange={handleItemChange}
            />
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

- [ ] **Step 3: Self-review the refactor for behavioral equivalence**

This step is not optional or skippable — it's the gate the Global Constraints section requires. Diff your new `feed.tsx` against the original (reproduced above) and your new `project-feed-card.tsx` against the original's inline JSX, and confirm, item by item:
- Every RPC call (`toggle_project_like`, `get_project_comments`, `post_project_comment`, `delete_project_comment`) uses the exact same parameter names as before.
- The like button's disabled-state scoping is still per-card (previously `togglingLikeId === item.id` compared against a parent-level id; now `togglingLike`, a local boolean scoped to that card's own component instance — confirm this is genuinely equivalent, not just similarly named: since each card is its own component instance, a local boolean IS correctly scoped per-card, same effective behavior).
- The comment thread's "already fetched, don't refetch on re-expand" check: the original used `commentsByProjectId[projectId]` truthiness (a non-empty OR empty array is truthy in JS); the new version uses `comments !== null` (initialized to `null`, set to `[]` or a real array on first fetch). Confirm these are behaviorally equivalent for the empty-comment-list case (they are: an empty array `[]` is truthy in the old check and `!== null` is true after the first fetch in the new one — both correctly skip refetching).
- The auth-loading-race guard (`authLoading ? null : user ? ... : ...`) is present, unchanged, on both the like button and the comment composer.
- No deletions or changes to the infinite-scroll `IntersectionObserver` logic, the `fetchingRef`/`itemsRef` mutex, or the pagination cursor logic in `feed.tsx` — this code must be untouched from the original.

- [ ] **Step 4: Typecheck**

Run: `bunx tsc --noEmit`
Expected: no new errors.

- [ ] **Step 5: Commit**

```bash
git add src/components/project-feed-card.tsx src/routes/feed.tsx
git commit -m "Extract ProjectFeedCard component, add save toggle, refactor feed.tsx"
```

---

## Task 3: New saved-projects page + dashboard nav tab

**Files:**
- Create: `src/routes/_authenticated/dashboard/saved.tsx`
- Modify: `src/routes/_authenticated/dashboard/route.tsx`

**Interfaces:**
- Consumes: `ProjectFeedCard`/`FeedItem` from Task 2 (`src/components/project-feed-card.tsx`); `get_saved_projects()` from Task 1.

The current full content of `src/routes/_authenticated/dashboard/route.tsx` is:

```tsx
import { createFileRoute, Link, Outlet } from "@tanstack/react-router";

const SUB_NAV_LINKS = [
  { to: "/dashboard", label: "Profile" },
  { to: "/dashboard/verification", label: "Verification" },
  { to: "/dashboard/portfolio", label: "Portfolio" },
  { to: "/dashboard/messages", label: "Messages" },
] as const;

export const Route = createFileRoute("/_authenticated/dashboard")({
  component: DashboardLayout,
});

function DashboardLayout() {
  return (
    <>
      <div className="border-b border-border bg-background">
        <div className="container-app flex flex-wrap gap-1 py-2">
          {SUB_NAV_LINKS.map((l) => (
            <Link
              key={l.to}
              to={l.to}
              className="px-3 py-1.5 text-sm font-medium text-foreground/70 hover:text-foreground"
              activeProps={{ className: "text-foreground border-b-2 border-gold" }}
              activeOptions={{ exact: l.to === "/dashboard" }}
            >
              {l.label}
            </Link>
          ))}
        </div>
      </div>
      <Outlet />
    </>
  );
}
```

Sibling `portfolio.tsx`'s page-wrapper/heading convention (for reference — do not modify `portfolio.tsx` itself):

```tsx
<div className="container-app py-12 max-w-3xl">
  ...
  <h1 className="mt-4 font-display text-3xl font-bold uppercase">Portfolio</h1>
```

- [ ] **Step 1: Add the "Saved" tab to `route.tsx`**

Change the `SUB_NAV_LINKS` array to:

```tsx
const SUB_NAV_LINKS = [
  { to: "/dashboard", label: "Profile" },
  { to: "/dashboard/verification", label: "Verification" },
  { to: "/dashboard/portfolio", label: "Portfolio" },
  { to: "/dashboard/messages", label: "Messages" },
  { to: "/dashboard/saved", label: "Saved" },
] as const;
```

Nothing else in `route.tsx` changes.

- [ ] **Step 2: Create `src/routes/_authenticated/dashboard/saved.tsx`**

Write this exact content:

```tsx
import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { ProjectFeedCard, type FeedItem } from "@/components/project-feed-card";

export const Route = createFileRoute("/_authenticated/dashboard/saved")({
  component: SavedProjects,
});

function SavedProjects() {
  const { user, loading: authLoading } = useAuth();
  const { isAdmin } = useIsAdmin();
  const [items, setItems] = useState<FeedItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (supabase as any)
      .rpc("get_saved_projects")
      .then(({ data, error }: { data: FeedItem[] | null; error: unknown }) => {
        if (!error) setItems((data ?? []) as FeedItem[]);
      })
      .finally(() => setLoading(false));
  }, []);

  function handleItemChange(updated: FeedItem) {
    if (!updated.saved_by_me) {
      setItems((prev) => prev.filter((i) => i.id !== updated.id));
    } else {
      setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
    }
  }

  if (loading) {
    return (
      <div className="container-app flex min-h-[40vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="container-app py-12 max-w-3xl">
      <h1 className="mt-4 font-display text-3xl font-bold uppercase">Saved Projects</h1>

      {items.length === 0 ? (
        <p className="mt-8 text-muted-foreground">You haven't saved any projects yet.</p>
      ) : (
        <div className="mt-8 space-y-6">
          {items.map((item) => (
            <ProjectFeedCard
              key={item.id}
              item={item}
              user={user}
              authLoading={authLoading}
              isAdmin={isAdmin}
              onItemChange={handleItemChange}
            />
          ))}
        </div>
      )}
    </div>
  );
}
```

Note the `onItemChange` here is deliberately different from `feed.tsx`'s: unsaving (`saved_by_me` flips to `false`) removes the item from this page's list entirely, since this page's whole purpose is "projects you currently have saved" — `feed.tsx`'s version just updates the item in place and keeps it visible either way.

- [ ] **Step 3: Typecheck**

Run: `bunx tsc --noEmit`
Expected: no new errors. (TanStack Router's file-based routing regenerates `routeTree.gen.ts` automatically when the dev server is running; if it's not running, the new route file itself is still valid TypeScript and this command should still pass.)

- [ ] **Step 4: Commit**

```bash
git add src/routes/_authenticated/dashboard/saved.tsx src/routes/_authenticated/dashboard/route.tsx
git commit -m "Add saved-projects page + dashboard nav tab"
```

---

## Task 4: Live verification (human-gated)

This task has no code changes. Before attempting anything in this task:

1. **Ask the human whether Task 1's migration (`20260718100000_project_feed_saves.sql`) has actually been applied via `supabase db push`.** Do not assume — confirm explicitly. If it hasn't been pushed yet, stop and wait.
2. Once confirmed live, run the spec's 8-point testing checklist (`docs/specs/2026-07-18-project-feed-saves.md`, "Testing" section) using real browser interaction against the real dev server, with at least 2 real signed-in test accounts.
3. **Point 8 (regression check) matters more than usual in this sub-project** — Task 2 was a genuine refactor of already-shipped, already-verified functionality (likes, comments, infinite scroll), not just additive new code. Confirm each of those still works exactly as it did before this branch, not just that the new save feature works.
4. Also run the hostile-client checks from the same "Testing" section (direct RPC calls with no `Authorization` header, rejected for `toggle_project_save`/`get_saved_projects`; direct table access rejected for all of `SELECT`/`INSERT`/`UPDATE`/`DELETE` on `project_saves` — confirm this one is rejected by an actual absent grant, not just RLS-default-deny, since this table's migration included the explicit revoke from the start, unlike `project_likes`/`project_comments` originally).
5. Report each checklist point as PASS/FAIL with what was observed. Do not claim success without having actually run the check.
