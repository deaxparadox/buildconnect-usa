-- Bug surfaced during hostile-client testing: `REVOKE SELECT (col, col) ON
-- table FROM role` only removes a column-level grant if one exists — it does
-- NOT narrow an existing TABLE-level grant. Migration 20260626070540 gave
-- `authenticated` a table-level `GRANT SELECT ... ON contractor_profiles`,
-- so the column-scoped REVOKE in 20260706120100 was a no-op: authenticated
-- could still read phone/email/license_number/license_state for every row
-- (confirmed — reading another user's row returned those columns rather
-- than a permission error; they just happened to be null in the test data).
--
-- Fix properly, mirroring how anon is already scoped (migration
-- 20260629032241): revoke the table-level grant entirely, then re-grant
-- SELECT only on the safe column list.

REVOKE SELECT ON public.contractor_profiles FROM authenticated;

GRANT SELECT (
  id, user_id, slug, company_name, tagline, about,
  logo_url, cover_url, website, city, state, service_areas,
  year_founded, team_size, membership_tier, verification_status,
  insurance_verified, bonded, featured,
  linkedin, facebook, instagram,
  created_at, updated_at
) ON public.contractor_profiles TO authenticated;
