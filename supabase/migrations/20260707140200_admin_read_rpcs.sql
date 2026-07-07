create or replace function public.admin_list_verification_queue(status_filter public.verification_status[])
returns table (
  id uuid, slug text, company_name text, city_id uuid, state text,
  verification_status public.verification_status, rejection_reason text, updated_at timestamptz
)
language plpgsql security definer set search_path=public stable as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'only an admin can list the verification queue';
  end if;
  return query
  select cp.id, cp.slug, cp.company_name, cp.city_id, cp.state, cp.verification_status, cp.rejection_reason, cp.updated_at
  from public.contractor_profiles cp
  where cp.verification_status = any(status_filter)
  order by cp.updated_at asc;
end; $$;

create or replace function public.admin_get_verification_detail(target_contractor_id uuid)
returns table (
  id uuid, company_name text, license_number text, license_state text,
  verification_status public.verification_status, rejection_reason text
)
language plpgsql security definer set search_path=public stable as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'only an admin can view verification review details';
  end if;
  return query
  select cp.id, cp.company_name, cp.license_number, cp.license_state, cp.verification_status, cp.rejection_reason
  from public.contractor_profiles cp
  where cp.id = target_contractor_id;
end; $$;

revoke execute on function public.admin_list_verification_queue(public.verification_status[]) from public, anon;
grant execute on function public.admin_list_verification_queue(public.verification_status[]) to authenticated;
revoke execute on function public.admin_get_verification_detail(uuid) from public, anon;
grant execute on function public.admin_get_verification_detail(uuid) to authenticated;
