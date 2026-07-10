# Stripe Memberships Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Free/Pro/Elite membership tiers via Stripe Checkout, gating the contractor directory (browse/search) and the ability to initiate a new conversation, with the tier itself synced only by a Stripe webhook — never by the client.

**Architecture:** Two new nullable, service-role-only columns on `contractor_profiles` (`stripe_customer_id`, `stripe_subscription_id`); a data-layer directory gate (revoke direct view access, add a single-row public RPC, tier-check the aggregate search RPC); a tier check inside the existing conversation-creation RPC that only fires when actually creating a new row; three Edge Functions (`create-checkout-session`, `create-portal-session`, `stripe-webhook`); a `service_role`-only sync RPC; and four frontend surfaces (pricing page, dashboard membership section, gated directory, gated message button).

**Tech Stack:** Supabase Postgres + RLS + Edge Functions (Deno), `@supabase/supabase-js@^2.108.2`, `npm:stripe@^22` (Deno import), TanStack Start/Router `^1.167`/`^1.168.25`, `@tanstack/react-query@^5.83`, bun.

## Global Constraints

- **`docs/specs/2026-07-10-stripe-memberships.md` is the source of truth.** Every task below implements a section of it; deviations from its literal text are called out explicitly in that task with the reasoning (there are two: the messaging-gate check order, and dropping the `SITE_URL` secret in favor of reading the request's `Origin` header — both explained in their tasks).
- **`stripe_customer_id`/`stripe_subscription_id` are service-role-only, full stop** — not in `authenticated`'s `SELECT` or `INSERT`/`UPDATE` grant on `contractor_profiles`, for any reason. There is no legitimate client-side read or write need; Edge Functions resolve/persist them server-side via the service-role key.
- **`authenticated`'s `INSERT`/`UPDATE` grant on `contractor_profiles` is being narrowed from table-level to column-scoped** (Task 1) — it has never been narrowed before now (only `SELECT` was, in `20260706130100`), so it currently still grants blanket `INSERT`/`UPDATE` on every column including ones added after the fact. The narrowed list matches **exactly** what `src/routes/_authenticated/dashboard/index.tsx`'s profile-save payload writes today (verified by reading that file) — zero behavior change for the existing profile-edit flow.
- **RLS gates rows, not columns; grants gate columns, not rows.** Every column-scoped grant in this plan exists because RLS's `FOR ALL`/`FOR UPDATE` policies cannot restrict which columns a permitted write touches — this is the exact bug class that already hit `contractor_profiles` once (`20260706120100`/`20260706130100`).
- **A tier-gated RPC is not a real gate if the table/view it reads from still carries its own direct grant to the same role.** `search_contractors` already had this exact bug (`contractor_profiles_public` was directly `SELECT`-granted to `anon, authenticated` with no tier check) — Task 2 closes it by revoking the view's direct grant entirely and routing every directory read through a `SECURITY DEFINER` RPC.
- **`sync_membership_from_stripe` is `service_role`-only, no self-check, unlike every other RPC in this codebase.** Every other RPC here is granted to `authenticated` and self-checks caller identity/ownership/role. This one has no legitimate self-check — its only real caller is the webhook — so granting it to `authenticated` at all would let any contractor self-grant Elite for free, reopening the original self-grant vulnerability class this project's very first security fix closed.
- **Every subscription-related webhook event re-fetches the subscription's current state live via `stripe.subscriptions.retrieve(...)`**, never trusting the event payload's embedded status. This is Stripe's own documented mitigation for out-of-order/duplicate delivery — a stale `canceled` arriving after a fresh `active` must not win.
- **`lookup_key`, never a hardcoded Stripe Price ID.** `pro_monthly` / `elite_monthly`. This is what makes swapping from this project's own Stripe test-mode account to Melvin's live account later a dashboard/env change, not a code change.
- **This Supabase project auto-exposes new `public`-schema objects' default grants** regardless of a migration's own `GRANT` statements (confirmed in prior sub-projects) — every `REVOKE`/`GRANT` pair in this plan is written to be self-contained and explicit, never relying on an omission to deny access.
- **This codebase has no automated test runner.** DB/RPC correctness is verified with direct hostile-client script calls using the anon/publishable key only (`SUPABASE_URL`/`SUPABASE_PUBLISHABLE_KEY` from `.env`, not the `VITE_`-prefixed ones, for a plain Node/bun script); frontend correctness via `bun run dev` and a real browser.
- **Every migration goes in `supabase/migrations/` with a `YYYYMMDDHHMMSS_description.sql` filename; once applied via `supabase db push`, never edited — fix with a new migration.** The user runs `supabase db push`, `supabase secrets set`, and `supabase functions deploy` themselves, never the agent — pause with status `NEEDS_CONTEXT` after writing a migration/function and ask the user to run the relevant command. Never type a real secret value into the session.
- **`(supabase as any)` is the established cast pattern** for any table/RPC not yet in generated `src/integrations/supabase/types.ts` — used throughout this codebase, not a workaround to "fix."
- **Precondition, human-run, before Task 5's checkout flow can be verified end-to-end:** two Stripe test-mode Products (Pro, Elite), each with one recurring Price carrying the `lookup_key`s `pro_monthly` and `elite_monthly` exactly. Task 5 will pause and ask for this before its browser-verification step.

---

### Task 1: `contractor_profiles` Stripe columns + narrowed write grant

**Files:**
- Create: `supabase/migrations/20260710100000_contractor_profiles_stripe_columns.sql`

**Interfaces:**
- Produces: `contractor_profiles.stripe_customer_id text unique`, `contractor_profiles.stripe_subscription_id text`. Neither is `SELECT`- or `INSERT`/`UPDATE`-granted to `authenticated` or `anon` — only `service_role` (via `GRANT ALL ... TO service_role` already in place since the original migration) can read or write them. `authenticated`'s `INSERT`/`UPDATE` grant on `contractor_profiles` becomes column-scoped, covering exactly: `user_id, company_name, slug, tagline, about, website, phone, email, city_id, state, license_number, license_state, year_founded, team_size, instagram, facebook, linkedin, insurance_verified, bonded, logo_url`.

- [ ] **Step 1: Write the migration**

```sql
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
```

- [ ] **Step 2: Ask the user to apply the migration**

Tell the user: "Migration written. Please run `supabase db push` and let me know once it's applied." Wait for confirmation before continuing. Report status `NEEDS_CONTEXT` if you reach this point without confirmation yet.

- [ ] **Step 3: Verify as a hostile client**

Write a throwaway Node/bun script (run from repo root for `node_modules` resolution, delete after use, `SUPABASE_URL`/`SUPABASE_PUBLISHABLE_KEY` from `.env` only — no service-role key):

1. Sign up one fresh test contractor (`stripe-task1-<timestamp>@rahul-test-buildconnect.dev`, password `TestPass123!`) and create a minimal `contractor_profiles` row for them the normal way (owner-authenticated `insert`, same shape as `dashboard/index.tsx`'s payload — this must still succeed with the narrowed grant).
2. As that contractor, attempt `supabase.from("contractor_profiles").update({ stripe_customer_id: "cus_hijack_test" }).eq("user_id", myId)`. Expect a permission error (column not in the `UPDATE` grant) — confirm it's a grant-level error (Postgres error code `42501`), not merely 0 rows affected.
3. As that contractor, attempt `supabase.from("contractor_profiles").select("stripe_customer_id").eq("user_id", myId)`. Expect a permission error, not `null`/undefined — confirms it's genuinely not `SELECT`-granted, not just empty.
4. As that contractor, re-run the exact profile-save payload from `dashboard/index.tsx` (all 20 columns from the grant list, e.g. `tagline: "hostile-client verification"`) via `.update(...).eq("user_id", myId)`. Expect success — confirms the narrowed grant didn't break the real save flow.

Expected: all 4 checks pass exactly as described. Leave the test contractor row in the DB as an inert artifact (established convention).

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260710100000_contractor_profiles_stripe_columns.sql
git commit -m "Add Stripe id columns, narrow authenticated's write grant on contractor_profiles"
```

---

### Task 2: Directory gate (data layer + `search_contractors`)

**Files:**
- Create: `supabase/migrations/20260710100100_directory_gate.sql`

**Interfaces:**
- Consumes: `public.contractor_profiles_public` (existing view, `security_invoker = true`, from `20260707100200_city_id_view_and_grants.sql`), `public.membership_tier` enum (`'free' | 'pro' | 'elite'`).
- Produces: `public.get_public_contractor_by_slug(target_slug text) returns public.contractor_profiles_public` — `SECURITY DEFINER`, granted to `anon, authenticated`, single-row, ungated. `public.search_contractors(...)` (same signature as before — no callers need to change their call shape) becomes `SECURITY DEFINER`, revoked from `anon` entirely, self-checks the caller's own `membership_tier` when `directory_paid_only` is `true`, raising exactly the message `'a paid membership is required to browse the directory'` (the frontend, Task 10, matches on this substring to distinguish the gate from a real error).

- [ ] **Step 1: Write the migration**

```sql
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
```

- [ ] **Step 2: Ask the user to apply the migration**

Tell the user: "Migration written. Please run `supabase db push` and let me know once it's applied." Wait for confirmation before continuing. Report status `NEEDS_CONTEXT` if you reach this point without confirmation yet.

- [ ] **Step 3: Verify as a hostile client**

Write a throwaway Node/bun script (delete after use, anon/publishable key only):

1. Sign up two fresh test contractors: `stripe-task2-free-<timestamp>@rahul-test-buildconnect.dev` (leave `membership_tier` at its default `'free'`) and `stripe-task2-pro-<timestamp>@rahul-test-buildconnect.dev`. For the second one, since there is no legitimate client path to set `membership_tier` to `'pro'` (by design), ask the user to run one manual SQL statement via the Supabase SQL editor for this test only: `update contractor_profiles set membership_tier = 'pro' where user_id = '<pro-test-user-id>';` — report status `NEEDS_CONTEXT` and wait for confirmation this ran before continuing this step. Give both contractors minimal profiles including a known `slug`.
2. **Anon (no session):** `supabase.from("contractor_profiles_public").select("*")` — expect a permission error (`42501`), not an empty array.
3. **Anon:** `supabase.rpc("search_contractors", {})` — expect a permission error (no `EXECUTE` grant at all for `anon`).
4. **Anon:** `supabase.rpc("get_public_contractor_by_slug", { target_slug: "<the free contractor's slug>" })` — expect success, exactly one row back matching that contractor.
5. **Free-tier contractor (signed in):** `supabase.from("contractor_profiles_public").select("*")` — expect a permission error, same as anon.
6. **Free-tier contractor:** `supabase.rpc("search_contractors", {})` — expect an error whose message contains `"a paid membership is required"`.
7. **Free-tier contractor:** `supabase.rpc("get_public_contractor_by_slug", { target_slug: "<own slug>" })` — expect success (this stays ungated for everyone, including Free).
8. **Pro-tier contractor (signed in):** `supabase.rpc("search_contractors", {})` — expect success, an array of rows (at least the two test contractors, each with `total_count` in every row).

Expected: all 8 checks pass exactly as described. Leave both test contractor rows in the DB as inert artifacts.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260710100100_directory_gate.sql
git commit -m "Gate the directory at the data layer: revoke public view access, add single-row RPC, tier-check search"
```

---

### Task 3: Messaging gate (`get_or_create_conversation`)

**Files:**
- Modify: `supabase/migrations/` — Create: `supabase/migrations/20260710100200_messaging_gate.sql`

**Interfaces:**
- Consumes: `public.get_or_create_conversation(other_user_id uuid) returns uuid` (existing, from `20260709100200_get_or_create_conversation.sql`), `public.membership_tier`.
- Produces: same function signature, now tier-gated — but **only on the path that would actually create a new row**. This is a deliberate refinement of the spec's literal ordering ("checked before the existing self-message/nonexistent-target guards"): the spec's own stated intent is "a Pro/Elite contractor can still message a Free contractor" and "replying to / reading an existing conversation is untouched." Checking tier *before* the existing-conversation lookup would break that — a Free contractor who was messaged first by a paid contractor, then later reopens the same conversation via this same RPC (e.g. by revisiting the other contractor's profile and clicking "Message" again), would be incorrectly blocked from reaching their own existing, already-permitted conversation. The fix: look up whether the (a, b) pair already has a row first; if so, return it immediately (a reply/resume, not an initiation) with no tier check at all; only gate the path that would `INSERT` a genuinely new row.

- [ ] **Step 1: Write the migration**

```sql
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
```

- [ ] **Step 2: Ask the user to apply the migration**

Tell the user: "Migration written. Please run `supabase db push` and let me know once it's applied." Wait for confirmation before continuing. Report status `NEEDS_CONTEXT` if you reach this point without confirmation yet.

- [ ] **Step 3: Verify as a hostile client**

Write a throwaway Node/bun script (delete after use, anon/publishable key only):

1. Sign up three fresh test contractors: `stripe-task3-free-<timestamp>`, `stripe-task3-pro-<timestamp>`, `stripe-task3-free2-<timestamp>` (all `@rahul-test-buildconnect.dev`). For the "pro" one, ask the user to run the same one-off manual `update contractor_profiles set membership_tier = 'pro' where user_id = '<id>';` as Task 2 — report `NEEDS_CONTEXT` and wait for confirmation.
2. **Free contractor → Pro contractor:** call `get_or_create_conversation` with the Pro contractor's `user_id`. Expect an error containing `"a paid membership is required"` (Free cannot initiate).
3. **Pro contractor → Free contractor:** call `get_or_create_conversation` with the Free contractor's `user_id`. Expect success, returns a conversation id — confirms Pro CAN initiate, and can message a Free contractor.
4. **Free contractor → same Pro contractor (the conversation from step 3):** call `get_or_create_conversation` with the Pro contractor's `user_id` again. Expect success, returning the SAME conversation id as step 3 — confirms replying to an existing conversation is never blocked by the tier gate, even though the caller is Free and technically "calling the RPC again."
5. **Free contractor → the second free contractor:** call `get_or_create_conversation`. Expect an error containing `"a paid membership is required"` (no existing conversation, Free cannot initiate one).

Expected: all 4 checks (steps 2–5) pass exactly as described. Leave all three test contractor rows and the one real conversation row in the DB as inert artifacts.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260710100200_messaging_gate.sql
git commit -m "Gate conversation-initiation to paid tiers, replying stays open to all"
```

---

### Task 4: `sync_membership_from_stripe` RPC

**Files:**
- Create: `supabase/migrations/20260710100300_sync_membership_from_stripe.sql`

**Interfaces:**
- Produces: `public.sync_membership_from_stripe(target_user_id uuid, new_tier public.membership_tier) returns void` — `SECURITY DEFINER`, `EXECUTE` revoked from `public, anon, authenticated`, granted only to `service_role`. Called later by `stripe-webhook` (Task 7) via a service-role Supabase client.

- [ ] **Step 1: Write the migration**

```sql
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
```

- [ ] **Step 2: Ask the user to apply the migration**

Tell the user: "Migration written. Please run `supabase db push` and let me know once it's applied." Wait for confirmation before continuing. Report status `NEEDS_CONTEXT` if you reach this point without confirmation yet.

- [ ] **Step 3: Verify as a hostile client**

Write a throwaway Node/bun script (delete after use, anon/publishable key only — **this check specifically confirms the self-grant vector is closed, do not skip it**):

1. Sign up one fresh test contractor: `stripe-task4-<timestamp>@rahul-test-buildconnect.dev`.
2. As that contractor: `supabase.rpc("sync_membership_from_stripe", { target_user_id: myId, new_tier: "elite" })`. Expect a permission error (no `EXECUTE` grant for `authenticated`) — this is the exact self-grant vector the security review flagged; confirm it is genuinely blocked, not merely a no-op.
3. **Anon (no session):** same call. Expect a permission error too.
4. Confirm via a plain `supabase.from("contractor_profiles").select("membership_tier").eq("user_id", myId)` (as the same authenticated contractor) that `membership_tier` is still `'free'` — the blocked call had zero effect.

Expected: all 3 checks pass exactly as described. Leave the test contractor row in the DB as an inert artifact.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260710100300_sync_membership_from_stripe.sql
git commit -m "Add sync_membership_from_stripe RPC, service_role-only with no self-check"
```

---

### Task 5: `create-checkout-session` Edge Function

**Files:**
- Create: `supabase/functions/create-checkout-session/index.ts`
- Create: `supabase/functions/create-checkout-session/deno.json`

**Interfaces:**
- Consumes: `contractor_profiles.stripe_customer_id` (Task 1), Stripe Prices with `lookup_key` `pro_monthly`/`elite_monthly` (human-provisioned precondition).
- Produces: `POST` endpoint invoked via `supabase.functions.invoke("create-checkout-session", { body: { tier: "pro" | "elite" } })` (the established invocation pattern from `verify-documents-ai`'s "Re-run AI check" button — automatically attaches the caller's session JWT as the `Authorization` header). Returns `{ url: string }` — a Stripe Checkout hosted-page URL — or `{ error: string }` with a non-2xx status. Consumed by Task 8's `/pricing` page.

- [ ] **Step 1: Write the deno.json**

```json
{
  "imports": {
    "@supabase/functions-js": "jsr:@supabase/functions-js@^2"
  },
  "lock": false
}
```

- [ ] **Step 2: Write the function**

```ts
// create-checkout-session
//
// Authenticated-JWT-only (the caller's own session -- this is invoked by our
// frontend on behalf of a signed-in user, not by Stripe, so no shared-secret
// or webhook-signature scheme is needed here; the platform's own JWT gate is
// left on, verify_jwt defaults to true -- see supabase/config.toml, no entry
// needed for this function since we want the default behavior).
//
// See docs/specs/2026-07-10-stripe-memberships.md, "Checkout".
import "@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import Stripe from "npm:stripe@^22";

function requireEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) {
    throw new Error(`${name} is not set -- this function cannot start without it`);
  }
  return value;
}

const SUPABASE_URL = requireEnv("SUPABASE_URL");
const SUPABASE_ANON_KEY = requireEnv("SUPABASE_ANON_KEY");
const SERVICE_ROLE_KEY = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
const STRIPE_SECRET_KEY = requireEnv("STRIPE_SECRET_KEY");

const stripe = new Stripe(STRIPE_SECRET_KEY);
const serviceClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

// Edge Functions run on a separate Deno runtime that does not add CORS
// headers automatically -- every response (including the OPTIONS preflight)
// must set these explicitly, or the browser-invoked caller gets blocked
// client-side before the request is even sent.
// https://supabase.com/docs/guides/functions/cors
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const TIER_TO_LOOKUP_KEY: Record<string, string> = {
  pro: "pro_monthly",
  elite: "elite_monthly",
};

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  // The request's own Origin header, not a client-supplied body field or a
  // hardcoded secret -- browsers set this to the actual requesting page's
  // origin and it cannot be overridden by page JS, so it's a safe base for
  // the redirect URLs without needing a SITE_URL secret kept in sync across
  // local dev / preview / production environments.
  const origin = req.headers.get("Origin");
  if (!origin) {
    return jsonResponse({ error: "missing Origin header" }, 400);
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return jsonResponse({ error: "unauthorized" }, 401);
  }

  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) {
    return jsonResponse({ error: "unauthorized" }, 401);
  }
  const userId = userData.user.id;

  let tier: string | undefined;
  try {
    ({ tier } = await req.json());
  } catch {
    return jsonResponse({ error: "invalid JSON body" }, 400);
  }
  const lookupKey = tier ? TIER_TO_LOOKUP_KEY[tier] : undefined;
  if (!lookupKey) {
    return jsonResponse({ error: "tier must be 'pro' or 'elite'" }, 400);
  }

  const { data: profile, error: profileError } = await serviceClient
    .from("contractor_profiles")
    .select("stripe_customer_id, email, company_name")
    .eq("user_id", userId)
    .maybeSingle();
  if (profileError) {
    return jsonResponse({ error: profileError.message }, 500);
  }
  if (!profile) {
    return jsonResponse({ error: "complete your contractor profile before subscribing" }, 400);
  }

  let customerId = profile.stripe_customer_id as string | null;
  if (!customerId) {
    // metadata.user_id: a second, belt-and-suspenders lookup path so a
    // customer.subscription.* event can still resolve to a user even if it
    // arrives before checkout.session.completed has persisted
    // stripe_subscription_id (real risk given Stripe's documented
    // out-of-order delivery) -- see stripe-webhook's resolveUserIdByCustomer.
    const customer = await stripe.customers.create({
      email: userData.user.email ?? undefined,
      name: profile.company_name ?? undefined,
      metadata: { user_id: userId },
    });
    customerId = customer.id;
    const { error: updateError } = await serviceClient
      .from("contractor_profiles")
      .update({ stripe_customer_id: customerId })
      .eq("user_id", userId);
    if (updateError) {
      return jsonResponse({ error: updateError.message }, 500);
    }
  }

  const prices = await stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 });
  const price = prices.data[0];
  if (!price) {
    return jsonResponse(
      { error: `no active Stripe Price found for lookup_key '${lookupKey}' -- create it in the Stripe test-mode dashboard first` },
      500,
    );
  }

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    client_reference_id: userId, // how the webhook maps checkout.session.completed back to this user
    line_items: [{ price: price.id, quantity: 1 }],
    success_url: `${origin}/dashboard?checkout=success`,
    cancel_url: `${origin}/pricing?checkout=cancelled`,
  });

  return jsonResponse({ url: session.url }, 200);
});
```

- [ ] **Step 3: Ask the user to set secrets and deploy**

Tell the user: "Function written. Please run:
- `supabase secrets set STRIPE_SECRET_KEY=sk_test_...` (your Stripe test-mode secret key)
- `supabase functions deploy create-checkout-session`

and let me know once both are done." Wait for confirmation. Report status `NEEDS_CONTEXT` if you reach this point without confirmation yet.

- [ ] **Step 4: Confirm the Stripe test-mode precondition**

Ask the user: "Before I can verify checkout end-to-end, please create two Products in your Stripe test-mode dashboard — 'Pro' and 'Elite' — each with one recurring Price, and set each Price's `lookup_key` to exactly `pro_monthly` and `elite_monthly` respectively. Let me know once both exist." Wait for confirmation. Report status `NEEDS_CONTEXT` if you reach this point without confirmation yet.

- [ ] **Step 5: Verify as a hostile client, then for real**

Write a throwaway Node/bun script (delete after use, anon/publishable key only):

1. **Anon (no session):** `supabase.functions.invoke("create-checkout-session", { body: { tier: "pro" } })` — expect a 401 `{ error: "unauthorized" }`.
2. Sign up one fresh test contractor: `stripe-task5-<timestamp>@rahul-test-buildconnect.dev`, with a minimal profile.
3. As that contractor: `supabase.functions.invoke("create-checkout-session", { body: { tier: "bogus" } })` — expect a 400 `{ error: "tier must be 'pro' or 'elite'" }`.
4. As that contractor: `supabase.functions.invoke("create-checkout-session", { body: { tier: "pro" } })` — expect 200 with a `url` starting with `https://checkout.stripe.com/`.
5. Confirm via `supabase.from("contractor_profiles").select("stripe_customer_id")` **cannot be read as this contractor** (still blocked per Task 1) — instead, ask the user to check via the Supabase dashboard's table editor that `stripe_customer_id` is now set (starts with `cus_`) on this contractor's row.

Then, with `bun run dev` running, sign in as the same test contractor in a real browser, navigate to `/pricing` (once Task 8 lands — if Task 8 isn't done yet, skip this browser portion and note it as deferred to Task 8's own verification), click "Upgrade to Pro," and confirm you land on a real Stripe Checkout page.

Expected: checks 1, 3, 4 pass exactly as described; check 5's dashboard confirmation shows a `cus_`-prefixed id.

- [ ] **Step 6: Commit**

```bash
git add supabase/functions/create-checkout-session/
git commit -m "Add create-checkout-session Edge Function"
```

---

### Task 6: `create-portal-session` Edge Function

**Files:**
- Create: `supabase/functions/create-portal-session/index.ts`
- Create: `supabase/functions/create-portal-session/deno.json`

**Interfaces:**
- Consumes: `contractor_profiles.stripe_customer_id` (Task 1, populated by Task 5's checkout flow).
- Produces: `POST` endpoint invoked via `supabase.functions.invoke("create-portal-session", {})`. Returns `{ url: string }` — a Stripe Billing Portal hosted-page URL — or `{ error: string }`. Consumed by Task 9's dashboard "Manage membership" section.

- [ ] **Step 1: Write the deno.json**

```json
{
  "imports": {
    "@supabase/functions-js": "jsr:@supabase/functions-js@^2"
  },
  "lock": false
}
```

- [ ] **Step 2: Write the function**

```ts
// create-portal-session
//
// Authenticated-JWT-only, same auth model as create-checkout-session.
// See docs/specs/2026-07-10-stripe-memberships.md, "Managing an existing
// subscription".
import "@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import Stripe from "npm:stripe@^22";

function requireEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) {
    throw new Error(`${name} is not set -- this function cannot start without it`);
  }
  return value;
}

const SUPABASE_URL = requireEnv("SUPABASE_URL");
const SUPABASE_ANON_KEY = requireEnv("SUPABASE_ANON_KEY");
const SERVICE_ROLE_KEY = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
const STRIPE_SECRET_KEY = requireEnv("STRIPE_SECRET_KEY");

const stripe = new Stripe(STRIPE_SECRET_KEY);
const serviceClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const origin = req.headers.get("Origin");
  if (!origin) {
    return jsonResponse({ error: "missing Origin header" }, 400);
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return jsonResponse({ error: "unauthorized" }, 401);
  }

  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) {
    return jsonResponse({ error: "unauthorized" }, 401);
  }

  const { data: profile, error: profileError } = await serviceClient
    .from("contractor_profiles")
    .select("stripe_customer_id")
    .eq("user_id", userData.user.id)
    .maybeSingle();
  if (profileError) {
    return jsonResponse({ error: profileError.message }, 500);
  }
  const customerId = profile?.stripe_customer_id as string | null | undefined;
  if (!customerId) {
    return jsonResponse({ error: "no Stripe customer on file -- subscribe first" }, 400);
  }

  const portalSession = await stripe.billingPortal.sessions.create({
    customer: customerId,
    return_url: `${origin}/dashboard`,
  });

  return jsonResponse({ url: portalSession.url }, 200);
});
```

- [ ] **Step 3: Ask the user to deploy**

Tell the user: "Function written. Please run `supabase functions deploy create-portal-session` and let me know once it's done." (No new secret needed — `STRIPE_SECRET_KEY` is already set from Task 5.) Wait for confirmation. Report status `NEEDS_CONTEXT` if you reach this point without confirmation yet.

- [ ] **Step 4: Verify as a hostile client**

Write a throwaway Node/bun script (delete after use, anon/publishable key only):

1. **Anon (no session):** `supabase.functions.invoke("create-portal-session", {})` — expect a 401.
2. Sign up one fresh test contractor with no `stripe_customer_id` set: `supabase.functions.invoke("create-portal-session", {})` — expect a 400 `{ error: "no Stripe customer on file -- subscribe first" }`.
3. Using the test contractor from Task 5 (who now has a `stripe_customer_id` from completing checkout in Stripe's test mode, or from Task 5's checkout-session creation alone even without completing payment — `stripe_customer_id` is persisted at session-creation time, before payment): `supabase.functions.invoke("create-portal-session", {})` — expect 200 with a `url` starting with `https://billing.stripe.com/`.

Expected: all 3 checks pass exactly as described.

- [ ] **Step 5: Commit**

```bash
git add supabase/functions/create-portal-session/
git commit -m "Add create-portal-session Edge Function"
```

---

### Task 7: `stripe-webhook` Edge Function

**Files:**
- Create: `supabase/functions/stripe-webhook/index.ts`
- Create: `supabase/functions/stripe-webhook/deno.json`
- Modify: `supabase/config.toml`

**Interfaces:**
- Consumes: `sync_membership_from_stripe` (Task 4), `contractor_profiles.stripe_customer_id`/`stripe_subscription_id` (Task 1, via `service_role`).
- Produces: the Stripe webhook endpoint URL (`https://<project-ref>.supabase.co/functions/v1/stripe-webhook`) that the user registers in the Stripe dashboard / CLI. No frontend consumer — this only reacts to Stripe's own server-to-server calls.

- [ ] **Step 1: Write the deno.json**

```json
{
  "imports": {
    "@supabase/functions-js": "jsr:@supabase/functions-js@^2"
  },
  "lock": false
}
```

- [ ] **Step 2: Write the function**

```ts
// stripe-webhook
//
// Verifies Stripe's own signature scheme (confirmed against Supabase's
// current official example): npm:stripe@^22,
// stripe.webhooks.constructEventAsync(...) with
// Stripe.createSubtleCryptoProvider() (needed because Deno's Web Crypto API
// differs from Node's), reading the raw .text() body and the
// Stripe-Signature header. Distinct from verify-documents-ai's custom
// shared-secret scheme -- appropriate here because Stripe itself is the
// caller, so its own signature verification applies directly.
//
// See docs/specs/2026-07-10-stripe-memberships.md, "Webhook".
import "@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import Stripe from "npm:stripe@^22";

function requireEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) {
    throw new Error(`${name} is not set -- this function cannot start without it`);
  }
  return value;
}

const SUPABASE_URL = requireEnv("SUPABASE_URL");
const SERVICE_ROLE_KEY = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
const STRIPE_SECRET_KEY = requireEnv("STRIPE_SECRET_KEY");
const STRIPE_WEBHOOK_SECRET = requireEnv("STRIPE_WEBHOOK_SECRET");

const stripe = new Stripe(STRIPE_SECRET_KEY);
const cryptoProvider = Stripe.createSubtleCryptoProvider();
const serviceClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

const LOOKUP_KEY_TO_TIER: Record<string, "pro" | "elite"> = {
  pro_monthly: "pro",
  elite_monthly: "elite",
};

// Resolves a BuildConnect user id from a Stripe customer id, for the two
// event types that carry no client_reference_id (only checkout.session.completed
// does). Primary path: contractor_profiles.stripe_customer_id, populated by
// create-checkout-session or a prior run of handleCheckoutCompleted below.
// Fallback: the Customer's own metadata.user_id (set at Customer-creation
// time in create-checkout-session) -- a real race this closes: a
// customer.subscription.* event can arrive before checkout.session.completed
// has finished persisting stripe_customer_id.
async function resolveUserIdByCustomer(stripeCustomerId: string): Promise<string | null> {
  const { data } = await serviceClient
    .from("contractor_profiles")
    .select("user_id")
    .eq("stripe_customer_id", stripeCustomerId)
    .maybeSingle();
  if (data?.user_id) return data.user_id as string;

  const customer = await stripe.customers.retrieve(stripeCustomerId);
  if ((customer as Stripe.DeletedCustomer).deleted) return null;
  const userId = (customer as Stripe.Customer).metadata?.user_id ?? null;
  if (userId) {
    // Self-heal: persist stripe_customer_id now that we've resolved it via metadata.
    await serviceClient
      .from("contractor_profiles")
      .update({ stripe_customer_id: stripeCustomerId })
      .eq("user_id", userId);
  }
  return userId;
}

// For EVERY subscription-related event, re-fetch the subscription's current
// state live from Stripe rather than trusting the event payload's embedded
// status. This is the documented Stripe mitigation for out-of-order/duplicate
// delivery -- a live re-fetch always reflects ground truth regardless of
// delivery order, closing "a late canceled arriving after a fresh active."
// Duplicate delivery of the SAME event is separately harmless since
// re-fetching and setting the same tier twice is idempotent -- no event-ID
// tracking needed.
async function applyTierFromSubscription(userId: string, subscription: Stripe.Subscription) {
  const lookupKey = subscription.items.data[0]?.price?.lookup_key ?? null;
  const purchasedTier = lookupKey ? LOOKUP_KEY_TO_TIER[lookupKey] : undefined;

  let tier: "free" | "pro" | "elite";
  if (
    subscription.status === "active" ||
    subscription.status === "trialing" ||
    subscription.status === "past_due" // grace period: a single failed charge
                                        // shouldn't lock out a paying member
                                        // mid-cycle while Stripe's own
                                        // dunning retries are still running --
                                        // product judgment, flagged for
                                        // Melvin to override if he wants
                                        // stricter enforcement.
  ) {
    tier = purchasedTier ?? "free";
  } else {
    // canceled, unpaid, incomplete_expired, incomplete, paused
    tier = "free";
  }

  const { error: updateError } = await serviceClient
    .from("contractor_profiles")
    .update({ stripe_subscription_id: subscription.id })
    .eq("user_id", userId);
  if (updateError) {
    console.error(`stripe-webhook: failed to persist stripe_subscription_id for user ${userId}: ${updateError.message}`);
  }

  const { error: syncError } = await serviceClient.rpc("sync_membership_from_stripe", {
    target_user_id: userId,
    new_tier: tier,
  });
  if (syncError) {
    console.error(`stripe-webhook: sync_membership_from_stripe failed for user ${userId}: ${syncError.message}`);
  }
}

async function handleCheckoutCompleted(session: Stripe.Checkout.Session) {
  const userId = session.client_reference_id;
  if (!userId) {
    console.error(`stripe-webhook: checkout.session.completed ${session.id} has no client_reference_id`);
    return;
  }
  if (typeof session.customer === "string") {
    const { error } = await serviceClient
      .from("contractor_profiles")
      .update({ stripe_customer_id: session.customer })
      .eq("user_id", userId);
    if (error) {
      console.error(`stripe-webhook: failed to persist stripe_customer_id for user ${userId}: ${error.message}`);
    }
  }
  if (typeof session.subscription !== "string") return;

  const subscription = await stripe.subscriptions.retrieve(session.subscription, {
    expand: ["items.data.price"],
  });
  await applyTierFromSubscription(userId, subscription);
}

async function handleSubscriptionEvent(subscriptionFromEvent: Stripe.Subscription) {
  const subscription = await stripe.subscriptions.retrieve(subscriptionFromEvent.id, {
    expand: ["items.data.price"],
  });
  const userId = await resolveUserIdByCustomer(subscription.customer as string);
  if (!userId) {
    console.error(`stripe-webhook: could not resolve a BuildConnect user for Stripe customer ${subscription.customer}`);
    return;
  }
  await applyTierFromSubscription(userId, subscription);
}

Deno.serve(async (req: Request): Promise<Response> => {
  const signature = req.headers.get("Stripe-Signature");
  const body = await req.text();

  let event: Stripe.Event;
  try {
    if (!signature) throw new Error("missing Stripe-Signature header");
    event = await stripe.webhooks.constructEventAsync(
      body,
      signature,
      STRIPE_WEBHOOK_SECRET,
      undefined,
      cryptoProvider,
    );
  } catch (err) {
    console.error(`stripe-webhook: signature verification failed: ${err instanceof Error ? err.message : String(err)}`);
    return new Response(JSON.stringify({ error: "invalid signature" }), { status: 400 });
  }

  try {
    switch (event.type) {
      case "checkout.session.completed":
        await handleCheckoutCompleted(event.data.object as Stripe.Checkout.Session);
        break;
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
        await handleSubscriptionEvent(event.data.object as Stripe.Subscription);
        break;
      default:
        break;
    }
  } catch (err) {
    // A transient DB/Stripe-API error here SHOULD be retried by Stripe --
    // propagate as 500, don't swallow it into a false 200.
    console.error(`stripe-webhook: handler error for event ${event.id} (${event.type}): ${err instanceof Error ? err.message : String(err)}`);
    return new Response(JSON.stringify({ error: "internal error" }), { status: 500 });
  }

  return new Response(JSON.stringify({ received: true }), { status: 200 });
});
```

- [ ] **Step 3: Add the config.toml entry**

```toml
[functions.stripe-webhook]
enabled = true
# Stripe itself calls this, verified via its own request-signature scheme
# (checkAuth-equivalent is stripe.webhooks.constructEventAsync inside the
# handler) -- there is no Supabase JWT on this request at all, so the
# platform-level JWT gate must be off or every call gets rejected before it
# reaches our code.
verify_jwt = false
import_map = "./functions/stripe-webhook/deno.json"
entrypoint = "./functions/stripe-webhook/index.ts"
```

Append this block to the end of `supabase/config.toml` (the existing `[functions.verify-documents-ai]` block stays as-is above it). `create-checkout-session` and `create-portal-session` need no entry — they want the platform's default `verify_jwt = true`, which is what happens when a function has no config block at all.

- [ ] **Step 4: Ask the user to set secrets, register the webhook, and deploy**

Tell the user: "Function written. Please:
1. Run `supabase functions deploy stripe-webhook`.
2. In the Stripe test-mode dashboard (Developers → Webhooks), add an endpoint pointing at `https://<your-project-ref>.supabase.co/functions/v1/stripe-webhook`, subscribed to `checkout.session.completed`, `customer.subscription.updated`, and `customer.subscription.deleted`.
3. Copy the endpoint's signing secret and run `supabase secrets set STRIPE_WEBHOOK_SECRET=whsec_...`.

Let me know once all three are done." Wait for confirmation. Report status `NEEDS_CONTEXT` if you reach this point without confirmation yet.

- [ ] **Step 5: Verify with Stripe CLI test events**

Ask the user to run the Stripe CLI locally (or confirm they have it installed) and execute these themselves, reporting back what they see in the function logs (`supabase functions logs stripe-webhook`):

1. `stripe trigger checkout.session.completed` — expect the function log to show no errors; note this synthetic event won't have a real `client_reference_id` matching a test contractor, so expect the "has no client_reference_id" log line specifically (confirms the handler runs and the guard works, even though this synthetic event can't be tied to a real user).
2. Using the real test contractor from Task 5/6 (who has a real Stripe subscription from completing test-mode checkout): have the user cancel that subscription from the Stripe test-mode dashboard directly (fires a real `customer.subscription.deleted`/`updated`). Confirm via the Supabase dashboard's table editor that the test contractor's `membership_tier` is now `'free'`.

Expected: step 1 shows the expected log line with no crash; step 2 shows the tier actually change in the database.

- [ ] **Step 6: Commit**

```bash
git add supabase/functions/stripe-webhook/ supabase/config.toml
git commit -m "Add stripe-webhook Edge Function, live-refetch on every subscription event"
```

---

### Task 8: Frontend — `/pricing` page + checkout

**Files:**
- Create: `src/hooks/use-own-membership-tier.ts`
- Modify: `src/routes/pricing.tsx`

**Interfaces:**
- Produces: `useOwnMembershipTier(): { tier: "free" | "pro" | "elite" | null, isLoading: boolean }` — a hook wrapping the existing `get_own_contractor_profile()` RPC (already used in `dashboard/index.tsx`), keyed by the signed-in user's id, `enabled: !!userId`. Consumed by this task's `/pricing` page and later by Tasks 10 and 11.

- [ ] **Step 1: Write the hook**

```ts
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";

export function useOwnMembershipTier() {
  const { user } = useAuth();
  const userId = user?.id;

  const { data, isLoading } = useQuery({
    queryKey: ["own_membership_tier", userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("get_own_contractor_profile");
      if (error) throw error;
      // A brand-new user with no profile row yet gets an object with every
      // field null (not JSON null) back from this non-SETOF function --
      // same shape quirk as dashboard/index.tsx's use of this RPC.
      return (data?.membership_tier ?? null) as "free" | "pro" | "elite" | null;
    },
  });

  return { tier: data ?? null, isLoading: !userId ? false : isLoading };
}
```

- [ ] **Step 2: Rewrite the pricing page**

```tsx
import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Check, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/hooks/use-auth";
import { useOwnMembershipTier } from "@/hooks/use-own-membership-tier";

export const Route = createFileRoute("/pricing")({
  head: () => ({
    meta: [
      { title: "Membership Plans — BuildConnect USA" },
      { name: "description", content: "Free, Pro, and Elite membership plans for verified contractors." },
    ],
  }),
  component: PricingPage,
});

// Prices are explicitly placeholder amounts pending Melvin's final confirm
// (see docs/specs/2026-07-10-stripe-memberships.md, "Out of scope").
const PLANS = [
  {
    tier: "free" as const,
    name: "Free",
    price: "$0",
    description: "A listed profile, and you can receive and reply to messages.",
    features: ["Public profile listing", "Receive & reply to messages", "No directory browsing"],
  },
  {
    tier: "pro" as const,
    name: "Pro",
    price: "$99/mo",
    description: "Browse the full directory and message any contractor directly.",
    features: ["Everything in Free", "Browse & search the directory", "Start new conversations"],
  },
  {
    tier: "elite" as const,
    name: "Elite",
    price: "$299/mo",
    description: "Everything in Pro, with priority placement in search results.",
    features: ["Everything in Pro", "Featured placement in the directory"],
  },
];

function PricingPage() {
  const { user } = useAuth();
  const { tier: currentTier } = useOwnMembershipTier();
  const [checkingOutTier, setCheckingOutTier] = useState<string | null>(null);

  async function handleUpgrade(tier: "pro" | "elite") {
    setCheckingOutTier(tier);
    try {
      const { data, error } = await supabase.functions.invoke("create-checkout-session", {
        body: { tier },
      });
      if (error) throw error;
      if (!data?.url) throw new Error("no checkout URL returned");
      window.location.href = data.url;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to start checkout");
      setCheckingOutTier(null);
    }
  }

  return (
    <div className="container-app py-16">
      <div className="text-center">
        <h1 className="font-display text-4xl font-bold uppercase">Membership plans</h1>
        <p className="mx-auto mt-3 max-w-xl text-muted-foreground">
          Free lists your company. Pro and Elite unlock the full directory and messaging.
        </p>
      </div>

      <div className="mt-12 grid gap-6 md:grid-cols-3">
        {PLANS.map((plan) => {
          const isCurrent = currentTier === plan.tier;
          return (
            <Card key={plan.tier} className="flex flex-col p-6">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-xl font-bold uppercase">{plan.name}</h2>
                {isCurrent && <Badge variant="outline">Current plan</Badge>}
              </div>
              <p className="mt-2 text-3xl font-bold">{plan.price}</p>
              <p className="mt-2 text-sm text-muted-foreground">{plan.description}</p>
              <ul className="mt-4 flex-1 space-y-2 text-sm">
                {plan.features.map((f) => (
                  <li key={f} className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-gold" /> {f}
                  </li>
                ))}
              </ul>
              {plan.tier !== "free" && (
                <>
                  {!user ? (
                    <Button asChild className="mt-6 bg-gold text-gold-foreground hover:bg-gold/90">
                      <Link to="/auth" search={{ mode: "signup" }}>Sign up to upgrade</Link>
                    </Button>
                  ) : (
                    <Button
                      className="mt-6 bg-gold text-gold-foreground hover:bg-gold/90"
                      disabled={isCurrent || checkingOutTier === plan.tier}
                      onClick={() => handleUpgrade(plan.tier)}
                    >
                      {checkingOutTier === plan.tier && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                      {isCurrent ? "Current plan" : `Upgrade to ${plan.name}`}
                    </Button>
                  )}
                </>
              )}
            </Card>
          );
        })}
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Verify in the browser**

With `bun run dev` running:
1. Signed out: navigate to `/pricing`. Confirm Pro/Elite show "Sign up to upgrade" linking to `/auth`.
2. Sign in as the Task 5 test contractor (already on `'pro'` from completing checkout, or re-run checkout now if not). Confirm the Pro card shows "Current plan" (disabled), Elite shows "Upgrade to Elite" (enabled).
3. Click "Upgrade to Elite." Confirm redirect to a real Stripe Checkout page for the Elite price.

Expected: all 3 behaviors match.

- [ ] **Step 4: Commit**

```bash
git add src/hooks/use-own-membership-tier.ts src/routes/pricing.tsx
git commit -m "Build real /pricing page with Stripe Checkout"
```

---

### Task 9: Frontend — Dashboard "Manage membership" section

**Files:**
- Modify: `src/routes/_authenticated/dashboard/index.tsx`

**Interfaces:**
- Consumes: `create-portal-session` (Task 6), the existing `profile` query already in this file (has `membership_tier`).

- [ ] **Step 1: Add state and a handler**

In `src/routes/_authenticated/dashboard/index.tsx`, inside `DashboardPage`, add alongside the existing `useState` declarations (near `const [saving, setSaving] = useState(false);`):

```tsx
  const [openingPortal, setOpeningPortal] = useState(false);

  async function handleManageMembership() {
    setOpeningPortal(true);
    try {
      const { data, error } = await supabase.functions.invoke("create-portal-session", {});
      if (error) throw error;
      if (!data?.url) throw new Error("no portal URL returned");
      window.location.href = data.url;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to open billing portal");
      setOpeningPortal(false);
    }
  }
```

- [ ] **Step 2: Add the section**

In the same file's JSX, in the `<aside>` block, add a new card immediately after the existing "Verification" card (after its closing `</div>` at line 418, before the "Trades" card):

```tsx
          <div className="border border-border bg-card p-6">
            <h2 className="font-display text-lg font-bold uppercase">Membership</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Current plan: <span className="font-medium text-foreground uppercase">{profile?.membership_tier ?? "free"}</span>
            </p>
            {profile?.membership_tier && profile.membership_tier !== "free" ? (
              <Button
                variant="outline"
                className="mt-4 w-full"
                onClick={handleManageMembership}
                disabled={openingPortal}
              >
                {openingPortal && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Manage membership
              </Button>
            ) : (
              <Button asChild variant="outline" className="mt-4 w-full">
                <Link to="/pricing">
                  Upgrade <ArrowRight className="ml-2 h-4 w-4" />
                </Link>
              </Button>
            )}
          </div>
```

- [ ] **Step 3: Verify in the browser**

With `bun run dev` running:
1. Sign in as a Free-tier contractor. Confirm the dashboard's "Membership" card shows "Current plan: FREE" and an "Upgrade" button linking to `/pricing`.
2. Sign in as the Task 5/8 test contractor on `'pro'`/`'elite'`. Confirm the card shows the correct tier and a "Manage membership" button.
3. Click "Manage membership." Confirm redirect to a real Stripe Billing Portal page for that customer.

Expected: all 3 behaviors match.

- [ ] **Step 4: Commit**

```bash
git add src/routes/_authenticated/dashboard/index.tsx
git commit -m "Add Manage membership section to the dashboard"
```

---

### Task 10: Frontend — Directory gate UI

**Files:**
- Modify: `src/routes/contractors.tsx`

**Interfaces:**
- Consumes: `useOwnMembershipTier` (Task 8), `useAuth` (existing), `search_contractors`'s gate error message (Task 2, exact substring `"a paid membership is required"`).

- [ ] **Step 1: Gate the search query and add an upgrade prompt**

In `src/routes/contractors.tsx`, import the new hook and `useAuth`:

```tsx
import { useAuth } from "@/hooks/use-auth";
import { useOwnMembershipTier } from "@/hooks/use-own-membership-tier";
```

Modify `useDirectorySearch` to accept a `canBrowse` flag and only run when true:

```tsx
function useDirectorySearch(
  search: z.infer<typeof directorySearch>,
  cities: { id: string; slug: string }[] | undefined,
  trades: { id: string; slug: string }[] | undefined,
  canBrowse: boolean,
) {
  return useQuery({
    queryKey: ["contractor-search", search, !!cities, !!trades],
    enabled: !!cities && !!trades && canBrowse,
    queryFn: async () => {
      const cityId = search.city ? cities!.find((c) => c.slug === search.city)?.id ?? null : null;
      const selectedTrades = search.trades ? search.trades.split(",") : [];
      const tradeIds = selectedTrades
        .map((slug) => trades!.find((t) => t.slug === slug)?.id)
        .filter((id): id is string => !!id);

      const { data, error } = await (supabase as any).rpc("search_contractors", {
        p_trade_ids: tradeIds.length ? tradeIds : null,
        p_city_id: cityId,
        p_query: search.q || null,
        p_sort: search.sort,
        p_page: search.page,
        p_page_size: PAGE_SIZE,
      });
      if (error) throw error;
      return (data ?? []) as ContractorSearchRow[];
    },
  });
}
```

Add an upgrade-prompt component near `ResultsGrid`:

```tsx
function UpgradePrompt({ signedIn }: { signedIn: boolean }) {
  return (
    <div className="mt-8 border border-border bg-card p-10 text-center">
      <h2 className="font-display text-xl font-bold uppercase">
        {signedIn ? "Upgrade to browse the directory" : "Sign in to browse the directory"}
      </h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
        {signedIn
          ? "A Pro or Elite membership unlocks searching and browsing every verified contractor."
          : "Create a free account, then upgrade to Pro or Elite to search the full directory."}
      </p>
      <Button asChild className="mt-6 bg-gold text-gold-foreground hover:bg-gold/90">
        <Link to={signedIn ? "/pricing" : "/auth"} search={signedIn ? undefined : { mode: "signup" }}>
          {signedIn ? "View plans" : "Sign up"}
        </Link>
      </Button>
    </div>
  );
}
```

Update `DirectoryPage` to check tier before rendering results:

```tsx
function DirectoryPage() {
  const search = Route.useSearch();
  const { user } = useAuth();
  const { tier, isLoading: loadingTier } = useOwnMembershipTier();
  const { data: cities } = useCities();
  const { data: trades } = useTrades();
  const canBrowse = !!user && !loadingTier && tier !== "free" && tier !== null;
  const { data: rows, isLoading, isError, refetch } = useDirectorySearch(search, cities, trades, canBrowse);
  const totalCount = rows?.[0]?.total_count ?? 0;

  return (
    <div className="container-app py-16">
      <h1 className="font-display text-4xl font-bold uppercase">Contractor directory</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        {canBrowse && totalCount > 0 ? `${totalCount} verified pros and counting.` : "Search verified pros by trade, city, and license."}
      </p>
      {!loadingTier && !canBrowse ? (
        <UpgradePrompt signedIn={!!user} />
      ) : (
        <>
          <div className="mt-6">
            <ResponsiveFilters search={search} cities={cities ?? []} trades={trades ?? []} />
          </div>
          <ResultsGrid rows={rows} isLoading={isLoading || loadingTier} isError={isError} onRetry={refetch} cities={cities ?? []} />
          <DirectoryPagination page={search.page} totalCount={totalCount} />
        </>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Verify in the browser**

With `bun run dev` running:
1. Signed out: navigate to `/contractors`. Confirm the "Sign in to browse the directory" prompt shows, no filter bar or results grid rendered, and no `search_contractors` network call fires (check the browser's network tab).
2. Sign in as a Free-tier contractor. Confirm "Upgrade to browse the directory" shows instead.
3. Sign in as the Task 5/8 test contractor on `'pro'`. Confirm the filter bar and real results render as before.

Expected: all 3 behaviors match.

- [ ] **Step 3: Commit**

```bash
git add src/routes/contractors.tsx
git commit -m "Gate the directory UI behind Pro/Elite membership"
```

---

### Task 11: Frontend — profile page RPC switch + Message button gate

**Files:**
- Modify: `src/routes/contractor.$slug.tsx`

**Interfaces:**
- Consumes: `get_public_contractor_by_slug` (Task 2), `useOwnMembershipTier` (Task 8), `get_or_create_conversation`'s gate error message (Task 3, exact substring `"a paid membership is required"`).

- [ ] **Step 1: Switch the profile query to the new RPC**

In `src/routes/contractor.$slug.tsx`, replace `contractorQuery`'s `queryFn` body (the direct view select is no longer permitted — `contractor_profiles_public`'s direct grant was revoked in Task 2):

```tsx
const contractorQuery = (slug: string) =>
  queryOptions({
    queryKey: ["contractor", slug],
    queryFn: async () => {
      // contractor_profiles_public's direct grant was revoked (Task 2 of the
      // Stripe memberships plan) -- this RPC is the only remaining public
      // read path, and stays ungated (individual profile pages are public by
      // design, only the aggregate directory is tier-gated).
      const { data, error } = await (supabase as any).rpc("get_public_contractor_by_slug", {
        target_slug: slug,
      });
      if (error) throw error;
      if (!data) throw notFound();
      const { data: tradeRows, error: tradesError } = await supabase
        .from("contractor_trades")
        .select("trades(id, name, slug)")
        .eq("contractor_id", (data as any).id);
      if (tradesError) throw tradesError;
      return { ...(data as any), contractor_trades: tradeRows };
    },
  });
```

- [ ] **Step 2: Gate the Message button**

Import the hook:

```tsx
import { useOwnMembershipTier } from "@/hooks/use-own-membership-tier";
```

In `ContractorPage`, add the tier check and branch the Message button's behavior:

```tsx
  const { tier: myTier } = useOwnMembershipTier();

  async function handleMessage() {
    setMessaging(true);
    try {
      const { data, error } = await (supabase as any).rpc("get_or_create_conversation", {
        other_user_id: c.user_id,
      });
      if (error) throw error;
      navigate({ to: "/dashboard/messages/$conversationId", params: { conversationId: data } });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to start conversation");
    } finally {
      setMessaging(false);
    }
  }
```

(`handleMessage` itself is unchanged — the RPC's own error message already covers the case; the change is in what renders instead of the button when the caller can't initiate.) Replace the existing Message button block:

```tsx
              {user ? (
                user.id === c.user_id ? (
                  <li className="text-muted-foreground">This is your own profile.</li>
                ) : myTier === "free" || myTier === null ? (
                  <li>
                    <Button size="sm" asChild variant="outline">
                      <Link to="/pricing">Upgrade to message contractors</Link>
                    </Button>
                  </li>
                ) : (
                  <li>
                    <Button size="sm" onClick={() => handleMessage()} disabled={messaging}>
                      {messaging && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Message
                    </Button>
                  </li>
                )
              ) : (
```

This only affects the caller's ability to *initiate*. A Free-tier contractor who already has a conversation with this contractor (started by the other side) still sees this "Upgrade" prompt on the profile page — that's fine and matches the spec (the profile page's Message button is specifically for starting a new conversation; an existing conversation is reached via `/dashboard/messages`, not this button).

- [ ] **Step 3: Verify in the browser**

With `bun run dev` running:
1. Sign in as a Free-tier contractor, navigate to another contractor's profile page. Confirm "Upgrade to message contractors" shows instead of "Message," linking to `/pricing`.
2. Sign in as the Task 5/8 test contractor on `'pro'`, navigate to a contractor's profile. Confirm the real "Message" button shows and works (creates/opens a conversation as before).
3. Confirm profile pages still load correctly for signed-out visitors (no regression from the RPC switch) — trades list renders, no console errors.

Expected: all 3 behaviors match.

- [ ] **Step 4: Commit**

```bash
git add src/routes/contractor.\$slug.tsx
git commit -m "Switch profile page to get_public_contractor_by_slug, gate Message button by tier"
```

---

### Task 12: Full end-to-end verification and tracking doc updates

**Files:**
- Modify: `docs/FLOWS.md`
- Modify: `TODO.md`
- Modify: `docs/HANDOFF.md`

**Interfaces:**
- Consumes: every task above, fully deployed and migrated.

- [ ] **Step 1: Confirm all migrations, secrets, and deploys are live**

Ask the user to confirm: all 4 migrations applied (`supabase db push`), all 3 functions deployed, `STRIPE_SECRET_KEY`/`STRIPE_WEBHOOK_SECRET` secrets set, the Stripe test-mode webhook endpoint registered. Report status `NEEDS_CONTEXT` and wait if any of this is unconfirmed.

- [ ] **Step 2: Real end-to-end browser walkthrough**

With `bun run dev` running (or the deployed preview, whichever the user prefers), walk through as a genuinely fresh test contractor (not reusing any hostile-client test account, for a clean real-usage pass):

1. Sign up, complete a contractor profile.
2. Confirm `/contractors` shows the "Upgrade to browse" prompt (Free tier).
3. Confirm a contractor's profile page shows "Upgrade to message contractors" instead of "Message."
4. Go to `/pricing`, click "Upgrade to Pro," complete Stripe test-mode checkout with card `4242 4242 4242 4242`, any future expiry, any CVC.
5. Land back on `/dashboard?checkout=success`. Confirm the dashboard's Membership card still shows the tier from *before* the webhook fires (it takes a moment) — then refresh and confirm it now shows `PRO` (the webhook, not the redirect, changed it).
6. Confirm `/contractors` now shows real search results, filters work.
7. Confirm the same contractor's profile page (from another account, or open in an incognito window while still able to view it as a different signed-in contractor) now shows a working "Message" button, and messaging works end-to-end (reuses the existing messaging feature, unmodified).
8. From the dashboard, click "Manage membership," confirm the real Stripe Billing Portal opens, cancel the subscription there.
9. Confirm (may need a moment for the webhook, or trigger via Stripe CLI/dashboard if testing locally without a public webhook URL) the dashboard tier reverts to `FREE` and `/contractors` reverts to the upgrade prompt.

Expected: all 9 steps behave as described, no console errors, no unexpected raw error toasts anywhere in the flow.

- [ ] **Step 3: Update `docs/FLOWS.md`**

Find the directory-access and messaging-initiation rows (previously marked with `❌` pending memberships, per the spec's "What this is" section referencing FLOWS.md §4 and §6) and mark them `✅`, with a one-line note that browsing/search and conversation-initiation are Pro/Elite-gated, replying is open to all tiers, and individual profile pages remain public. Add Stripe memberships (checkout, portal, webhook) as a new `✅` entry if the catalog doesn't already have a placeholder row for it.

- [ ] **Step 4: Update `TODO.md` and `docs/HANDOFF.md`**

Move the Stripe memberships entry from "In progress" to done in both files, matching this project's established phrasing from the AI-check and messaging sub-projects (branch name, merge status once merged, one-line summary of what shipped: tiers, directory gate, messaging gate, checkout/portal/webhook).

- [ ] **Step 5: Commit**

```bash
git add docs/FLOWS.md TODO.md docs/HANDOFF.md
git commit -m "Update tracking docs: Stripe memberships shipped"
```
