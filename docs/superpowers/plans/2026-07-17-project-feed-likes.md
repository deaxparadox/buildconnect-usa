# Project Feed Likes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let signed-in users like/unlike a project shown in `/feed`, with the like count visible to everyone.

**Architecture:** A new zero-direct-grant `project_likes` join table + a `toggle_project_like` RPC (rejecting signed-out callers server-side), with `get_project_feed`'s existing composite return type extended (not replaced) via `ALTER TYPE ... ADD ATTRIBUTE` to carry `like_count`/`liked_by_me` alongside the existing project fields.

**Tech Stack:** PostgreSQL (composite type extension, `SECURITY DEFINER` RPC), TanStack Start/React 19, the existing `useAuth()` hook.

## Global Constraints

- `toggle_project_like` must reject a signed-out caller (`auth.uid() is null`) server-side, not just hide the button client-side.
- No direct grant on `project_likes` to `anon`/`authenticated` — RPC-only, zero exceptions.
- No changes to `get_projects_for_contractor()` or `ContractorProjectsSection` — feed-only for this sub-project.
- `docs/FLOWS.md`'s `/feed` row must be updated in the same commit as Task 2.
- All database migrations are human-run (`supabase db push`) — no subagent or implementer may run this themselves, no exceptions.

---

### Task 1: `project_likes` table + `toggle_project_like` RPC + extend `get_project_feed`

**Files:**
- Create: `supabase/migrations/20260717100100_project_feed_likes.sql`

**Interfaces:**
- Produces: `public.toggle_project_like(p_project_id uuid) returns boolean` (Task 2's frontend calls this by exact name/param). `public.get_project_feed(...)`'s return rows now carry two additional fields: `like_count int`, `liked_by_me boolean` (Task 2's `FeedItem` interface must match these names/types exactly).

- [ ] **Step 1: Write the migration**

Create `supabase/migrations/20260717100100_project_feed_likes.sql` with this exact content:

```sql
-- Project Feed, sub-project 2 of 4 (likes). See
-- docs/specs/2026-07-17-project-feed-likes.md.

create table public.project_likes (
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (project_id, user_id)
);

-- Zero direct grants -- RPC-only, matching the newer, stricter convention
-- this codebase already established for verification_document_ai_results
-- (as opposed to the older, looser contractor_trades direct-grant style).
-- No RLS policies needed: with no grant to anon/authenticated at all, the
-- table is only ever reachable through the SECURITY DEFINER functions
-- below, which run with their owner's privileges regardless of the
-- calling role's own grants.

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

-- Extend get_project_feed's existing return shape (project_feed_item is a
-- named composite type, not a "typed table" -- ALTER TYPE ... ADD ATTRIBUTE
-- needs no CASCADE here; CASCADE only applies to Postgres's separate
-- "CREATE TABLE ... OF type" feature, which this codebase doesn't use).
alter type public.project_feed_item add attribute like_count int;
alter type public.project_feed_item add attribute liked_by_me boolean;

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
    exists (select 1 from public.project_likes pl where pl.project_id = p.id and pl.user_id = auth.uid()) as liked_by_me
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

- [ ] **Step 2: Review the SQL by comparison against the current live function**

There is no local Supabase database running in this environment (`supabase status` fails — this project only targets the hosted project directly), so this migration cannot be executed here. Verify correctness by direct comparison:

Run: `diff <(sed -n '/^create or replace function public.get_project_feed/,/^\$\$;/p' supabase/migrations/20260717100000_project_feed_rpc.sql) <(sed -n '/^create or replace function public.get_project_feed/,/^\$\$;/p' supabase/migrations/20260717100100_project_feed_likes.sql)`

Expected: the diff shows only the two new select-list lines (`(select count(*) from public.project_likes ...` and `exists (select 1 from public.project_likes ...`) added. Every other line — the parameters, the `photos` coalesce/jsonb_agg subquery, the `join public.contractor_profiles`, the cursor `where` clause, `order by`/`limit`, and `language sql security definer set search_path=public stable` — must be byte-identical between the two files. Also manually confirm: `revoke`/`grant` lines reference the same full 3-argument signature `(timestamptz, uuid, int)` as before, and `project_likes`'s `create table` has no `grant`/`revoke` statements referencing `anon`/`authenticated` anywhere in the new migration (search the file for the literal strings `anon` and `authenticated` — they should appear only in `toggle_project_like`'s and `get_project_feed`'s own grant lines, never attached to `project_likes` directly).

- [ ] **Step 3: Commit**

```bash
git add supabase/migrations/20260717100100_project_feed_likes.sql
git commit -m "Add project_likes table, toggle_project_like RPC, extend get_project_feed"
```

- [ ] **Step 4: STOP for human migration push**

This task ends here. Report status as DONE and tell the human: "Migration written and committed. This needs `supabase db push` run by you before Task 3's live verification can work. Task 2 (frontend code + typecheck) does not depend on this being pushed yet." Do not run `supabase db push` yourself under any circumstance.

---

### Task 2: `/feed` — like button

**Files:**
- Modify: `src/routes/feed.tsx`
- Modify: `docs/FLOWS.md`

**Interfaces:**
- Consumes: `toggle_project_like(p_project_id)` and `get_project_feed`'s new `like_count`/`liked_by_me` fields from Task 1 (contract only — this task's own typecheck does not require Task 1's migration to be live).
- Produces: nothing consumed elsewhere.

The current `src/routes/feed.tsx` (156 lines, already includes the pagination-race-condition fix from the core-browsing sub-project — work from this exact content, not any earlier version):

```tsx
import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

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
  const [items, setItems] = useState<FeedItem[]>([]);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const fetchingRef = useRef(false);
  const itemsRef = useRef<FeedItem[]>([]);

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

- [ ] **Step 1: Add the `useAuth` import and hook call**

Change:
```tsx
import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
```
to:
```tsx
import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
```

- [ ] **Step 2: Add `like_count`/`liked_by_me` to `FeedItem`**

Change:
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
}
```
to:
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
}
```

- [ ] **Step 3: Add `useAuth()` call, `togglingLikeId` state, and `handleToggleLike`**

Change:
```tsx
function ProjectFeed() {
  const [items, setItems] = useState<FeedItem[]>([]);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const fetchingRef = useRef(false);
  const itemsRef = useRef<FeedItem[]>([]);
```
to:
```tsx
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
```

- [ ] **Step 4: Add the like button below each card's photo grid**

Change:
```tsx
              <div className="mt-3 flex flex-wrap gap-3">
                {item.photos.map((photo) => (
                  <a key={photo.id} href={photo.photo_url} target="_blank" rel="noreferrer">
                    <img src={photo.photo_url} alt={item.title} className="h-24 w-24 object-cover" />
                  </a>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
```
to:
```tsx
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
```

- [ ] **Step 5: Update `docs/FLOWS.md`'s `/feed` row**

Current (line 126):
```
| `/feed` page | ✅ | `feed.tsx`, `get_project_feed()` RPC | Aggregates all contractors' projects into one paginated, ungated feed (open to signed-out visitors too), newest first, via keyset pagination + infinite scroll. Fixed 2026-07-17 (`docs/specs/2026-07-17-project-feed-core.md`) -- sub-project 1 of 4 (core browsing; likes/comments/saves not yet built, see `TODO.md`). |
```

Change to:
```
| `/feed` page | ✅ | `feed.tsx`, `get_project_feed()` RPC, `toggle_project_like()` RPC | Aggregates all contractors' projects into one paginated, ungated feed (open to signed-out visitors too), newest first, via keyset pagination + infinite scroll. Sub-project 1, core browsing, fixed 2026-07-17 (`docs/specs/2026-07-17-project-feed-core.md`). Sub-project 2, likes, added 2026-07-17 (`docs/specs/2026-07-17-project-feed-likes.md`) -- like count visible to everyone, toggling requires sign-in (rejected server-side for a signed-out caller, not just hidden client-side). Comments/saves not yet built, see `TODO.md`. |
```

- [ ] **Step 6: Type-check**

Run: `bunx tsc --noEmit`
Expected: no errors referencing `feed.tsx`.

- [ ] **Step 7: Commit**

```bash
git add src/routes/feed.tsx docs/FLOWS.md
git commit -m "feed.tsx: add like button (toggle_project_like)"
```

---

### Task 3: Real browser verification (human must confirm the migration is live first)

Before attempting anything in this task, confirm with the human whether Task 1's migration has actually been pushed (`supabase db push` run) — do not assume. If it has not been pushed yet, stop and report this precondition rather than attempting the checklist below.

Once the migration is confirmed live, this task's checklist needs 2 real signed-in test accounts and a live browser — creating a second account is a normal signup, no special credentials needed, so this can plausibly be attempted via a live dev server + browser tool if available in this session.

- [ ] **If the migration is live and a live dev server + browser tool is available:**
  1. Visit `/feed` signed out. Confirm each card shows a like count (even 0) and a "Sign in to like" prompt instead of a clickable like button.
  2. Sign in as a real test contractor. Confirm the like button now renders (heart icon + count), clickable.
  3. Click it. Confirm the count increments and the icon fills in, without a full page reload.
  4. Click it again. Confirm the count decrements and the icon empties — a genuine toggle, not a one-way action.
  5. Reload the page. Confirm the liked state persists correctly (matches whatever the last toggle left it at).
  6. Sign in as a SECOND different test contractor (a normal signup) and like the same project. Confirm the count reflects both likes, and this second account's own `liked_by_me` correctly starts unliked before they click.
  7. Regression: confirm the rest of the feed (infinite scroll, contractor-link navigation, existing card content) is completely unaffected by this change.

- [ ] **If the migration is not yet live, or no live browser/dev-server access is available:** report which of the above could not be run, and hand back to the human with this exact checklist.

Once this passes (either via this session or the human), the plan is complete and ready for the final whole-branch review.
