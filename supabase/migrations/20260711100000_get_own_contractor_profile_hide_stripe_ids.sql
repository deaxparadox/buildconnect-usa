-- Whole-branch review finding, Stripe memberships sub-project: get_own_contractor_profile()
-- is a pre-existing SECURITY DEFINER function (built so an owner can read their own
-- phone/email despite those columns being revoked from authenticated's direct grant --
-- see 20260706120100_security_fixes.sql FIX 3). Its `SELECT *` now also returns
-- stripe_customer_id/stripe_subscription_id (added in this sub-project's Task 1),
-- bypassing the spec's explicit "service-role-only, no legitimate client-side read
-- need, for any reason" requirement for those two columns -- this RPC is called by
-- useOwnMembershipTier, which mounts on nearly every authenticated page, so both ids
-- were shipping to the browser on almost every page load for a signed-in user.
--
-- Fix: rewrite as plpgsql with a record variable populated via `SELECT * INTO`
-- (safe -- Postgres matches by column NAME for this form, no risk of positional
-- misalignment the way a hand-written explicit column list would carry, given how
-- many times this table's columns have been added/dropped/reordered across this
-- project's migration history), then explicitly null the two sensitive fields by
-- name before returning. Exploitability of the original leak was low (these are
-- identifiers, not secrets, and the write-path lockdown from Task 1 is unaffected)
-- but the spec's requirement is unconditional, so this closes it properly.

CREATE OR REPLACE FUNCTION public.get_own_contractor_profile()
RETURNS public.contractor_profiles
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public STABLE AS $$
DECLARE
  result public.contractor_profiles;
BEGIN
  SELECT * INTO result FROM public.contractor_profiles WHERE user_id = auth.uid();
  result.stripe_customer_id := NULL;
  result.stripe_subscription_id := NULL;
  RETURN result;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_own_contractor_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_own_contractor_profile() TO authenticated;
