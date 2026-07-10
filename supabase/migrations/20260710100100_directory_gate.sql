-- Stripe memberships, Week 2. See docs/specs/2026-07-10-stripe-memberships.md,
-- "Directory gate -- data layer, not just the RPC layer".
--
-- Security review finding, blocking (independently verified): an earlier
-- draft gated search_contractors (the RPC) but left contractor_profiles_public
-- (the view it reads from) directly SELECT-granted to anon, authenticated
-- with no tier check -- a client could bypass the RPC entirely with
-- `supabase.from('contractor_profiles_public').select('*')` and get the
-- whole directory ungated. Revoking the view's direct grant closes this
-- regardless of the profile-page decision below.

REVOKE SELECT ON public.contractor_profiles_public FROM anon, authenticated;

-- Individual profile pages (/contractor/$slug) stay reachable via direct
-- link, ungated -- Melvin's direction was specifically "browse/search the
-- directory," and "Free gets a listed profile" only means something if
-- that listing is viewable by someone who already has the link. This
-- function can't be used to scrape the directory even though anon can call
-- it: it only ever returns one row for an exact, already-known slug -- the
-- vulnerability closed above was the wildcard `.select('*')` with no
-- filter, not a single-row lookup by a slug the caller must already have.
CREATE OR REPLACE FUNCTION public.get_public_contractor_by_slug(target_slug text)
RETURNS public.contractor_profiles_public
LANGUAGE sql SECURITY DEFINER SET search_path=public STABLE AS $$
  SELECT * FROM public.contractor_profiles_public WHERE slug = target_slug;
$$;

REVOKE EXECUTE ON FUNCTION public.get_public_contractor_by_slug(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_contractor_by_slug(text) TO anon, authenticated;

-- search_contractors remains the sole aggregate/browse path, and the only
-- one that's tier-gated. Changed to `security definer` (it must still read
-- contractor_profiles_public despite the revoke above) and `plpgsql` (the
-- gate needs a conditional raise, `language sql` can't express that).
-- Signature is unchanged from the original (20260707100300), so
-- `create or replace` is valid -- no drop-and-recreate needed.
CREATE OR REPLACE FUNCTION public.search_contractors(
  p_trade_ids uuid[] DEFAULT NULL,
  p_city_id uuid DEFAULT NULL,
  p_query text DEFAULT NULL,
  p_sort text DEFAULT 'relevant',
  p_page int DEFAULT 1,
  p_page_size int DEFAULT 20
)
RETURNS TABLE (
  id uuid, user_id uuid, slug text, company_name text, tagline text, about text,
  logo_url text, cover_url text, website text, city_id uuid, state text,
  service_areas text[], year_founded int, team_size text,
  membership_tier public.membership_tier, verification_status public.verification_status,
  insurance_verified boolean, bonded boolean, featured boolean,
  linkedin text, facebook text, instagram text,
  created_at timestamptz, updated_at timestamptz, total_count bigint
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public STABLE AS $$
DECLARE
  directory_paid_only CONSTANT boolean := true; -- 2026-07-10 decision; flip to false to open the directory to all signed-in users, no other change needed
  caller_tier public.membership_tier;
BEGIN
  IF directory_paid_only THEN
    IF auth.uid() IS NULL THEN
      RAISE EXCEPTION 'a paid membership is required to browse the directory';
    END IF;
    SELECT cp.membership_tier INTO caller_tier
    FROM public.contractor_profiles cp WHERE cp.user_id = auth.uid();
    IF caller_tier IS NULL OR caller_tier = 'free' THEN
      RAISE EXCEPTION 'a paid membership is required to browse the directory';
    END IF;
  END IF;

  RETURN QUERY
  SELECT
    cp.id, cp.user_id, cp.slug, cp.company_name, cp.tagline, cp.about,
    cp.logo_url, cp.cover_url, cp.website, cp.city_id, cp.state, cp.service_areas,
    cp.year_founded, cp.team_size, cp.membership_tier, cp.verification_status,
    cp.insurance_verified, cp.bonded, cp.featured,
    cp.linkedin, cp.facebook, cp.instagram,
    cp.created_at, cp.updated_at,
    count(*) OVER() AS total_count
  FROM public.contractor_profiles_public cp
  WHERE (p_city_id IS NULL OR cp.city_id = p_city_id)
    AND (p_query IS NULL OR p_query = '' OR cp.company_name ILIKE '%' || p_query || '%')
    AND (
      p_trade_ids IS NULL OR array_length(p_trade_ids, 1) IS NULL OR EXISTS (
        SELECT 1 FROM public.contractor_trades ct
        WHERE ct.contractor_id = cp.id AND ct.trade_id = ANY(p_trade_ids)
      )
    )
  ORDER BY
    (cp.verification_status = 'verified') DESC,
    cp.featured DESC,
    CASE WHEN p_sort = 'newest' THEN cp.created_at END DESC,
    CASE WHEN p_sort = 'alphabetical' THEN cp.company_name END ASC,
    cp.id
  OFFSET greatest(p_page - 1, 0) * p_page_size
  LIMIT p_page_size;
END; $$;

REVOKE EXECUTE ON FUNCTION public.search_contractors(uuid[], uuid, text, text, int, int) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.search_contractors(uuid[], uuid, text, text, int, int) TO authenticated;
