-- Fixes admin_list_contractors() throwing 42804 ("structure of query does
-- not match function result type") on every non-empty result. Found via
-- live browser verification -- no review pass caught it since none
-- executed the SQL against a real database.
--
-- Root cause: auth.users.email is Postgres's built-in
-- character varying(255), but admin_contractor_row declares
-- login_email as text. RETURN QUERY SELECT requires an exact type
-- match per column, not just an implicitly-castable one, so selecting
-- u.email (varchar) into a text-typed column fails. cp.email (a real
-- `text` column on contractor_profiles) never had this problem.

create or replace function public.admin_list_contractors()
returns setof public.admin_contractor_row
language plpgsql security definer set search_path=public stable as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'only an admin can list contractors';
  end if;

  return query
  select cp.id, cp.user_id, cp.company_name, cp.email, u.email::text, cp.slug, cp.city_id, cp.state,
         cp.verification_status, cp.membership_tier, cp.featured, cp.created_at
  from public.contractor_profiles cp
  join auth.users u on u.id = cp.user_id
  order by cp.created_at desc;
end;
$$;
