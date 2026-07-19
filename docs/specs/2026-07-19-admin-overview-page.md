# Admin Overview Page — Design Spec

**Branch:** `feature/admin-overview` (base: `master`)

## Problem

The external-review pass (2026-07-15, ISSUE-17) confirmed there's no landing page at bare `/admin` — only `/admin/verification` exists — and no stats/KPIs anywhere in the codebase. An admin has no at-a-glance view of directory health or what needs their attention.

## Goal

A simple `/admin` landing page showing a handful of meaningful counts, with the one genuinely actionable item (the verification queue depth) front and center, linking straight to `/admin/verification`.

## Non-Goals

- No full analytics dashboard, no charts/graphs, no time-series data — this is early-stage, mostly-test-data scale; a handful of current totals is honest and sufficient.
- No user search/management screen — a separate, bigger ISSUE-17 sub-claim, not folded in here.
- No unified reviews+projects moderation view — projects/reviews moderation already exists inline on each contractor's own profile; aggregating it into one admin view is a bigger, separate piece of work.
- No project-feed engagement counts (likes/comments/saves) — not actionable for an admin, and current data is overwhelmingly test/QA-agent noise from this session's own verification runs, not real usage. Revisit once there's genuine traffic.
- No in-app way to grant the admin role — already a separately tracked, out-of-scope item (`docs/FLOWS.md` §11).

## Design

### 1. New RPC: `admin_get_overview_stats`

```sql
create or replace function public.admin_get_overview_stats()
returns table (
  pending_verification_count bigint,
  unverified_count bigint,
  verified_count bigint,
  rejected_count bigint,
  free_tier_count bigint,
  pro_tier_count bigint,
  elite_tier_count bigint,
  total_reviews bigint,
  total_projects bigint
)
language plpgsql security definer set search_path=public stable as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'only an admin can view overview stats';
  end if;

  return query
  select
    (select count(*) from public.contractor_profiles where verification_status = 'pending'),
    (select count(*) from public.contractor_profiles where verification_status = 'unverified'),
    (select count(*) from public.contractor_profiles where verification_status = 'verified'),
    (select count(*) from public.contractor_profiles where verification_status = 'rejected'),
    (select count(*) from public.contractor_profiles where membership_tier = 'free'),
    (select count(*) from public.contractor_profiles where membership_tier = 'pro'),
    (select count(*) from public.contractor_profiles where membership_tier = 'elite'),
    (select count(*) from public.reviews),
    (select count(*) from public.projects);
end;
$$;

revoke execute on function public.admin_get_overview_stats() from public, anon;
grant execute on function public.admin_get_overview_stats() to authenticated;
```

Same shape as the existing `admin_list_verification_queue`/`admin_get_verification_detail` (`supabase/migrations/20260707140200_admin_read_rpcs.sql`): granted to `authenticated`, real gating is the `has_role` check in the body (a non-admin `authenticated` caller is rejected with an exception, not a silent empty result). No new tables, no changes to any existing table's grants.

Each aggregate `select count(*) from t where ...` always returns exactly one row (zero is a valid, real count, not an absence), so there's no composite-null footgun here — unlike a lookup-by-id RPC, this always has something to return.

### 2. New route: `src/routes/admin/index.tsx`

Fetches `admin_get_overview_stats()` once on mount. Renders:
- A prominent card/section: **"N pending verification"**, linking to `/admin/verification` — the one actionable item on this page.
- Verification status breakdown: unverified / verified / rejected counts, plain text or badges.
- Membership tier breakdown: Free / Pro / Elite counts.
- Reviews total, Projects total.

`/admin`'s existing layout (`src/routes/admin/route.tsx`) already gates the whole route group on the `admin` role via `beforeLoad` — this new page inherits that for free, no additional auth code needed in the page itself.

### 3. Admin sub-nav

Since `/admin` now has two real destinations (this new Overview page and the existing Verification queue), add a small persistent sub-nav to `src/routes/admin/route.tsx`, mirroring the dashboard's exact existing pattern (`src/routes/_authenticated/dashboard/route.tsx`'s `SUB_NAV_LINKS`):

```tsx
const SUB_NAV_LINKS = [
  { to: "/admin", label: "Overview" },
  { to: "/admin/verification", label: "Verification" },
] as const;
```

Same `activeProps`/`activeOptions` styling as the dashboard sub-nav (active tab gets `border-b-2 border-gold`, exact-match only for the bare `/admin` link so it doesn't stay highlighted while on `/admin/verification`).

## Testing

Hostile-client check:
- `admin_get_overview_stats` rejected for a non-admin `authenticated` caller (existing pattern — same rejection style as `admin_list_verification_queue`).
- Rejected for a signed-out caller (no session).

Real-browser check:
- Sign in as a non-admin — confirm `/admin` still redirects away (existing `beforeLoad` behavior, unchanged).
- Sign in as an admin — confirm `/admin` shows real counts matching what's actually in the database (spot-check at least the pending-verification count against the actual `/admin/verification` queue list).
- Confirm the sub-nav shows both tabs, with the correct one highlighted on each page, and clicking between them navigates correctly.
- Clicking the pending-verification link/card navigates to `/admin/verification`.

## Global Constraints

- `admin_get_overview_stats` must reject a non-admin caller server-side (in the RPC body), not just rely on the frontend not showing the page to non-admins.
- No changes to any existing table's grants — this is a read-only aggregate RPC over existing data.
- No changes to `/admin/verification`'s own page logic — only the shared layout (`admin/route.tsx`) gains the sub-nav.
