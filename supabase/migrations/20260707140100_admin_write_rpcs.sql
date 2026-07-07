create or replace function public.admin_approve_verification(target_contractor_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare
  missing text[] := array[]::text[];
  required text[] := array['cslb_license','qualifying_person_id','contractor_bond'];
  rt text;
  has_workers_comp boolean;
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'only an admin can approve a verification';
  end if;

  -- Re-assert every required doc type still has an active row backed by a
  -- real uploaded file -- defense in depth on top of submit_for_verification()'s
  -- own required-set check and the no-edit-while-pending RLS from Task 1,
  -- not a substitute for either. This is what actually closes the "empty
  -- file_path" gap: checking storage.objects (the real Postgres table
  -- Supabase Storage writes to), not just verification_documents row presence.
  foreach rt in array required loop
    if not exists (
      select 1 from public.verification_documents vd
      join storage.objects so on so.bucket_id = 'verification-docs' and so.name = vd.file_path
      where vd.contractor_id = target_contractor_id and vd.doc_type = rt and vd.superseded_at is null
    ) then
      missing := array_append(missing, rt);
    end if;
  end loop;

  select exists (
    select 1 from public.verification_documents vd
    join storage.objects so on so.bucket_id = 'verification-docs' and so.name = vd.file_path
    where vd.contractor_id = target_contractor_id
      and vd.doc_type in ('workers_comp', 'workers_comp_exemption')
      and vd.superseded_at is null
  ) into has_workers_comp;
  if not has_workers_comp then
    missing := array_append(missing, 'workers_comp (or exemption)');
  end if;

  if cardinality(missing) > 0 then
    raise exception 'cannot approve — missing or unverifiable documents: %', array_to_string(missing, ', ');
  end if;

  update public.contractor_profiles
  set verification_status = 'verified', rejection_reason = null
  where id = target_contractor_id and verification_status = 'pending';

  if not found then
    raise exception 'contractor is not currently pending review';
  end if;
end; $$;

create or replace function public.admin_reject_verification(target_contractor_id uuid, reason text)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'only an admin can reject a verification';
  end if;
  if reason is null or length(trim(reason)) = 0 then
    raise exception 'a rejection reason is required';
  end if;

  update public.contractor_profiles
  set verification_status = 'rejected', rejection_reason = reason
  where id = target_contractor_id and verification_status = 'pending';

  if not found then
    raise exception 'contractor is not currently pending review';
  end if;
end; $$;

revoke execute on function public.admin_approve_verification(uuid) from public, anon;
grant execute on function public.admin_approve_verification(uuid) to authenticated;
revoke execute on function public.admin_reject_verification(uuid, text) from public, anon;
grant execute on function public.admin_reject_verification(uuid, text) to authenticated;
