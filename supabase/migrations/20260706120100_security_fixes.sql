-- Fixes the 3 critical/high security holes documented in BUILDCONNECT-ANALYSIS.md §7.
-- Each is exploitable directly from the browser console, bypassing the UI.

-- ============================================================
-- FIX 1 — CRITICAL: anyone can self-register as `admin`
-- handle_new_user() cast client-supplied signup metadata straight into the
-- app_role enum, and 'admin' is a valid member. Whitelist the roles a
-- self-signup can actually choose; anything else (including 'admin') maps
-- to 'contractor'. Admin is granted only via a manual/service-role insert.
-- ============================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  requested_role text := NEW.raw_user_meta_data->>'role';
  safe_role public.app_role;
BEGIN
  INSERT INTO public.profiles (id, full_name, avatar_url)
  VALUES (NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email,'@',1)),
    NEW.raw_user_meta_data->>'avatar_url');

  safe_role := CASE
    WHEN requested_role IN (
      'contractor','general_contractor','architect_engineer',
      'supplier','developer','designer','homeowner'
    ) THEN requested_role::public.app_role
    ELSE 'contractor'::public.app_role
  END;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, safe_role)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END; $$;

-- ============================================================
-- FIX 2 — CRITICAL: contractors can self-grant verified/tier/featured
-- The owner policy is FOR ALL with no column restriction, so an owner can
-- UPDATE (or INSERT-with-explicit-values) verification_status,
-- membership_tier, or featured directly. RLS can't express "this column
-- may not change" — only "this row may be written" — so this is enforced
-- with a BEFORE trigger instead. Admins (has_role) and service_role
-- (auth.uid() IS NULL — the Stripe webhook / admin backend path) bypass it.
-- ============================================================

CREATE OR REPLACE FUNCTION public.protect_contractor_status_columns()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin') THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.verification_status IS DISTINCT FROM 'unverified'::public.verification_status
         OR NEW.membership_tier IS DISTINCT FROM 'free'::public.membership_tier
         OR NEW.featured IS DISTINCT FROM FALSE THEN
        RAISE EXCEPTION 'verification_status, membership_tier, and featured can only be set by an admin or service role';
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.verification_status IS DISTINCT FROM OLD.verification_status
         OR NEW.membership_tier IS DISTINCT FROM OLD.membership_tier
         OR NEW.featured IS DISTINCT FROM OLD.featured THEN
        RAISE EXCEPTION 'verification_status, membership_tier, and featured can only be changed by an admin or service role';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END; $$;

REVOKE EXECUTE ON FUNCTION public.protect_contractor_status_columns() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_protect_contractor_status ON public.contractor_profiles;
CREATE TRIGGER trg_protect_contractor_status
BEFORE INSERT OR UPDATE ON public.contractor_profiles
FOR EACH ROW EXECUTE FUNCTION public.protect_contractor_status_columns();

-- ============================================================
-- FIX 3 — HIGH: contact/PII readable in bulk by any signed-up user
-- "Contractor authenticated read" (USING true) combined with the blanket
-- table-wide SELECT grant to `authenticated` lets any account read every
-- contractor's raw phone/email/license_number/license_state — confirmed
-- exploitable today via contractor.$slug.tsx's contact query, which fetches
-- those columns for ANY slug once merely signed in.
--
-- Row-visibility (USING true) must stay for `authenticated` — the
-- security_invoker=true public view depends on it so signed-in users can
-- still browse OTHER contractors' safe fields. What must go is COLUMN
-- access to the sensitive fields, which Postgres grants can't scope by row.
-- So: revoke those 4 columns from `authenticated` entirely, and give the
-- owner a SECURITY DEFINER function to read their own row's full contact
-- info despite the revoke. Nobody else gets raw contact until a controlled
-- path (messaging, V1 Week 2) exists.
-- ============================================================

REVOKE SELECT (phone, email, license_number, license_state)
ON public.contractor_profiles FROM authenticated;

CREATE OR REPLACE FUNCTION public.get_own_contractor_profile()
RETURNS public.contractor_profiles
LANGUAGE sql SECURITY DEFINER SET search_path=public STABLE AS $$
  SELECT * FROM public.contractor_profiles WHERE user_id = auth.uid();
$$;

REVOKE EXECUTE ON FUNCTION public.get_own_contractor_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_own_contractor_profile() TO authenticated;
