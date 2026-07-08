-- Postgres cannot CREATE OR REPLACE a function whose RETURNS TABLE shape
-- changed -- this is a known cost of this RPC pattern already hit once
-- in the admin-verification-panel work, not a surprise here.
drop function if exists public.admin_get_verification_detail(uuid);

create function public.admin_get_verification_detail(target_contractor_id uuid)
returns table (
  id uuid, company_name text, license_number text, license_state text,
  verification_status public.verification_status, rejection_reason text,
  ai_results jsonb
)
language plpgsql security definer set search_path=public stable as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'only an admin can view verification review details';
  end if;
  return query
  select
    cp.id, cp.company_name, cp.license_number, cp.license_state,
    cp.verification_status, cp.rejection_reason,
    (
      select jsonb_object_agg(vd.doc_type, jsonb_build_object(
        'status', ar.status, 'extracted', ar.extracted, 'flags', ar.flags,
        'error_message', ar.error_message, 'checked_at', ar.checked_at
      ))
      from public.verification_documents vd
      left join lateral (
        select * from public.verification_document_ai_results
        where document_id = vd.id order by created_at desc limit 1
      ) ar on true
      where vd.contractor_id = cp.id and vd.superseded_at is null
    ) as ai_results
  from public.contractor_profiles cp
  where cp.id = target_contractor_id;
end; $$;

revoke execute on function public.admin_get_verification_detail(uuid) from public, anon;
grant execute on function public.admin_get_verification_detail(uuid) to authenticated;
