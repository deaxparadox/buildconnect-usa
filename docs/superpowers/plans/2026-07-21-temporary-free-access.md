# Temporary Free Access Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let every signed-in user, regardless of `membership_tier`, browse the contractor directory and start new conversations — Melvin's temporary "free access until we get enough clients" call, reversible once traffic justifies re-gating.

**Architecture:** Two `CONSTANT boolean` flags (one existing, one new) in the two paid-gate RPCs, flipped/added to `false`; two matching client-side conditionals in the pages that currently short-circuit before calling those RPCs. No schema, Stripe, or webhook changes.

**Tech Stack:** Supabase Postgres (plpgsql RPCs, forward-only migrations), TanStack Start/React 19, TypeScript, bun.

## Global Constraints

- Must not touch Stripe, `sync_membership_from_stripe`, `/pricing`, checkout, or the `membership_tier` column/webhook in any way.
- Must not remove the `auth.uid() is null` signed-out guard from either RPC — only the tier-check branch is disabled.
- Both new `CONSTANT boolean` flags must default `false` (open) but be flip-back-able to `true` (re-gated) with no other code change.
- Must not edit the original migrations (`20260710100100_directory_gate.sql`, `20260710100200_messaging_gate.sql`) directly — new forward migration only.
- No changes to tier badge display anywhere (`contractor.$slug.tsx`'s `c.membership_tier` badge, `admin/users.tsx`'s tier `<select>`) — those reflect the real stored tier and are unrelated to enforcement.
- Migrations are human-run (`supabase db push`) — never self-applied by an implementer or reviewer subagent.

---

### Task 1: Forward migration — flip/add the two paid-gate flags

**Files:**
- Create: `supabase/migrations/20260721100100_temporary_free_access.sql`
- Reference (read-only, do not edit): `supabase/migrations/20260710100100_directory_gate.sql`, `supabase/migrations/20260710100200_messaging_gate.sql`

**Interfaces:**
- Consumes: nothing from earlier tasks (this is Task 1).
- Produces: `public.search_contractors(...)` and `public.get_or_create_conversation(other_user_id uuid)` — same signatures as before this migration; Task 2's frontend code calls both by these exact names/signatures, unchanged from what already exists in the codebase today.

- [ ] **Step 1: Read both reference migrations in full**

Read `supabase/migrations/20260710100100_directory_gate.sql` and `supabase/migrations/20260710100200_messaging_gate.sql` end to end. You will `create or replace` both functions defined in them (`search_contractors`, `get_or_create_conversation`) with a one-line behavioral change each. Every other line must stay byte-identical — comments, guard order, race-safety logic, everything.

- [ ] **Step 2: Write the new migration file**

Create `supabase/migrations/20260721100100_temporary_free_access.sql` with exactly this content:

```sql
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

  -- No existing conversation: this call would CREATE one, i.e. initiate.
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
```

Note: `search_contractors` gained one line not present in the 2026-07-10 original — an unconditional `IF auth.uid() IS NULL THEN RAISE EXCEPTION 'must be signed in to browse the directory'; END IF;` right after the (now-dead-when-flag-is-false) paid-only block. The original relied on the paid-only block's own `auth.uid() IS NULL` check to reject signed-out callers; with `directory_paid_only := false` that block never runs, so without this line a signed-out caller would fall through to the query with `auth.uid()` simply not used in the WHERE clause — signed-out browsing was never intended (per the spec's Non-Goals: "signed-out users still can't browse") and must stay blocked regardless of the flag.

- [ ] **Step 2b: Verify byte-for-byte diff against both originals**

Run:
```bash
diff <(sed -n '/CREATE OR REPLACE FUNCTION public.search_contractors/,/^\$\$;/p' supabase/migrations/20260710100100_directory_gate.sql) \
     <(sed -n '/CREATE OR REPLACE FUNCTION public.search_contractors/,/^\$\$;/p' supabase/migrations/20260721100100_temporary_free_access.sql)
```
Expected: only the `directory_paid_only` line differs (value `true`→`false`, comment changed), plus the new standalone `IF auth.uid() IS NULL...` line described in Step 2. Do the same comparison for `get_or_create_conversation` against `20260710100200_messaging_gate.sql`: expected diff is only the added `messaging_paid_only` declaration, the new `IF messaging_paid_only THEN ... END IF;` wrapper around the existing tier-check body, and the comment change. If any other line differs, fix the new file to match — do not carry an accidental change into the paid-gate logic.

- [ ] **Step 3: Commit**

```bash
git add supabase/migrations/20260721100100_temporary_free_access.sql
git commit -m "feat: temporary free access to directory browse and new conversations"
```

- [ ] **Step 4: STOP — tell the human the migration is written and committed, and ask them to run `supabase db push`.** Do not run it yourself. Do not proceed to Task 2 until they confirm it's applied — Task 2's frontend changes are safe to write regardless (they only affect what the client sends/shows, not correctness of the migration), but Task 3 (live verification) cannot start without this migration live.

---

### Task 2: Frontend — drop the two client-side tier gates

**Files:**
- Modify: `src/routes/contractors.tsx:411-421`
- Modify: `src/routes/contractor.$slug.tsx:1-13` (imports), `src/routes/contractor.$slug.tsx:90` (hook call), `src/routes/contractor.$slug.tsx:208-227` (render branch)

**Interfaces:**
- Consumes: `public.search_contractors(...)` and `public.get_or_create_conversation(other_user_id uuid)` from Task 1 — same names/signatures as already called in both files today; this task does not change either RPC call site's arguments.
- Produces: nothing new consumed by a later task — Task 3 is live verification only.

- [ ] **Step 1: `src/routes/contractors.tsx` — drop the tier check from `canBrowse`**

Current code (lines 411-421):
```tsx
function DirectoryPage() {
  const search = Route.useSearch();
  const { user, loading: authLoading } = useAuth();
  const { tier, isLoading: loadingTier } = useOwnMembershipTier();
  const { data: cities } = useCities();
  const { data: trades } = useTrades();
  // Auth resolves asynchronously after first paint (useAuth starts at
  // user=null/loading=true), and useOwnMembershipTier reports isLoading:false
  // whenever userId is still undefined -- so tier-loading alone isn't a
  // reliable "we know the real state" signal on first mount. Fold both into
  // one flag so we never render the sign-in/upgrade prompt before auth is
  // actually known.
  const stillResolving = authLoading || loadingTier;
  const canBrowse = !!user && !stillResolving && tier !== "free" && tier !== null;
```

Replace with:
```tsx
function DirectoryPage() {
  const search = Route.useSearch();
  const { user, loading: authLoading } = useAuth();
  const { isLoading: loadingTier } = useOwnMembershipTier();
  const { data: cities } = useCities();
  const { data: trades } = useTrades();
  // Auth resolves asynchronously after first paint (useAuth starts at
  // user=null/loading=true), and useOwnMembershipTier reports isLoading:false
  // whenever userId is still undefined -- so tier-loading alone isn't a
  // reliable "we know the real state" signal on first mount. Fold both into
  // one flag so we never render the sign-in prompt before auth is
  // actually known.
  const stillResolving = authLoading || loadingTier;
  const canBrowse = !!user && !stillResolving;
```

Note: `tier` is dropped from the destructure (no longer read anywhere in this file) but `isLoading: loadingTier` is kept — `stillResolving` still depends on it, and `stillResolving` still gates the render branch two lines below (`{!stillResolving && !canBrowse ? <UpgradePrompt .../> : ...}`, unchanged). Do not remove the `useOwnMembershipTier()` call itself.

- [ ] **Step 2: `src/routes/contractor.$slug.tsx` — remove the Upgrade-to-message branch**

Current code (lines 208-227):
```tsx
              {authLoading ? (
                // useAuth's getSession() call hasn't resolved yet -- render
                // nothing rather than flash the signed-out "Sign in to see
                // phone & email" prompt at an already-authenticated visitor.
                null
              ) : user ? (
                user.id === c.user_id ? (
                  <li className="text-muted-foreground">This is your own profile.</li>
                ) : loadingTier ? (
                  // useOwnMembershipTier's query is still in flight -- render
                  // nothing rather than flash the "Upgrade" prompt at a
                  // Pro/Elite user before we actually know their tier.
                  null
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

Replace with:
```tsx
              {authLoading ? (
                // useAuth's getSession() call hasn't resolved yet -- render
                // nothing rather than flash the signed-out "Sign in to see
                // phone & email" prompt at an already-authenticated visitor.
                null
              ) : user ? (
                user.id === c.user_id ? (
                  <li className="text-muted-foreground">This is your own profile.</li>
                ) : (
                  <li>
                    <Button size="sm" onClick={() => handleMessage()} disabled={messaging}>
                      {messaging && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Message
                    </Button>
                  </li>
                )
              ) : (
```

- [ ] **Step 3: `src/routes/contractor.$slug.tsx` — remove the now-fully-unused `useOwnMembershipTier` hook call and import**

After Step 2, `myTier` and `loadingTier` (the two names destructured from `useOwnMembershipTier()` in this file) have no remaining references anywhere in `contractor.$slug.tsx` — confirm with:
```bash
grep -n "myTier\|loadingTier\|useOwnMembershipTier" src/routes/contractor.\$slug.tsx
```
Expected: zero matches after this step. To get there:

Remove this line (currently line 90):
```tsx
  const { tier: myTier, isLoading: loadingTier } = useOwnMembershipTier();
```

Remove this import (currently line 12):
```tsx
import { useOwnMembershipTier } from "@/hooks/use-own-membership-tier";
```

Do not touch the tier *badge* elsewhere in this file (`c.membership_tier !== "free"` around line 141) — that reads the profile-being-viewed's own stored tier from the query result, a completely different value from the viewer's own tier that `useOwnMembershipTier()` provided. It is unrelated to this change and must be left exactly as-is.

- [ ] **Step 4: Type-check**

Run: `bunx tsc --noEmit`
Expected: no new errors. If either file shows an "unused variable" or "unused import" error, it means Step 1 or Step 3 left a stray reference — re-check the grep in Step 3 and the destructure in Step 1.

- [ ] **Step 5: Confirm no route-tree regeneration needed**

This task adds no new route files, so `src/routeTree.gen.ts` should be untouched. Confirm:
```bash
git status --short src/routeTree.gen.ts
```
Expected: no output (clean). If it shows as modified, investigate why before committing — it should not be affected by this task.

- [ ] **Step 6: Commit**

```bash
git add src/routes/contractors.tsx src/routes/contractor.\$slug.tsx
git commit -m "feat: remove client-side tier gates for directory browse and messaging"
```

---

### Task 3: Live verification (human-gated)

This task has no code changes — it confirms Tasks 1 and 2 work together against the real database.

- [ ] **Step 1: Confirm the migration is live**

Ask the human: "Is `20260721100100_temporary_free_access.sql` pushed (`supabase db push` run and succeeded)?" Do not proceed with any RPC-hitting test until confirmed.

- [ ] **Step 2: Confirm which test accounts to use**

This project has many pre-existing throwaway test contractor accounts from earlier sub-projects this session, with varying membership tiers (some were manually bumped to Pro/Elite during admin-user-management testing). Ask the human: "Which existing account should I use as the Free-tier test account, and which as the Pro/Elite test account? Or should I create fresh ones?" Do not assume any specific existing account is still on the Free tier — confirm live via `admin/users` or a direct query if there's any doubt.

- [ ] **Step 3: Signed-out rejection (regression check, both RPCs)**

Using a hostile client with no `Authorization` header (or no session in a real incognito browser tab), call both `search_contractors` and `get_or_create_conversation`. Expected: both still reject with their respective "must be signed in..." messages — this must be unchanged from before this branch.

- [ ] **Step 4: Free-tier account can now browse**

Sign in as the confirmed Free-tier test account, visit `/contractors`. Expected: real search results render (not `UpgradePrompt`). Confirm the network call to `search_contractors` succeeds with no error.

- [ ] **Step 5: Free-tier account can start a NEW conversation**

As the same Free-tier account, visit a contractor's `/contractor/$slug` page for someone they have never messaged before. Expected: a working "Message" button is visible (not "Upgrade to message contractors"); clicking it opens a real conversation thread with no error toast.

- [ ] **Step 6: Pro/Elite account unaffected**

Sign in as the confirmed Pro/Elite test account, repeat Steps 4 and 5. Expected: identical behavior to before this branch — directory browses fine, messaging works fine (this was already true; confirms no regression).

- [ ] **Step 7: Tier badges still show real stored tier**

Visit the Pro/Elite test contractor's public `/contractor/$slug` page as any signed-in user — confirm the tier badge (e.g. "PRO") still renders next to their name. Separately, as an admin, visit `/admin/users` and confirm the same contractor's row still shows their real tier in the `<select>`. Both confirm Task 1/2's changes did not touch tier *storage* or *display*, only *enforcement*.

- [ ] **Step 8: Report result to the human** — pass/fail on each of Steps 3-7, plus confirmation the migration and both commits are in place before this branch is considered done.
