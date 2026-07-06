grant select (city_id) on public.contractor_profiles to anon;
grant select (city_id) on public.contractor_profiles to authenticated;

drop view if exists public.contractor_profiles_public;

create view public.contractor_profiles_public
with (security_invoker = true) as
select
  id, user_id, slug, company_name, tagline, about,
  logo_url, cover_url, website, city_id, state, service_areas,
  year_founded, team_size, membership_tier, verification_status,
  insurance_verified, bonded, featured,
  linkedin, facebook, instagram,
  created_at, updated_at
from public.contractor_profiles;

grant select on public.contractor_profiles_public to anon, authenticated;
