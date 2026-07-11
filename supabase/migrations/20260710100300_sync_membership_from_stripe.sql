-- Stripe memberships, Week 2. See docs/specs/2026-07-10-stripe-memberships.md,
-- "sync_membership_from_stripe RPC".
--
-- Security review finding, hard requirement (independently verified): unlike
-- every other RPC in this codebase (granted to authenticated, self-checking
-- has_role/ownership/caller-identity), this RPC has no legitimate self-check
-- -- its only real caller is the Stripe webhook. Granting it to authenticated
-- "for consistency with the other RPCs" would let any signed-in contractor
-- call sync_membership_from_stripe(their_own_id, 'elite') and self-grant a
-- paid tier for free -- reopening the exact self-grant vulnerability class
-- 20260706120100's FIX 2 closed. service_role-only, no exceptions.

CREATE OR REPLACE FUNCTION public.sync_membership_from_stripe(
  target_user_id uuid,
  new_tier public.membership_tier
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  UPDATE public.contractor_profiles
  SET membership_tier = new_tier
  WHERE user_id = target_user_id;
END; $$;

-- auth.uid() is null in a service-role request context (no user session), so
-- protect_contractor_status_columns' existing `auth.uid() IS NOT NULL`
-- bypass condition already permits this write with zero changes to that
-- trigger -- this UPDATE runs as the function owner (SECURITY DEFINER), so
-- it isn't affected by the authenticated column-grant narrowing in Task 1
-- either (same reasoning as get_own_contractor_profile bypassing the
-- phone/email SELECT revoke).

REVOKE EXECUTE ON FUNCTION public.sync_membership_from_stripe(uuid, public.membership_tier) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_membership_from_stripe(uuid, public.membership_tier) TO service_role;
