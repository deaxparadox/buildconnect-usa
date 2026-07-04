
-- 1) contractor_profiles: remove public read, add authenticated read
DROP POLICY IF EXISTS "Contractor public read" ON public.contractor_profiles;

CREATE POLICY "Contractor authenticated read"
ON public.contractor_profiles
FOR SELECT
TO authenticated
USING (true);

-- Revoke anon access on the base table
REVOKE SELECT ON public.contractor_profiles FROM anon;

-- 2) Public-safe view (omits phone, email, license_number, license_state)
CREATE OR REPLACE VIEW public.contractor_profiles_public
WITH (security_invoker = false) AS
SELECT
  id, user_id, slug, company_name, tagline, about,
  logo_url, cover_url, website, city, state, service_areas,
  year_founded, team_size, membership_tier, verification_status,
  insurance_verified, bonded, featured,
  linkedin, facebook, instagram,
  created_at, updated_at
FROM public.contractor_profiles;

GRANT SELECT ON public.contractor_profiles_public TO anon, authenticated;

-- 3) Storage RLS for verification-docs (user folder = auth.uid()::text)
CREATE POLICY "verification-docs owner select"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'verification-docs'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

CREATE POLICY "verification-docs owner insert"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'verification-docs'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

CREATE POLICY "verification-docs owner update"
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'verification-docs'
  AND (storage.foldername(name))[1] = auth.uid()::text
)
WITH CHECK (
  bucket_id = 'verification-docs'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

CREATE POLICY "verification-docs owner delete"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'verification-docs'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

CREATE POLICY "verification-docs admin all"
ON storage.objects FOR ALL TO authenticated
USING (bucket_id = 'verification-docs' AND public.has_role(auth.uid(), 'admin'))
WITH CHECK (bucket_id = 'verification-docs' AND public.has_role(auth.uid(), 'admin'));
