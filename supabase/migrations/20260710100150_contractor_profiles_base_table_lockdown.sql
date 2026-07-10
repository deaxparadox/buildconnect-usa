-- Stripe memberships, Week 2. Follow-up to 20260710100100 (directory gate).
--
-- Task 2's hostile-client verification caught a second, un-remediated bypass:
-- contractor_profiles (the BASE table) still carried its own direct
-- column-scoped SELECT grants to both anon (20260629032241) and
-- authenticated (20260706130100), covering effectively the whole
-- directory-listing column set, plus a permissive "Contractor authenticated
-- read"/"Contractor anon read non-sensitive" USING (true) policy pair
-- allowing ANY row to be read. These existed for the OLD model where
-- anon/authenticated queried contractor_profiles_public (a
-- security_invoker view) directly -- that model is obsolete now that every
-- directory read goes through get_public_contractor_by_slug/
-- search_contractors, both SECURITY DEFINER, which run as the function
-- owner and do NOT need the caller's own grant on the base table. Live
-- hostile-client testing confirmed a signed-out anon client, and a
-- signed-in Free-tier authenticated client, could still run
-- `.from("contractor_profiles").select("slug,company_name,membership_tier")`
-- directly and read the entire directory -- completely bypassing the view
-- revoke and search_contractors' tier gate from 20260710100100.
--
-- Complication found while designing the fix: `authenticated` isn't merely
-- holding a vestigial grant here. The already-shipped messaging inbox
-- (src/routes/_authenticated/dashboard/messages/index.tsx) directly reads
-- contractor_profiles for `user_id, company_name, logo_url, slug` of each
-- conversation's OTHER participant -- a real, live dependency on this same
-- grant + the "any row" policy. Narrowing the grant to just (id, user_id)
-- (needed for contractor_trades' RLS subquery and dashboard/index.tsx's
-- own-row `.select("id")` after insert/update) would have broken that inbox
-- query.
--
-- Fix separates WHICH COLUMNS from WHICH ROWS, rather than reopening the
-- scrape via either axis:
--   - Grant: narrow authenticated's SELECT to exactly the columns any
--     direct (non-RPC) reader in this codebase actually needs --
--     id, user_id (contractor_trades policy, dashboard RETURNING) plus
--     company_name, slug, logo_url (the messaging inbox's display fields).
--     Nothing from the sensitive/tier/verification/directory-detail column
--     set. anon gets no grant at all -- it has no legitimate direct-read
--     use case left.
--   - Row policy: replace the blanket "any row" read policies with one
--     scoped to "a row belonging to someone the caller shares an existing
--     conversation with" -- exactly what the messaging inbox's use case is,
--     and nothing a directory-browsing stranger can trigger. The caller's
--     OWN row stays readable via the pre-existing "Contractor owner all"
--     policy (FOR ALL, unchanged) -- not duplicated here.
--
-- REVOKE SELECT ON tablename FROM role (no column list) revokes BOTH the
-- table-level privilege AND any previously-granted column-level privileges
-- for that role in one statement (documented Postgres behavior) -- no
-- separate column-list revoke needed.

DROP POLICY IF EXISTS "Contractor authenticated read" ON public.contractor_profiles;
DROP POLICY IF EXISTS "Contractor anon read non-sensitive" ON public.contractor_profiles;

REVOKE SELECT ON public.contractor_profiles FROM anon, authenticated;

GRANT SELECT (id, user_id, company_name, slug, logo_url)
ON public.contractor_profiles TO authenticated;
-- anon: no SELECT grant on contractor_profiles at all.

CREATE POLICY "Contractor authenticated read conversation partners"
ON public.contractor_profiles
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE (c.user_a_id = auth.uid() AND c.user_b_id = contractor_profiles.user_id)
       OR (c.user_b_id = auth.uid() AND c.user_a_id = contractor_profiles.user_id)
  )
);

-- Smaller gap from the same review: search_contractors' own REVOKE only
-- named `anon, authenticated`, never the implicit EXECUTE grant Postgres
-- attaches to PUBLIC at CREATE FUNCTION time -- REVOKE ... FROM <named
-- roles> does not touch a PUBLIC-held grant, so anon could still fully
-- invoke the function (only its own internal auth.uid() check produced the
-- rejection, with no grant-level backstop underneath it).
REVOKE EXECUTE ON FUNCTION public.search_contractors(uuid[], uuid, text, text, int, int) FROM PUBLIC;
