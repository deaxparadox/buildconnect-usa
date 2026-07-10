-- Stripe memberships, Week 2. See docs/specs/2026-07-10-stripe-memberships.md,
-- "Messaging gate". Adds a paid-tier check for the caller, but only when
-- actually INITIATING a new conversation -- see the plan's Task 3 note for
-- why this checks existing-row-first rather than the spec's literal
-- "before the existing guards" ordering (that ordering would incorrectly
-- block a Free contractor from reopening a conversation someone else
-- already started with them).

CREATE OR REPLACE FUNCTION public.get_or_create_conversation(other_user_id uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  me uuid := auth.uid();
  a uuid;
  b uuid;
  conv_id uuid;
  caller_tier public.membership_tier;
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
  -- gated to paid tiers only. A Pro/Elite contractor can still message a
  -- Free contractor (the gate is on the CALLER, not the target).
  SELECT membership_tier INTO caller_tier
  FROM public.contractor_profiles WHERE user_id = me;
  IF caller_tier IS NULL OR caller_tier = 'free' THEN
    RAISE EXCEPTION 'a paid membership is required to start a new conversation';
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

REVOKE EXECUTE ON FUNCTION public.get_or_create_conversation(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_or_create_conversation(uuid) TO authenticated;
