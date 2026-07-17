# Project Feed — Core Browsing — Design Spec

**Branch:** `feature/project-feed-core` (base: `master`)

## Problem

`/feed` is currently a 19-line placeholder stub ("Feed launches in Phase 2"). Per `docs/V1-DECISIONS-AND-SCOPE.md`'s V1.1+ list, a real "project feed" is the first item to build now that V1 is being tested. This is sub-project 1 of 4 (core browsing → likes → comments → saves, each its own spec/plan/implementation cycle, decided with the user before starting).

## Goal

A real, browsable feed aggregating **all** contractors' projects (from the existing Portfolio feature's `projects`/`project_photos` tables) in one paginated view, newest first.

## Non-Goals (this sub-project only — deferred to their own later specs)

- No likes, comments, or saves/bookmarks — sub-projects 2-4, not started yet.
- No membership-tier gating — the feed is open to everyone, including signed-out visitors, same trust level as individual profile pages and reviews (confirmed with the user: this is a discovery/SEO surface, not a paid-tier perk like directory search).
- No "featured contractor" ranking boost — purely chronological (`created_at desc`) for this first version, even though the existing `featured` flag could theoretically be used for ranking later.
- No changes to the Portfolio feature itself (`projects`/`project_photos` tables, `get_projects_for_contractor()`, the per-profile `ContractorProjectsSection`) — this sub-project only adds a new, separate read path across all contractors; the existing per-contractor display is untouched.

## Design

### 1. New RPC: `get_project_feed`

Follows the exact established pattern from `get_projects_for_contractor()` (`supabase/migrations/20260714100300_get_projects_for_contractor.sql`): a `SETOF` composite type, ungated, granted to `anon, authenticated` — same trust level as `get_reviews_for_contractor`/`get_projects_for_contractor`, since this is public-facing content on already-public profiles.

```sql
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

**Keyset pagination, not offset**: the first call passes no cursor (`cursor_created_at`/`cursor_id` both null) and gets the newest `page_size` projects. Each subsequent call passes the `created_at`/`id` of the last row from the previous page as the cursor, using the row-comparison `(p.created_at, p.id) < (cursor_created_at, cursor_id)` to fetch strictly older rows — stable even if new projects are inserted concurrently between page loads (unlike `OFFSET`, which would skip or duplicate rows in that case). `id` is the tiebreaker for rows sharing the same `created_at` timestamp exactly. `page_size` is clamped to a max of 50 server-side so a client can't request an unbounded page.

**Why one row per project, not one row per photo**: matches the chosen "full project card" design — a page boundary must fall between projects, never split a single project's photos across two pages.

### 2. `src/routes/feed.tsx` (replacing the stub)

- Fetches the first page via `get_project_feed()` with no cursor on mount.
- Renders one card per project: contractor's logo + company name (linking to `/contractor/$slug`), project title, description, and a grid of the project's photos (reusing the same photo-grid presentation already established in `ContractorProjectsSection` on the public profile page, not inventing a new one).
- Infinite scroll: an `IntersectionObserver`-based sentinel element near the bottom of the list triggers fetching the next page (passing the last-loaded project's `created_at`/`id` as the cursor) once it enters the viewport, appending results to the existing list.
- Empty state (zero projects anywhere yet): a plain message, no special design needed for V1.1's first ship.
- Loading state: a spinner on initial load; a smaller inline spinner at the bottom while fetching subsequent pages.

## Testing

Real browser click-through, no mocking, signed-out AND signed-in:

1. Visit `/feed` signed out. Confirm real projects from multiple different contractors render (not just one contractor's), newest first.
2. Confirm each card shows the contractor's logo/name (linking correctly to their profile), title, description, and photos.
3. Scroll down until near the bottom. Confirm more projects load automatically (infinite scroll), without needing to click anything.
4. Confirm scrolling all the way through eventually reaches a natural end (no more results) without erroring or looping.
5. Repeat signed in as a Free-tier contractor — confirm the feed is identical to the signed-out view (not gated).
6. Regression: confirm `/contractor/$slug`'s own "Projects" section (`ContractorProjectsSection`) is completely unaffected — still shows only that contractor's own projects, unchanged.

## Global Constraints

- No changes to `projects`/`project_photos` RLS, grants, or the existing `get_projects_for_contractor()` RPC — this adds a new, separate read path only.
- The new RPC must be genuinely `SETOF` (no composite-null footgun) — a feed with zero projects anywhere returns an empty result set, not a truthy all-null row.
- `page_size` must be clamped server-side (max 50) regardless of what a client requests — never trust a client-supplied limit unbounded.
- `docs/FLOWS.md` should gain a new row for this flow in the same commit (currently `/feed` is documented as ❌ not built — update to ✅ once implemented).
