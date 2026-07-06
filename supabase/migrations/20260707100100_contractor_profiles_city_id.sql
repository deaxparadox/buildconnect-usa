alter table public.contractor_profiles add column city_id uuid references public.cities(id);
create index idx_contractor_city_id on public.contractor_profiles(city_id);

-- contractor_profiles_public selects `city`, so Postgres refuses to drop the
-- column while the view still depends on it (2BP01). Drop the view here;
-- Task 3 recreates it (with city_id, plus the grants) as its first order of
-- business, so there's a brief window with no public view — acceptable
-- within one migration transaction, not acceptable to leave split across
-- separately-applied migrations.
drop view if exists public.contractor_profiles_public;

alter table public.contractor_profiles drop column city;
