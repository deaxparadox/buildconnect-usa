-- Sub-project 3 of verification (upload -> AI check -> admin panel).
-- See docs/specs/2026-07-07-admin-verification-panel.md.

alter table public.contractor_profiles add column rejection_reason text;

-- Extend the existing status-protection trigger (from 20260706120100,
-- refined once already in 20260707130100/20260707130200) to also block
-- non-admin changes to rejection_reason -- it should only ever be set by
-- the admin_reject_verification()/admin_approve_verification() RPCs added
-- in Task 2, both SECURITY DEFINER and thus exempt from this trigger's
-- non-admin branch the same way the RPC-driven pending transition already is.
create or replace function public.protect_contractor_status_columns()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  via_submit_rpc boolean := coalesce(nullif(current_setting('app.via_submit_for_verification', true), ''), 'false')::boolean;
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
         or new.featured is distinct from false
         or new.rejection_reason is distinct from null then
        raise exception 'verification_status, membership_tier, featured, and rejection_reason can only be set by an admin or service role';
      end if;
    elsif tg_op = 'UPDATE' then
      if new.verification_status is distinct from old.verification_status
         or new.membership_tier is distinct from old.membership_tier
         or new.featured is distinct from old.featured
         or new.rejection_reason is distinct from old.rejection_reason then
        raise exception 'verification_status, membership_tier, featured, and rejection_reason can only be changed by an admin or service role';
      end if;
    end if;
  end if;
  return new;
end; $$;

-- Split the single "owner manages own" policy: SELECT always allowed for
-- the owner; INSERT/UPDATE/DELETE only when not pending (Postgres requires
-- separate policies per command here since USING/WITH CHECK differ by
-- command -- FOR INSERT only supports WITH CHECK, FOR DELETE only supports
-- USING).
drop policy "Owner manages own verification documents" on public.verification_documents;

create policy "Owner reads own verification documents"
on public.verification_documents for select
using (exists (select 1 from public.contractor_profiles cp where cp.id = contractor_id and cp.user_id = auth.uid()));

create policy "Owner writes own verification documents when not pending"
on public.verification_documents for insert
with check (exists (select 1 from public.contractor_profiles cp where cp.id = contractor_id and cp.user_id = auth.uid() and cp.verification_status <> 'pending'));

create policy "Owner updates own verification documents when not pending"
on public.verification_documents for update
using (exists (select 1 from public.contractor_profiles cp where cp.id = contractor_id and cp.user_id = auth.uid() and cp.verification_status <> 'pending'))
with check (exists (select 1 from public.contractor_profiles cp where cp.id = contractor_id and cp.user_id = auth.uid() and cp.verification_status <> 'pending'));

create policy "Owner deletes own verification documents when not pending"
on public.verification_documents for delete
using (exists (select 1 from public.contractor_profiles cp where cp.id = contractor_id and cp.user_id = auth.uid() and cp.verification_status <> 'pending'));
