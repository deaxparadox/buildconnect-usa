# Admin Moderation View — Design Spec

**Branch:** `feature/admin-moderation` (base: `master`)

## Problem

ISSUE-17 (external review, 2026-07-15) noted no unified moderation view exists — reviews and projects are only visible inline on each contractor's own public profile, never aggregated for an admin. The admin overview page (shipped 2026-07-19) covers stats; this is the other, separate remaining piece: a cross-contractor view so an admin can find and moderate content without visiting every profile individually. (The other ISSUE-17 sub-claim, a user search/management screen, is a separate, bigger sub-project — deliberately not folded in here.)

## Goal

One admin page listing every review and every project across the whole platform, with a company-name filter and delete actions, reusing the existing delete RPCs.

## Non-Goals

- No new delete logic — `delete_review()`/`delete_project()` already support admin-delete via `has_role`; this page only adds a way to *find* content to delete, not a new moderation mechanism.
- No approval queue, no edit capability — delete-only, matching every other moderation surface in this app (the inline "Remove (admin)" actions on profile pages).
- No pagination — current scale (5 reviews, 42 projects) doesn't need it; matches this project's established "no pagination in V1, revisit if it ever matters" pattern (Reviews, saved-projects).
- No server-side search — the RPCs return everything; filtering happens client-side over the already-loaded list, avoiding a round-trip per keystroke for data that's already in memory.
- No content moderation for profiles themselves (`docs/FLOWS.md` §11 already lists this as a separate, not-yet-designed item).
- User search/management screen — separate sub-project, not addressed here.

## Design

### 1. New RPC: `admin_list_all_reviews`

```sql
create type public.admin_review_row as (
  id uuid,
  rating smallint,
  comment text,
  created_at timestamptz,
  reviewer_company_name text,
  reviewer_slug text,
  reviewee_company_name text,
  reviewee_slug text
);

create or replace function public.admin_list_all_reviews()
returns setof public.admin_review_row
language plpgsql security definer set search_path=public stable as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'only an admin can list all reviews';
  end if;

  return query
  select
    r.id, r.rating, r.comment, r.created_at,
    reviewer.company_name, reviewer.slug,
    reviewee.company_name, reviewee.slug
  from public.reviews r
  left join public.contractor_profiles reviewer on reviewer.user_id = r.reviewer_id
  left join public.contractor_profiles reviewee on reviewee.user_id = r.reviewee_id
  order by r.created_at desc;
end;
$$;

revoke execute on function public.admin_list_all_reviews() from public, anon;
grant execute on function public.admin_list_all_reviews() to authenticated;
```

`LEFT JOIN` on both sides — a reviewer or reviewee might have no `contractor_profiles` row (same precedent as the existing public `get_reviews_for_contractor`, which already handles this gracefully).

### 2. New RPC: `admin_list_all_projects`

```sql
create type public.admin_project_row as (
  id uuid,
  title text,
  description text,
  created_at timestamptz,
  contractor_company_name text,
  contractor_slug text,
  photo_count bigint
);

create or replace function public.admin_list_all_projects()
returns setof public.admin_project_row
language plpgsql security definer set search_path=public stable as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'only an admin can list all projects';
  end if;

  return query
  select
    p.id, p.title, p.description, p.created_at,
    cp.company_name, cp.slug,
    (select count(*) from public.project_photos ph where ph.project_id = p.id)
  from public.projects p
  join public.contractor_profiles cp on cp.id = p.contractor_id
  order by p.created_at desc;
end;
$$;

revoke execute on function public.admin_list_all_projects() from public, anon;
grant execute on function public.admin_list_all_projects() to authenticated;
```

Inner `JOIN` — a project can't exist without its owning contractor (enforced by the existing foreign key), unlike reviews' reviewer/reviewee which can lack a profile.

Both RPCs match `admin_get_overview_stats`/`admin_list_verification_queue`'s exact pattern: `has_role` check first, raising an exception (not returning null/empty) for a non-admin; `authenticated`-only grant, `public`/`anon` revoked. No changes to any existing table's grants — both are read-only aggregations over existing data.

### 3. New page: `src/routes/admin/moderation.tsx`

Fetches both RPCs once on mount. One search input filters both sections client-side (substring match, case-insensitive, against `reviewer_company_name`/`reviewee_company_name` for reviews and `contractor_company_name` for projects).

**Reviews section**: each row shows rating, comment text, reviewer → reviewee (both as links to their profiles via `slug`, falling back to a plain label if a side has no profile — same fallback convention as the public reviews list), and a Delete button calling `delete_review(p_review_id)` (the existing RPC — already admin-capable, no new authorization logic needed).

**Projects section**: each row shows title, contractor (linked via `slug`), photo count, and a Delete button calling `delete_project(p_project_id)` (existing RPC, same reasoning).

Both delete buttons remove the row from the local list on success (no refetch needed) and show a toast on failure, matching this app's established write-action conventions.

### 4. Admin sub-nav

Add a third tab to the existing admin sub-nav (`src/routes/admin/route.tsx`'s `SUB_NAV_LINKS`, added during the overview-page sub-project): `{ to: "/admin/moderation", label: "Moderation" }`.

## Testing

Hostile-client checks:
- `admin_list_all_reviews`/`admin_list_all_projects` both rejected for a non-admin `authenticated` caller and for a signed-out caller.

Real-browser checks:
- Sign in as admin, visit `/admin/moderation`. Confirm both sections show real reviews/projects matching what's actually in the database.
- Type a company name into the search box. Confirm both sections filter down to matching rows, with no page reload or network request per keystroke.
- Delete a review from this page. Confirm it disappears from the list and — separately, by revisiting the reviewed contractor's public profile — confirm it's actually gone there too (not just hidden locally).
- Delete a project from this page. Confirm the same, cross-checked against the contractor's public Projects section.
- Confirm the sub-nav shows all three tabs (Overview | Verification | Moderation) with the correct one active on each page.

## Global Constraints

- Both RPCs must reject a non-admin caller server-side (in the RPC body), not just rely on the frontend not showing the page to non-admins.
- No changes to any existing table's grants — both are read-only aggregate RPCs over existing data.
- No changes to `delete_review()` or `delete_project()`'s own logic — reused as-is.
- No changes to `/admin` (overview) or `/admin/verification`'s own page logic — only the shared layout (`admin/route.tsx`) gains the third sub-nav tab.
