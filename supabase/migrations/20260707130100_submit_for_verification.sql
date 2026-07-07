-- Refines the existing status-protection trigger (from
-- 20260706120100_security_fixes.sql) to allow exactly one new owner-initiated
-- transition — unverified/rejected -> pending, via this RPC only — while
-- continuing to block verified/rejected/featured/membership_tier from the
-- owner entirely, in both directions. A raw client UPDATE to
-- verification_status remains fully blocked for non-admins; only this RPC's
-- own internal UPDATE is exempted, via a transaction-local session marker.

create or replace function public.protect_contractor_status_columns()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  via_submit_rpc boolean := coalesce(current_setting('app.via_submit_for_verification', true), 'false')::boolean;
begin
  if auth.uid() is not null and not public.has_role(auth.uid(), 'admin') then
    if via_submit_rpc and tg_op = 'UPDATE'
       and old.verification_status in ('unverified', 'rejected')
       and new.verification_status = 'pending'
       and new.featured is not distinct from old.featured
       and new.membership_tier is not distinct from old.membership_tier
    then
      return new; -- the one sanctioned owner-initiated transition
    end if;
    if tg_op = 'INSERT' then
      if new.verification_status is distinct from 'unverified'::public.verification_status
         or new.membership_tier is distinct from 'free'::public.membership_tier
         or new.featured is distinct from false then
        raise exception 'verification_status, membership_tier, and featured can only be set by an admin or service role';
      end if;
    elsif tg_op = 'UPDATE' then
      if new.verification_status is distinct from old.verification_status
         or new.membership_tier is distinct from old.membership_tier
         or new.featured is distinct from old.featured then
        raise exception 'verification_status, membership_tier, and featured can only be changed by an admin or service role';
      end if;
    end if;
  end if;
  return new;
end; $$;

create or replace function public.submit_for_verification()
returns void language plpgsql security definer set search_path=public as $$
declare
  cid uuid;
  current_status public.verification_status;
  missing text[];
  required text[] := array['cslb_license','qualifying_person_id','contractor_bond'];
  has_workers_comp boolean;
begin
  select id, verification_status into cid, current_status
  from public.contractor_profiles where user_id = auth.uid();
  if cid is null then
    raise exception 'no contractor profile exists yet';
  end if;
  if current_status not in ('unverified', 'rejected') then
    raise exception 'verification is already % — cannot resubmit', current_status;
  end if;

  select array_agg(rt) into missing
  from unnest(required) rt
  where not exists (
    select 1 from public.verification_documents vd
    where vd.contractor_id = cid and vd.doc_type = rt and vd.superseded_at is null
  );

  select exists (
    select 1 from public.verification_documents vd
    where vd.contractor_id = cid
      and vd.doc_type in ('workers_comp', 'workers_comp_exemption')
      and vd.superseded_at is null
  ) into has_workers_comp;
  if not has_workers_comp then
    missing := array_append(coalesce(missing, array[]::text[]), 'workers_comp (or exemption)');
  end if;

  if missing is not null and array_length(missing, 1) > 0 then
    raise exception 'missing required documents: %', array_to_string(missing, ', ');
  end if;

  perform set_config('app.via_submit_for_verification', 'true', true);
  update public.contractor_profiles set verification_status = 'pending' where id = cid;
  perform set_config('app.via_submit_for_verification', 'false', true);
end; $$;

revoke execute on function public.submit_for_verification() from public, anon;
grant execute on function public.submit_for_verification() to authenticated;
