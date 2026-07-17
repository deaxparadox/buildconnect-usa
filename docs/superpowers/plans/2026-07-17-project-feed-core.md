# Project Feed Core Browsing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace `/feed`'s placeholder stub with a real, paginated feed aggregating all contractors' projects, newest first.

**Architecture:** A new `get_project_feed()` RPC (keyset-paginated, following the exact established pattern of `get_projects_for_contractor()`) backs a rewritten `feed.tsx` that fetches pages on mount and via infinite scroll, reusing the existing photo-grid presentation from `ContractorProjectsSection`.

**Tech Stack:** PostgreSQL (composite type + `SETOF` function), TanStack Start/React 19, `IntersectionObserver` (native browser API, no new dependency).

## Global Constraints

- No changes to `projects`/`project_photos` RLS, grants, or the existing `get_projects_for_contractor()` RPC — this adds a new, separate read path only.
- The new RPC must be genuinely `SETOF` — a feed with zero projects returns an empty result set, not a truthy all-null row.
- `page_size` must be clamped server-side (max 50) regardless of what a client requests.
- `docs/FLOWS.md`'s existing `/feed` row must be updated in the same commit as Task 2.
- All database migrations are human-run (`supabase db push`) — no subagent or implementer may run this themselves, no exceptions.

---

### Task 1: `get_project_feed` RPC

**Files:**
- Create: `supabase/migrations/20260717100000_project_feed_rpc.sql`

**Interfaces:**
- Produces: `public.get_project_feed(cursor_created_at timestamptz default null, cursor_id uuid default null, page_size int default 20) returns setof public.project_feed_item`. `project_feed_item` fields: `id uuid, title text, description text, created_at timestamptz, photos jsonb, contractor_id uuid, company_name text, logo_url text, slug text`. Task 2's frontend calls this RPC by exactly this name and these parameter names.

- [ ] **Step 1: Write the migration**

Create `supabase/migrations/20260717100000_project_feed_rpc.sql` with this exact content:

```sql
-- Project Feed, sub-project 1 of 4 (core browsing). See
-- docs/specs/2026-07-17-project-feed-core.md.
--
-- Aggregates ALL contractors' projects into one paginated, ungated feed --
-- same trust level as get_projects_for_contractor/get_reviews_for_contractor
-- (public-facing content on already-public profiles, open to signed-out
-- visitors too). Keyset (cursor-based) pagination, not OFFSET: a genuinely
-- public, growing feed can have new projects inserted between page loads,
-- and OFFSET pagination would skip or duplicate rows in that case --
-- keyset on (created_at, id) is stable regardless of concurrent inserts.

create type public.project_feed_item as (
  id uuid,
  title text,
  description text,
  created_at timestamptz,
  photos jsonb,
  contractor_id uuid,
  company_name text,
  logo_url text,
  slug text
);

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
    cp.id as contractor_id, cp.company_name, cp.logo_url, cp.slug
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

- [ ] **Step 2: Review the SQL against the precedent it's modeled on**

There is no local Supabase database running in this environment (`supabase status` fails — this project only targets the hosted project directly), so this migration cannot be executed here. Verify correctness by direct comparison against `supabase/migrations/20260714100300_get_projects_for_contractor.sql`:

Run: `diff <(sed -n '/^create or replace function public.get_projects_for_contractor/,/^\$\$;/p' supabase/migrations/20260714100300_get_projects_for_contractor.sql) <(sed -n '/^create or replace function public.get_project_feed/,/^\$\$;/p' supabase/migrations/20260717100000_project_feed_rpc.sql)`

Expected: the diff shows the intended differences only — added `cursor_created_at`/`cursor_id`/`page_size` parameters, the added `join public.contractor_profiles`, the added `cp.id as contractor_id, cp.company_name, cp.logo_url, cp.slug` select-list columns, the added `where cursor_created_at is null or (p.created_at, p.id) < (cursor_created_at, cursor_id)` clause, and `limit least(page_size, 50)` replacing the absence of a limit. The `photos` subquery/coalesce logic, `language sql security definer set search_path=public stable`, and the overall structure should otherwise read as the same established pattern. Also manually confirm: `project_feed_item` is a `create type` (not `returns table`), matching `project_with_photos`'s own pattern exactly, and the function's `revoke ... from public` + `grant ... to anon, authenticated` lines are present and correctly reference the full 3-argument signature `(timestamptz, uuid, int)`.

- [ ] **Step 3: Commit**

```bash
git add supabase/migrations/20260717100000_project_feed_rpc.sql
git commit -m "Add get_project_feed RPC for the project feed's core browsing"
```

- [ ] **Step 4: STOP for human migration push**

This task ends here. Report status as DONE and tell the human: "Migration written and committed. This needs `supabase db push` run by you before Task 3's live verification can work. Task 2 (frontend code + typecheck) does not depend on this being pushed yet." Do not run `supabase db push` yourself under any circumstance.

---

### Task 2: `/feed` — real implementation

**Files:**
- Modify: `src/routes/feed.tsx` (currently a 19-line stub — full replacement)
- Modify: `docs/FLOWS.md`

**Interfaces:**
- Consumes: `get_project_feed(cursor_created_at, cursor_id, page_size)` from Task 1 (contract only — this task's own typecheck/build does not require Task 1's migration to be live, only its documented shape).
- Produces: nothing consumed elsewhere.

The current `src/routes/feed.tsx`:
```tsx
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/feed")({
  head: () => ({
    meta: [
      { title: "Project Feed — BuildConnect USA" },
      { name: "description", content: "Real construction projects from verified pros across America." },
    ],
  }),
  component: () => (
    <div className="container-app py-16">
      <h1 className="font-display text-4xl font-bold uppercase">Project Feed</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        Photos, before/afters, and jobsite updates from contractors on the
        network. Feed launches in Phase 2.
      </p>
    </div>
  ),
});
```

The existing photo-grid presentation to reuse, from `src/components/contractor-projects-section.tsx:77-83`:
```tsx
              <div className="mt-3 flex flex-wrap gap-3">
                {project.photos.map((photo) => (
                  <a key={photo.id} href={photo.photo_url} target="_blank" rel="noreferrer">
                    <img src={photo.photo_url} alt={project.title} className="h-24 w-24 object-cover" />
                  </a>
                ))}
              </div>
```

RPC calling convention already established in this codebase (`src/routes/contractor.$slug.tsx:44-46`): `const { data, error } = await (supabase as any).rpc("rpc_name", { param_name: value });` — this project does not use Supabase's generated-types workflow for RPC return shapes, so no special TypeScript type-generation step is needed; define the row type as a local TS interface instead (matching how `ProjectWithPhotos` is defined locally in `contractor-projects-section.tsx:9-15`).

- [ ] **Step 1: Replace `feed.tsx` with the real implementation**

Replace the entire file with:

```tsx
import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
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
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    fetchFeedPage(null)
      .then((page) => {
        setItems(page);
        setHasMore(page.length === PAGE_SIZE);
      })
      .finally(() => setLoadingInitial(false));
  }, []);

  useEffect(() => {
    if (loadingInitial || !hasMore) return;
    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setItems((current) => {
            const last = current[current.length - 1];
            if (!last || loadingMore) return current;
            setLoadingMore(true);
            fetchFeedPage({ created_at: last.created_at, id: last.id })
              .then((page) => {
                setItems((prev) => [...prev, ...page]);
                setHasMore(page.length === PAGE_SIZE);
              })
              .finally(() => setLoadingMore(false));
            return current;
          });
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loadingInitial, hasMore, loadingMore]);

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

      {items.length === 0 ? (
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

Note on the `IntersectionObserver` callback: it uses the `setItems((current) => { ...; return current; })` functional-update form purely to read the current `items` array's last element without needing `items` itself in the effect's dependency array (which would tear down and recreate the observer on every page append) — the callback returns `current` unchanged there since the actual page-fetch result is appended later via a separate `setItems((prev) => [...prev, ...page])` call inside the `.then()`.

- [ ] **Step 2: Regenerate the TanStack Router route tree**

`feed.tsx` already exists as a route file (it's a stub being replaced, not a new file), so no new route registration is needed and `routeTree.gen.ts` does not need regeneration for this task — confirm this by checking `src/routeTree.gen.ts` already contains a `/feed` entry before and after this change (it should be unchanged, since the route path itself didn't change).

- [ ] **Step 3: Update `docs/FLOWS.md`'s stale `/feed` row**

Current (line 126):
```
| `/feed` page | ❌ | `feed.tsx` | Placeholder stub (~19 lines). Separate from Portfolio — no plan written yet. |
```

Change to:
```
| `/feed` page | ✅ | `feed.tsx`, `get_project_feed()` RPC | Aggregates all contractors' projects into one paginated, ungated feed (open to signed-out visitors too), newest first, via keyset pagination + infinite scroll. Fixed 2026-07-17 (`docs/specs/2026-07-17-project-feed-core.md`) -- sub-project 1 of 4 (core browsing; likes/comments/saves not yet built, see `TODO.md`). |
```

- [ ] **Step 4: Type-check**

Run: `bunx tsc --noEmit`
Expected: no errors referencing `feed.tsx`.

- [ ] **Step 5: Commit**

```bash
git add src/routes/feed.tsx docs/FLOWS.md
git commit -m "Implement project feed core browsing (get_project_feed, infinite scroll)"
```

---

### Task 3: Real browser verification (human must confirm the migration is live first)

Before attempting anything in this task, confirm with the human whether Task 1's migration has actually been pushed (`supabase db push` run) — do not assume. If it has not been pushed yet, stop and report this precondition rather than attempting the checklist below (the RPC won't exist yet, and every call will fail).

Once the migration is confirmed live, this task's browser checklist doesn't require any human-only precondition beyond that (no admin credentials, no real email) — try with a live dev server + browser tool if available in this session, same pattern as several prior sub-projects this session.

- [ ] **If the migration is live and a live dev server + browser tool is available:**
  1. Visit `/feed` signed out. Confirm real projects from multiple different contractors render (this session's earlier Portfolio-feature test data should already provide multiple contractors with projects), newest first.
  2. Confirm each card shows the contractor's logo/name (linking correctly to their profile via `/contractor/$slug`), title, description, and photos.
  3. Scroll down until near the bottom. Confirm more projects load automatically without clicking anything, if there are enough projects seeded to exceed one page (`PAGE_SIZE = 20`) -- if fewer than 20 projects exist total, note this explicitly rather than reporting the infinite-scroll check as untestable-therefore-failed; it simply won't trigger with too little data, which is expected, not a bug.
  4. Confirm scrolling all the way through eventually reaches a natural end (the sentinel's spinner stops appearing, `hasMore` becomes false) without erroring or looping.
  5. Repeat signed in as a Free-tier contractor account. Confirm the feed is identical to the signed-out view.
  6. Regression: visit any contractor's own public profile (`/contractor/$slug`) and confirm their "Projects" section (`ContractorProjectsSection`) still shows only their own projects, completely unaffected by this change.

- [ ] **If the migration is not yet live, or no live browser/dev-server access is available:** report which of the above could not be run, and hand back to the human with this exact checklist.

Once this passes (either via this session or the human), the plan is complete and ready for the final whole-branch review.
