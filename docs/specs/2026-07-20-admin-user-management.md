# Admin User Search/Management Screen — Design Spec

**Branch:** `feature/admin-user-management` (base: `master`)

## Problem

The last remaining piece of ISSUE-17 (external review, 2026-07-15). The overview page and moderation view (both shipped 2026-07-19) cover stats and content moderation; there's still no way for an admin to search/browse all contractors or act on their tier/featured status.

## Goal

One admin page listing every contractor, with a company-name/email filter, and the ability for an admin to manually set a contractor's membership tier and featured status.

## Non-Goals

- No way to grant/revoke the `admin` role from this screen — separately tracked (`docs/FLOWS.md` §11), stays a direct SQL statement.
- No editing of any other contractor profile field (company name, contact info, license number, etc.) — this screen is for tier/featured management and lookup, not full profile editing.
- No pagination — 139 current rows renders fine in a compact list; revisit if it grows into the hundreds/thousands.
- No server-side search — filtering happens client-side over the already-loaded full list, same as the moderation view.
- No confirmation dialogs on tier/featured changes — matches this app's existing immediate-action admin convention (the moderation view's deletes are also immediate).

## Design

### 1. New RPC: `admin_list_contractors`

```sql
create type public.admin_contractor_row as (
  id uuid,
  user_id uuid,
  company_name text,
  contact_email text,
  login_email text,
  slug text,
  city text,
  state text,
  verification_status public.verification_status,
  membership_tier public.membership_tier,
  featured boolean,
  created_at timestamptz
);

create or replace function public.admin_list_contractors()
returns setof public.admin_contractor_row
language plpgsql security definer set search_path=public stable as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'only an admin can list contractors';
  end if;

  return query
  select cp.id, cp.user_id, cp.company_name, cp.email, u.email, cp.slug, cp.city, cp.state,
         cp.verification_status, cp.membership_tier, cp.featured, cp.created_at
  from public.contractor_profiles cp
  join auth.users u on u.id = cp.user_id
  order by cp.created_at desc;
end;
$$;

revoke execute on function public.admin_list_contractors() from public, anon;
grant execute on function public.admin_list_contractors() to authenticated;
```

**Two distinct emails, deliberately separated**: `contact_email` is `contractor_profiles.email` — a business-contact field the contractor fills in themselves (can be blank, or a shared address like `info@company.com`), already shown publicly on their profile. `login_email` is `auth.users.email` — the actual credential they signed up with, never shown anywhere else in the app. An admin searching "by email" almost certainly means the login email (e.g. "find this person's account"), so search matches against both, and the UI should visually distinguish them (label `login_email` as "Account email", `contact_email` as "Public contact email") rather than presenting one unlabeled "email" field that conflates the two.

Selects both directly — columns normally locked down from `authenticated`'s own grant for PII reasons, but this RPC runs `SECURITY DEFINER` (bypassing the grant, same as every other admin read RPC in this codebase) and is itself gated by the `has_role` check, so this doesn't reopen the PII lockdown. Joining `auth.users` for display purposes is safe here specifically because the join is inside a `SECURITY DEFINER` function already gated on admin — an ungated RPC joining `auth.users` would be a real PII leak, but this one only ever runs for a caller who already passed the admin check.

### 2. New RPC: `admin_set_membership_tier`

```sql
create or replace function public.admin_set_membership_tier(p_contractor_id uuid, p_tier public.membership_tier)
returns void
language plpgsql security definer set search_path=public as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'only an admin can set membership tier';
  end if;

  update public.contractor_profiles set membership_tier = p_tier where id = p_contractor_id;
end;
$$;

revoke execute on function public.admin_set_membership_tier(uuid, public.membership_tier) from public, anon;
grant execute on function public.admin_set_membership_tier(uuid, public.membership_tier) to authenticated;
```

**Why this is allowed to write a column normally locked to admin/service_role only**: the status-protection trigger (`protect_contractor_status_columns`, `supabase/migrations/20260706120100_security_fixes.sql`) checks `auth.uid() IS NOT NULL AND NOT has_role(auth.uid(), 'admin')` — `auth.uid()` reflects the real calling session even inside a `SECURITY DEFINER` function (it's not affected by function ownership), so a genuine admin caller's `UPDATE` passes through the trigger untouched. This RPC's own `has_role` check is a second, independent gate (defense in depth, matching every other admin write RPC's double-guard convention in this codebase).

**Explicit risk, must be documented in the UI**: this bypasses the normal Stripe checkout/webhook flow entirely. If Stripe's webhook later fires for this contractor (their next natural renewal, cancellation, or any other subscription event), `sync_membership_from_stripe()` will overwrite this manual value with whatever Stripe's records say — silently undoing the override. This is an accepted tradeoff for a comping/stuck-sync-fixing tool, not a bug, but the admin using it should understand the override isn't permanent if Stripe has an opinion later.

### 3. New RPC: `admin_set_featured`

```sql
create or replace function public.admin_set_featured(p_contractor_id uuid, p_featured boolean)
returns void
language plpgsql security definer set search_path=public as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'only an admin can set featured status';
  end if;

  update public.contractor_profiles set featured = p_featured where id = p_contractor_id;
end;
$$;

revoke execute on function public.admin_set_featured(uuid, boolean) from public, anon;
grant execute on function public.admin_set_featured(uuid, boolean) to authenticated;
```

Same trigger-exemption reasoning as `admin_set_membership_tier`. Unlike tier, `featured` has no competing writer (nothing else in the app ever sets it), so there's no drift risk here.

All three RPCs: `authenticated`-only grant, `public`/`anon` revoked, `has_role` check as the first statement (or only statement, for the two writes) raising an exception for a non-admin — matching every other admin RPC's pattern this session.

### 4. New page: `src/routes/admin/users.tsx`

Fetches `admin_list_contractors()` once on mount. One search input filters the list client-side (case-insensitive substring match against `company_name`, `contact_email`, or `login_email`).

Each row shows: company name (linked to `/contractor/$slug`), account email (`login_email`), city/state, a verification-status badge (read-only display — verification changes stay in `/admin/verification`'s existing approve/reject flow, not duplicated here), a **membership tier `<select>`** (Free/Pro/Elite) that calls `admin_set_membership_tier` on change, and a **featured `<input type="checkbox">`** that calls `admin_set_featured` on toggle. Both update local state on success and show a toast on failure (reverting the control to its prior value). `contact_email` (public contact info) is not shown as a separate column — it's already visible on the contractor's own public profile page, one click away via the company-name link — but is still included in the search match.

Add a 4th tab to the admin sub-nav (`src/routes/admin/route.tsx`'s `SUB_NAV_LINKS`, currently 3 tabs after the moderation-view sub-project): `{ to: "/admin/users", label: "Users" }`.

## Testing

Hostile-client checks:
- All three RPCs rejected for a non-admin `authenticated` caller and for a signed-out caller.
- Confirm a non-admin/signed-out direct `UPDATE` attempt on `contractor_profiles.membership_tier`/`featured` is still rejected by the existing status-protection trigger (unchanged, pre-existing behavior — this spec doesn't touch that trigger).

Real-browser checks:
- Sign in as admin, visit `/admin/users`. Confirm the list shows real contractors matching the database (spot-check the total count against the overview page's own contractor-status-breakdown counts, which should sum to the same total).
- Search by a known company name, separately by a known account (login) email, and separately by a known public contact email. Confirm all three correctly filter to matching rows.
- Change a test contractor's tier via the dropdown. Confirm it updates immediately, and — separately — confirm the change is reflected on that contractor's actual account (e.g. they can now access directory search if bumped to Pro, or lose access if dropped to Free).
- Toggle a test contractor's featured checkbox. Confirm it persists across a page reload.
- Confirm the sub-nav shows all four tabs with the correct one active on `/admin/users`.

## Global Constraints

- All three RPCs must reject a non-admin caller server-side (in the RPC body), not just rely on the frontend not showing the page to non-admins.
- No changes to the `protect_contractor_status_columns` trigger, `sync_membership_from_stripe()`, or any Stripe Edge Function — this spec only adds new admin-only RPCs that the trigger's existing admin-exemption already permits.
- No changes to `/admin` (overview), `/admin/verification`, or `/admin/moderation`'s own page logic — only the shared layout (`admin/route.tsx`) gains the fourth sub-nav tab.
- No role-granting UI — stays out of scope per `docs/FLOWS.md` §11.
