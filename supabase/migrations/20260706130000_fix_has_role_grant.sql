-- Bug surfaced during hostile-client testing of the security-fixes migration
-- (not one of the originally documented 3 holes, but a real correctness bug).
--
-- 20260626070559 revoked EXECUTE on has_role() from authenticated, on the
-- assumption that being SECURITY DEFINER (and only ever called from other
-- SECURITY DEFINER contexts / RLS policies) meant callers never needed it
-- directly. In practice, RLS policies ("Contractor admin all", "Owner
-- manages contractor trades", the verification-docs storage policies, and
-- the new protect_contractor_status_columns trigger) evaluate has_role()
-- under the querying role's own privileges — SECURITY DEFINER only elevates
-- the function's own body (letting it read user_roles despite that table's
-- RLS), it does not grant the caller permission to invoke it in the first
-- place. Without EXECUTE, any policy evaluation that reaches has_role() for
-- a non-admin authenticated user throws "permission denied for function
-- has_role" instead of evaluating to false — turning every write that
-- touches contractor_profiles (once a row exists to check against) into a
-- hard error for non-admins.

GRANT EXECUTE ON FUNCTION public.has_role(UUID, public.app_role) TO authenticated;
