-- Admin user search/management screen. See
-- docs/specs/2026-07-20-admin-user-management.md.

create type public.admin_contractor_row as (
  id uuid,
  user_id uuid,
  company_name text,
  contact_email text,
  login_email text,
  slug text,
  city_id uuid,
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
  select cp.id, cp.user_id, cp.company_name, cp.email, u.email, cp.slug, cp.city_id, cp.state,
         cp.verification_status, cp.membership_tier, cp.featured, cp.created_at
  from public.contractor_profiles cp
  join auth.users u on u.id = cp.user_id
  order by cp.created_at desc;
end;
$$;

revoke execute on function public.admin_list_contractors() from public, anon;
grant execute on function public.admin_list_contractors() to authenticated;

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
