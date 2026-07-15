-- Task 2 (cover photo upload) Step 7 real-browser QA found that saving the
-- profile form fails on every UPDATE (i.e. every save after the first) with:
--   42501 permission denied for table contractor_profiles
--   hint: Grant the required privileges to the current role with:
--         GRANT UPDATE ON public.contractor_profiles TO authenticated;
--
-- Root cause: 20260710100000_contractor_profiles_stripe_columns.sql narrowed
-- `authenticated`'s INSERT/UPDATE grant on contractor_profiles from
-- table-level to an explicit column allow-list, snapshotted from what
-- dashboard.tsx's save payload wrote *at that time* -- before this feature
-- added `cover_url` to that payload. `docs/specs/2026-07-15-company-profile-
-- polish.md`'s "No new database column or grant migration for `cover_url`
-- itself" reasoning ("UPDATE was never column-restricted, only SELECT was")
-- was true when `cover_url` was first added to the table (original Lovable
-- migration) but is no longer true as of 20260710100000, five days earlier
-- -- the spec's assumption wasn't re-checked against that later migration.
-- INSERT tolerated the gap (an explicit NULL for an ungranted column matches
-- the column default), which is why only the *second* save (an UPDATE) and
-- onward failed -- exactly what QA observed.
--
-- Fix: add `cover_url` to the column list, otherwise identical to
-- 20260710100000's grant.

REVOKE INSERT, UPDATE ON public.contractor_profiles FROM authenticated;

GRANT INSERT, UPDATE (
  user_id, company_name, slug, tagline, about, website, phone, email,
  city_id, state, license_number, license_state, year_founded, team_size,
  instagram, facebook, linkedin, insurance_verified, bonded, logo_url,
  cover_url
) ON public.contractor_profiles TO authenticated;
