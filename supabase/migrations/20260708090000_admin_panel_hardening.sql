-- Two Minor hardening items from the admin-verification-panel final
-- whole-branch review. Neither is exploitable today; both close latent
-- traps before sub-project 2 (AI first-pass check) builds on this surface.

-- 1. The sanctioned-transition branch pinned `featured`/`membership_tier`
-- unchanged but not `rejection_reason` -- safe today only because the only
-- thing that can set the `via_submit_rpc` GUC is submit_for_verification(),
-- which never touches rejection_reason. Add it for symmetry so this stays
-- true even if that RPC's scope ever changes.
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
       and new.rejection_reason is not distinct from old.rejection_reason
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

-- 2. Document that admin_approve_verification's storage.objects join proves
-- a file exists at that path -- it does NOT prove the file belongs to this
-- contractor (verification_documents.file_path is free text; nothing scopes
-- it to the contractor's own storage folder). This is fine today because a
-- human admin visually reviews every document and cross-checks the license
-- number before approving, so a mispointed file reads as ordinary fraud, not
-- a bypass. A future automated check (sub-project 2, AI first-pass) must NOT
-- treat "file_path resolves to a real object" as proof of ownership.
comment on function public.admin_approve_verification(uuid) is
  'Requires every required doc_type to have an active verification_documents row backed by a real storage.objects entry. This proves the file EXISTS, not that it belongs to this contractor (file_path is free text) -- ownership verification is intentionally delegated to human review at this stage.';
