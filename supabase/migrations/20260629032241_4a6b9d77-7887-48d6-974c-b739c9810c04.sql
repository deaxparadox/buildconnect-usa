
-- Recreate view with security_invoker so it respects RLS of the caller
DROP VIEW IF EXISTS public.contractor_profiles_public;

CREATE VIEW public.contractor_profiles_public
WITH (security_invoker = true) AS
SELECT
  id, user_id, slug, company_name, tagline, about,
  logo_url, cover_url, website, city, state, service_areas,
  year_founded, team_size, membership_tier, verification_status,
  insurance_verified, bonded, featured,
  linkedin, facebook, instagram,
  created_at, updated_at
FROM public.contractor_profiles;

GRANT SELECT ON public.contractor_profiles_public TO anon, authenticated;

-- Add anon SELECT policy on base table, but restrict via column-level grants
CREATE POLICY "Contractor anon read non-sensitive"
ON public.contractor_profiles
FOR SELECT
TO anon
USING (true);

-- Remove blanket anon SELECT, then grant only safe columns
REVOKE SELECT ON public.contractor_profiles FROM anon;
GRANT SELECT (
  id, user_id, slug, company_name, tagline, about,
  logo_url, cover_url, website, city, state, service_areas,
  year_founded, team_size, membership_tier, verification_status,
  insurance_verified, bonded, featured,
  linkedin, facebook, instagram,
  created_at, updated_at
) ON public.contractor_profiles TO anon;
