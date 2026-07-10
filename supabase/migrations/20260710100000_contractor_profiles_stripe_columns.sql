-- Stripe memberships, Week 2. See docs/specs/2026-07-10-stripe-memberships.md.
--
-- Two new columns to map a contractor to Stripe. Security review finding
-- (independently verified): these must be as locked-down as membership_tier
-- -- service-role-only for BOTH read and write, no legitimate client need
-- for either (create-portal-session resolves stripe_customer_id server-side
-- via the caller's own auth.uid(); the frontend never needs to see it).
--
-- This also closes a real, pre-existing gap: `authenticated` has held a
-- blanket table-level INSERT/UPDATE grant on contractor_profiles since the
-- very first migration (20260626070540) -- unlike SELECT, it was never
-- narrowed to column-scoped (20260706130100 only fixed SELECT). Table-level
-- grants automatically cover columns added later, so simply adding these two
-- columns would leave them owner-writable via a plain UPDATE on the caller's
-- own row (allowed by the "Contractor owner all" FOR ALL RLS policy) --
-- exactly the tier-hijack vector the security review flagged: a contractor
-- pointing their own row at a real paying customer's stripe_customer_id
-- would receive that customer's future subscription events too.
--
-- Fix properly: narrow authenticated's INSERT/UPDATE grant to a column list,
-- mirroring the SELECT fix's pattern. The list below is exactly what
-- src/routes/_authenticated/dashboard/index.tsx's profile-save payload
-- writes today (verified by reading that file) -- zero behavior change for
-- the existing profile-edit flow. verification_status/membership_tier/
-- featured stay excluded here too (defense-in-depth alongside the existing
-- protect_contractor_status_columns trigger, which remains unchanged).

ALTER TABLE public.contractor_profiles
  ADD COLUMN stripe_customer_id text UNIQUE,
  ADD COLUMN stripe_subscription_id text;

REVOKE INSERT, UPDATE ON public.contractor_profiles FROM authenticated;

GRANT INSERT, UPDATE (
  user_id, company_name, slug, tagline, about, website, phone, email,
  city_id, state, license_number, license_state, year_founded, team_size,
  instagram, facebook, linkedin, insurance_verified, bonded, logo_url
) ON public.contractor_profiles TO authenticated;
