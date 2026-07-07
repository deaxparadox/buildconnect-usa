-- Fixes a live bug introduced by 20260707130100_submit_for_verification.sql.
--
-- Postgres's current_setting(name, missing_ok) returns NULL only the first
-- time a custom ("placeholder") GUC is ever referenced on a given backend
-- connection. Once it has been set at least once on that connection — even
-- transaction-locally via set_config(name, value, true), as
-- submit_for_verification() does — ending the transaction resets it to an
-- empty string, not NULL. From then on, current_setting(...) returns '' on
-- that connection forever, so coalesce(current_setting(...), 'false') no
-- longer substitutes the default (coalesce only fires on NULL), and casting
-- ''::boolean raises "invalid input syntax for type boolean". Because this
-- DECLARE line runs unconditionally on every INSERT/UPDATE to
-- contractor_profiles, and PostgREST pools and reuses a finite set of
-- backend connections across all requests regardless of role, one
-- successful submit_for_verification() call permanently broke every
-- subsequent write to contractor_profiles — by any role, on any column —
-- that happened to land on that same pooled connection. Confirmed
-- reproducible 12/12 in testing.
--
-- Fix: treat both "never set" (NULL) and "reset to empty string" as "not
-- set" by nullif-ing the empty string back to NULL before the coalesce.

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
