# Spec — Contractor directory + search (`src/routes/contractors.tsx`)

**Branch:** `master` (base: `master`) — continuing the existing convention on this repo, no separate feature branch requested.
**Date:** 2026-07-06
**Refs:** `docs/V1-DECISIONS-AND-SCOPE.md` (Week 1: "Directory + search (California cities): filters by trade/city, verified-first ranking"), `docs/TODO.md`, `docs/BUILDCONNECT-ANALYSIS.md` §6 (Phase 2, background only).

## Context

`contractors.tsx` is currently a disabled placeholder. This is the first Week 1 feature (chosen ahead of profile polish and verification because it uses schema that already exists, has no new blockers, and per the codebase analysis is the single biggest visible gap between the app and its marketing copy). Reached via brainstorming with the user; all decisions below were explicitly confirmed, not assumed.

## Decisions confirmed during brainstorming

1. **City filtering is a normalized reference table, not fuzzy-matched free text.** `city` on `contractor_profiles` is free text today (no canonical list exists anywhere in the schema) — fuzzy/autocomplete matching against that data would permanently launder "LA" vs "Los Angeles" vs "L.A." as unrelated values and would undercut the SEO city-pages already on the iteration list. Explicit user direction: solve this properly, not with a patch. Mirrors the existing `trades` table pattern exactly.
2. **Trade filter is multi-select** (OR logic) — matches `contractor_trades` already being many-to-many.
3. **Sort:** featured-verified-first as the default, plus a visible sort picker (Newest / Alphabetical / Most relevant) — not a fixed, un-overridable order.
4. **Pagination:** numbered pages (not infinite scroll) — URL-shareable, simpler correctness, cheaper on mobile data.
5. **`featured` flag boosts ranking** within verified contractors — the column already exists (admin-set, protected by the security-fixes trigger) and is currently unused anywhere; this gives it a real purpose ahead of Week 2's paid tiers.
6. **A free-text company-name search box** sits alongside the structured filters.
7. **Query/pagination architecture is a Postgres RPC function**, not client-composed PostgREST filters — chosen over query composition because filtering a parent by a multi-value child-table match (`contractor_trades`) via PostgREST's embedded-resource `!inner` filtering risks duplicate parent rows, and getting an accurate total count for numbered pagination alongside that kind of filter is awkward. A single SQL function using `EXISTS` for trade matching and a `count(*) over()` window function for the total avoids both problems in one testable place.

## Scope

**In scope:**
- New `cities` table (mirrors `trades`: `id`, `slug`, `name`, `state`, `sort_order`), seeded with ~100+ real California cities by population. `state`-aware from day one so other states are just more rows later, not a redesign.
- `contractor_profiles.city_id UUID REFERENCES cities(id)`, replacing the free-text `city` column (clean cutover — no real production data exists yet to migrate).
- Follow-on updates to objects that reference the old `city` column: `contractor_profiles_public` view, the anon column grant, and the `authenticated` column grant (both added in the security-fixes migration) — all three need `city` swapped for `city_id`. This is a new migration, since the already-applied ones can't be edited.
- `dashboard.tsx`'s city input changes from free text to a searchable combobox against `cities` (same interaction pattern the trades checkboxes already establish).
- `contractor.$slug.tsx` resolves `city_id` to a display name (via the same cached `cities` list the directory uses, or a simple join — implementation detail, not a design fork).
- `search_contractors(trade_ids uuid[], city_id uuid, query text, sort text, page int, page_size int)` RPC — queries `contractor_profiles_public` (already safe columns, `security_invoker=true`), returns rows + total count. Not `SECURITY DEFINER` — it's a correctness/complexity tool, not a privilege boundary.
- `contractors.tsx` implementation: URL-search-param-driven filter state (zod-validated, same pattern as `auth.tsx`), filter bar (trade multi-select, city combobox, name search, sort picker; collapses into a `sheet` drawer on mobile), results card grid, `pagination.tsx`-driven page control, skeleton loading state, empty state, inline error+retry state.

**Out of scope (explicit):**
- SEO programmatic pages (`/contractors/$trade/$city`) — separate iteration-list item; this spec just avoids closing the door on it (URL search params, not opaque state).
- Any directory-visibility gating by membership tier — that's Week 2's Stripe/memberships work; for now the directory shows all contractors regardless of tier.
- A shared/reusable combobox abstraction — building one directly in `contractors.tsx` and `dashboard.tsx` each for now; no second+third consumer yet to justify extracting one.

## Technical plan

### Migration 1 — `cities` table + FK cutover
```sql
create table public.cities (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  state text not null default 'CA',
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
grant select on public.cities to anon, authenticated;
grant all on public.cities to service_role;
alter table public.cities enable row level security;
create policy "Cities public" on public.cities for select using (true);

insert into public.cities (slug, name, state, sort_order) values
  ('los-angeles', 'Los Angeles', 'CA', 1),
  ('san-diego', 'San Diego', 'CA', 2),
  -- ... ~100+ CA cities by population, implementation detail
  ;

alter table public.contractor_profiles add column city_id uuid references public.cities(id);
create index idx_contractor_city_id on public.contractor_profiles(city_id);
alter table public.contractor_profiles drop column city;
```

### Migration 2 — propagate the column rename through views/grants
- Recreate `contractor_profiles_public` with `city_id` in place of `city`.
- Re-run the anon safe-column `GRANT SELECT (...)` with `city_id` in place of `city`.
- Re-run the authenticated safe-column `GRANT SELECT (...)` (from `20260706130100_fix_authenticated_column_grant.sql`) with `city_id` in place of `city`.

### Migration 3 — `search_contractors` RPC
```sql
create or replace function public.search_contractors(
  p_trade_ids uuid[] default null,
  p_city_id uuid default null,
  p_query text default null,
  p_sort text default 'relevant',
  p_page int default 1,
  p_page_size int default 20
)
returns table (
  -- contractor_profiles_public columns ..., total_count bigint
)
language sql stable as $$
  select cp.*, count(*) over() as total_count
  from public.contractor_profiles_public cp
  where (p_city_id is null or cp.city_id = p_city_id)
    and (p_query is null or cp.company_name ilike '%' || p_query || '%')
    and (
      p_trade_ids is null or exists (
        select 1 from public.contractor_trades ct
        where ct.contractor_id = cp.id and ct.trade_id = any(p_trade_ids)
      )
    )
  order by
    (cp.verification_status = 'verified') desc,
    cp.featured desc,
    case when p_sort = 'newest' then cp.created_at end desc,
    case when p_sort = 'alphabetical' then cp.company_name end asc,
    cp.id  -- deterministic final tiebreaker: without this, ties on every
           -- other clause make OFFSET/LIMIT pagination unstable (rows can
           -- shift between pages, causing skips/duplicates across page loads)
  offset (p_page - 1) * p_page_size
  limit p_page_size;
$$;
grant execute on function public.search_contractors to anon, authenticated;
```
(Exact SQL to be finalized during implementation — this establishes the shape and the security posture: `stable`, not `security definer`, callable by anon and authenticated since it only ever touches the already-public view.)

### Frontend
- `contractors.tsx`: zod search schema (`trades: string[]`, `city: string`, `q: string`, `sort: enum`, `page: number`), `useQuery` keyed on the search object calling `.rpc('search_contractors', {...})`, plus a separate long-cached `useQuery` for the `cities` and `trades` filter-option lists.
- Filter bar, results grid, pagination, empty/error/loading states as described in the brainstorming sections above.
- `dashboard.tsx`: city input → combobox writing `city_id`.

## Testing plan
- RPC correctness (direct calls, script-based like the earlier hostile-client test): anon can call it; featured-then-verified-first ordering is correct; multi-trade selection returns contractors matching *any* selected trade with no duplicate rows; `total_count` is accurate and consistent across pages.
- Browser click-through: filter bar interactions (trade multi-select, city combobox, name search, sort), mobile filter sheet, empty state, error+retry state, pagination controls — signed-out and signed-in.
- No new RLS/security surface is introduced (RPC wraps the already-public view), so this doesn't need the hostile-client adversarial rigor the auth work needed — standard functional testing is the right bar here.
