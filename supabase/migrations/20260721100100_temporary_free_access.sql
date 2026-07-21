-- Temporary free access. Melvin (Slack, 2026-07-21): "the payment option
-- for now we are going to do free access until we get a good amount of
-- client and is tested." See docs/specs/2026-07-21-temporary-free-access.md.
--
-- Both gates below use a CONSTANT boolean flag (matching the existing
-- directory_paid_only precedent from 20260710100100_directory_gate.sql) so
-- re-gating later is a one-line flip back to `true`, no other code change.
-- Signatures are unchanged from the originals, so no grant/revoke changes
-- are needed here.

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
  directory_paid_only CONSTANT boolean := false; -- 2026-07-21: Melvin -- free access until enough clients/testing. Flip to true to re-gate.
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

  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'must be signed in to browse the directory';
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

CREATE OR REPLACE FUNCTION public.get_or_create_conversation(other_user_id uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  me uuid := auth.uid();
  a uuid;
  b uuid;
  conv_id uuid;
  caller_tier public.membership_tier;
  messaging_paid_only CONSTANT boolean := false; -- 2026-07-21: Melvin -- free access until enough clients/testing. Flip to true to re-gate.
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'must be signed in to start a conversation';
  END IF;

  IF other_user_id = me THEN
    RAISE EXCEPTION 'cannot start a conversation with yourself';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = other_user_id) THEN
    RAISE EXCEPTION 'contractor not found';
  END IF;

  IF me < other_user_id THEN
    a := me; b := other_user_id;
  ELSE
    a := other_user_id; b := me;
  END IF;

  SELECT id INTO conv_id FROM public.conversations WHERE user_a_id = a AND user_b_id = b;
  IF conv_id IS NOT NULL THEN
    RETURN conv_id; -- already exists: this call is a reply/resume, not an
                     -- initiation -- no tier check, satisfies "Free can reply."
  END IF;

  -- No existing conversation: this call would CREATE one, i.e. initiate --
  -- when re-gated (messaging_paid_only := true), this is caller-side: a
  -- Pro/Elite contractor can still message a Free contractor (the gate is
  -- on the CALLER, not the target).
  IF messaging_paid_only THEN
    SELECT membership_tier INTO caller_tier
    FROM public.contractor_profiles WHERE user_id = me;
    IF caller_tier IS NULL OR caller_tier = 'free' THEN
      RAISE EXCEPTION 'a paid membership is required to start a new conversation';
    END IF;
  END IF;

  -- Genuinely race-safe: two simultaneous calls for the same pair both
  -- attempt this insert, the second hits ON CONFLICT DO NOTHING instead of
  -- throwing a unique-constraint error, and the re-select below finds the
  -- row regardless of which call actually created it.
  INSERT INTO public.conversations (user_a_id, user_b_id)
  VALUES (a, b)
  ON CONFLICT (user_a_id, user_b_id) DO NOTHING;

  SELECT id INTO conv_id FROM public.conversations
  WHERE user_a_id = a AND user_b_id = b;

  RETURN conv_id;
END; $$;
