# Spec — Finish Lovable eject (Task 1) + fix the 3 critical security holes (Task 2)

**Branch:** `master` (base: `master`) — no separate feature branch requested; committing directly per current convention.
**Date:** 2026-07-06
**Refs:** `docs/HANDOFF.md` (Task 1 / Task 2), `docs/V1-DECISIONS-AND-SCOPE.md`, `docs/BUILDCONNECT-ANALYSIS.md §7`

## Context

Repo hosting is already off Lovable (own GitHub repo). `.env` now points at a fresh Supabase project (`vvrctvncvwpuxvsehkqq`) created under the user's own Supabase account (CLI confirms `ACTIVE_HEALTHY`, org-owned, not Lovable-provisioned). What's left of "eject" is code-level: the app still calls out to Lovable's cloud auth service at runtime for Google sign-in, and the new Supabase project is empty (no migrations run, no storage buckets). The 3 critical RLS/trigger security holes from `BUILDCONNECT-ANALYSIS.md §7` are also still live in the migration files and have never been applied anywhere with a fix.

## Scope

**In scope:**
1. Replace the Lovable auth wrapper with native Supabase Google OAuth.
2. Remove `.lovable/` and the `@lovable.dev/cloud-auth-js` runtime dependency.
3. Standardize on bun (delete `package-lock.json`; already decided).
4. Add `.gitignore` entry for `supabase/.temp/` (local CLI cache, untracked, was about to become clutter).
5. New migration: recreate storage buckets `logos` (public) and `verification-docs` (private) with server-side size/MIME enforcement — currently created out-of-band with zero enforcement.
6. New migration: fix the 3 critical holes (self-admin signup, self-granted verified/tier/featured, bulk PII read).
7. Link Supabase CLI to the new project; apply migrations.
8. Test as signed-out / contractor / (attempted) admin — confirm each hole is closed via direct API calls, not just the UI.

**Out of scope (explicit, with reasoning):**
- **`@lovable.dev/vite-tanstack-config` and its transitive packages** (`mcp-js`, `vite-plugin-dev-server-bridge`, `vite-plugin-hmr-gate` in `bunfig.toml`'s install-age exclude list) — this is a *build-time* dev-tooling wrapper (bundles `tanstackStart`, `viteReact`, `tailwindcss`, nitro, etc.), not a runtime dependency on Lovable's cloud service. HANDOFF's Task 1 only calls out the *auth* wrapper by name. Swapping this out would mean hand-reconstructing several vite plugins with no security or ejection benefit — real risk, no payoff. Leaving it in place.
- **`projects` storage bucket** — mentioned in HANDOFF/V1-DECISIONS as something to recreate, but nothing in the codebase references it yet (no `project_media` table, no upload UI — portfolio is a "Week 2, if time allows" item). Creating an empty, unused bucket now is scope creep against "no half-finished implementations." Will create it when the portfolio feature is actually built.
- **Fixing the missing file-type/size validation on the `logos` upload UI** (`dashboard.tsx` `handleLogoUpload` — currently only a client-side `accept="image/*"`, trivially bypassable, no size cap) — the new bucket migration adds server-side `file_size_limit`/`allowed_mime_types`, which is the actual enforcement boundary and closes this gap without touching app code. No separate UI fix needed.

## Technical plan

### 1. Native Google OAuth (replaces `src/integrations/lovable/`)
- Delete `src/integrations/lovable/index.ts`.
- In `src/routes/auth.tsx`, replace the `lovable.auth.signInWithOAuth` call with:
  ```ts
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: window.location.origin + "/dashboard" },
  });
  ```
  Supabase's OAuth redirect flow navigates the browser away and back, so no client-side `if (result.redirected) return;` branch is needed — the whole function simplifies to firing the request and toasting on `error`.
- Remove `@lovable.dev/cloud-auth-js` from `package.json` dependencies.
- Requires: Google OAuth provider configured in the new Supabase project's Auth settings (Client ID/secret from Google Cloud Console) — **blocked on that being set up in the new project's dashboard**. Email/password auth is unaffected and testable immediately.

### 2. Remove `.lovable/`
- Delete `.lovable/plan.md`, `.lovable/project.json`.
- Leave `AGENTS.md` — per CLAUDE.md, "after eject, the Lovable constraints in AGENTS.md no longer apply," not that the file must be deleted; no need to touch it now.

### 3. Package manager
- Delete `package-lock.json`.
- Run `bun install` after the dependency removal above to regenerate `bun.lock`.

### 4. `.gitignore`
- Add `supabase/.temp/`.

### 5. Migration — storage buckets
New file `supabase/migrations/<timestamp>_storage_buckets.sql`:
```sql
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('logos', 'logos', true, 2097152, array['image/png','image/jpeg','image/webp','image/svg+xml'])
on conflict (id) do nothing;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('verification-docs', 'verification-docs', false, 10485760, array['application/pdf','image/png','image/jpeg'])
on conflict (id) do nothing;
```
`verification-docs` RLS already exists from migration 3 (owner-folder-scoped + admin). The new project has no `logos` bucket or policies yet (built fresh, not copied from the old project), so this migration also adds explicit owner-folder-scoped write policies for it — matching the `${user.id}/logo-*` path convention `dashboard.tsx` already uses — rather than relying on default/implicit behavior:
```sql
create policy "logos owner insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'logos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "logos owner update" on storage.objects for update to authenticated
  using (bucket_id = 'logos' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'logos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "logos owner delete" on storage.objects for delete to authenticated
  using (bucket_id = 'logos' and (storage.foldername(name))[1] = auth.uid()::text);
```
No SELECT policy needed — `public = true` serves objects via the public URL endpoint independent of `storage.objects` RLS.

### 6. Migration — 3 critical security fixes
New file `supabase/migrations/<timestamp>_security_fixes.sql`:

- **Fix 1 (self-admin signup):** replace `handle_new_user()`'s role assignment —
  ```sql
  INSERT INTO public.user_roles (user_id, role)
  VALUES (
    NEW.id,
    CASE WHEN (NEW.raw_user_meta_data->>'role') IN
      ('contractor','general_contractor','architect_engineer','supplier','developer','designer','homeowner')
      THEN (NEW.raw_user_meta_data->>'role')::public.app_role
      ELSE 'contractor'::public.app_role
    END
  ) ON CONFLICT DO NOTHING;
  ```
  `admin` can never come from signup metadata — granted only via a manual service-role insert into `user_roles`.

- **Fix 2 (self-granted verified/tier/featured):** drop the blanket `"Contractor owner all"` policy, replace with an owner policy whose `WITH CHECK` pins the three protected columns to their current (or default) values, plus a service-role/admin-only path for those columns. Simplest correct approach given Postgres RLS can't do column-level `WITH CHECK` diffing directly: split into (a) an owner `UPDATE`/`INSERT`/`DELETE` policy that explicitly excludes those columns via a trigger-based guard (`BEFORE UPDATE` trigger that raises if a non-admin/non-service-role caller changes `verification_status`, `membership_tier`, or `featured` and the new value differs from the old), since RLS alone can't express "this column may not change" — it can only express "this row may be written." Will implement as a `BEFORE UPDATE` trigger + keep the owner `FOR ALL` policy for everything else, since that's the standard Postgres pattern for column-level write protection under RLS.

- **Fix 3 (bulk PII read):** drop `"Contractor authenticated read" USING (true)` from migration 4 — the raw base-table policy that lets any authenticated user read every row's phone/email/license. Keep only `contractor_profiles_public` (the safe view, already `security_invoker = true`) as the authenticated read path. Owner already has full read via `"Contractor owner all"`. Admin already has full read via `"Contractor admin all"`.
  - **Consequence to flag for review:** with the raw-read policy gone, nothing currently exposes contact info to a *legitimate* signed-in visitor who should be able to see it (e.g. after connecting). HANDOFF says "reveal contact only via a controlled/rate-limited path (messaging in V1)" — that path (messaging) doesn't exist yet. Until it's built, verified contractors have no in-app way to see each other's phone/email at all (public profile page already gates contact behind sign-in per `contractor.$slug.tsx`, but post-sign-in there's now no policy granting raw column read). This is intentional and matches HANDOFF's stated fix, but it's a functional gap, not just a security tightening — flagging for the Opus review pass rather than deciding unilaterally to build a stopgap (would be scope creep).

### 7. Apply migrations
- `supabase link --project-ref vvrctvncvwpuxvsehkqq` (no secret needed, uses the CLI's existing login).
- `supabase db push` **requires the new project's database password**, which must never be typed into this chat/session (same reasoning as the earlier `.env` fix — anything typed here lands in transcript logs). The user will run `supabase db push` themselves, in their own terminal, entering the password at its interactive prompt.

### 8. Testing (per HANDOFF's "no done without a real run")
- Signed-out: directory/profile pages load, contact still gated.
- Contractor (real account): sign up via email, confirm role lands as `contractor` even if `role` is tampered with in signup metadata via direct `supabase.auth.signUp` call with `role: 'admin'` — must land as `contractor`.
- Same contractor: attempt direct `supabase.from('contractor_profiles').update({ verification_status: 'verified' })` from the browser console — must fail.
- Authenticated non-owner: attempt `supabase.from('contractor_profiles').select('phone,email,license_number')` — must fail or return nothing; `contractor_profiles_public` select must still work.
- Google sign-in: manual smoke test once OAuth credentials are configured on the new project (separately blocked, not on the critical path for the security fixes).

## Implementation notes (added post-implementation)

Two real bugs were found and fixed via the hostile-client test script (`supabase/migrations/20260706130000_fix_has_role_grant.sql`, `20260706130100_fix_authenticated_column_grant.sql`) — neither was one of the original 3 holes, both were surfaced by actually exercising the fix rather than just reading the policies:

1. `has_role()` had `EXECUTE` revoked from `authenticated` since migration `20260626070559`, but it's called directly inside RLS policies (and the new status-protection trigger) that run under the querying role's own privileges — `SECURITY DEFINER` only elevates the function's own body, not the caller's right to invoke it. Any policy check reaching `has_role()` for a non-admin threw a hard error instead of evaluating to `false`. Fixed by granting `EXECUTE` to `authenticated`.
2. The Fix-3 column revoke (`REVOKE SELECT (phone, email, ...) ... FROM authenticated`) was a no-op: column-level `REVOKE` can't narrow an existing table-level `GRANT SELECT` (from migration `20260626070540`). Confirmed by testing with a real (non-null) phone number — a second authenticated user could still read it. Fixed by revoking the table-level grant first, then re-granting only the safe column list (mirroring how `anon` was already scoped in migration `20260629032241`).

All 3 original holes plus these 2 were re-verified end-to-end via direct API calls (self-admin signup, forged verified/tier/featured via both INSERT and UPDATE, bulk PII read with real non-null data, owner's own RPC access, anon/authenticated public-view access) — script at `/tmp/claude-1000/.../scratchpad/hostile-client-test.mjs` (not committed, throwaway). Also smoke-tested `contractor.$slug.tsx` server-rendered output for a signed-out visitor — renders correctly, no crash, lock icons/copy show as expected. `dashboard.tsx`'s new RPC-based fetch was verified at the data layer (same RPC call, real data returned) but not visually confirmed in an authenticated browser session — worth a real click-through before calling Week 1 done.

Test data was created directly against the new Supabase project during testing (several `hostile-a-*`/`hostile-b-*` auth users and matching "Hostile Co" `contractor_profiles` rows). Not cleaned up — deleting `auth.users` needs the service-role key, which deliberately isn't available in this session. Clean up via the Supabase dashboard before real use.

## Open questions for the Opus review pass
1. Is the Fix-2 trigger-based column-lock approach acceptable, or is a separate `contractor_status` table (admin/service-role-only) preferred long-term? Trigger is less invasive now; table is cleaner later.
2. Fix 3 leaves no in-app way to see a connection's contact info until messaging ships — confirm that's acceptable for the interim rather than a stopgap.
