-- Admin overview page. See docs/specs/2026-07-19-admin-overview-page.md.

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
