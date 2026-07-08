# TODO — BuildConnect USA

Live status tracker. Update this as work lands — it's the single source of truth for **what's done, in progress, and next**.

- For *why* something is scoped the way it is, see `docs/V1-DECISIONS-AND-SCOPE.md` (the live plan).
- For session-continuity context (who/what/roles), see `docs/HANDOFF.md`.
- For implementation detail on completed work, see `docs/specs/`.
- For the full flow-by-flow catalog (every user journey, implemented or not, and what to click through to verify it), see `docs/FLOWS.md`.

---

## Done

- [x] **Eject from Lovable** — native Google OAuth (`supabase.auth.signInWithOAuth`), removed `.lovable/` + `@lovable.dev/cloud-auth-js`, pointed at Atul's own Supabase project, standardized on bun. (2026-07-06)
- [x] **Security fixes (the 3 critical holes)** — self-admin signup, self-granted verified/tier/featured, bulk PII read. Verified end-to-end via hostile-client API testing. (2026-07-06, `docs/specs/2026-07-06-eject-completion-and-security-fixes.md`)
- [x] **Directory + search** — trade multi-select, normalized city filter, company-name search, featured-verified-first sort, numbered pagination. (2026-07-06, `docs/superpowers/plans/2026-07-06-directory-search.md`)
- [x] **4 confirmed bugs from browser testing** — header never checked auth state (always showed signed-out nav), `get_own_contractor_profile()`'s all-null-row response crashed the trades query for brand-new users, logo upload failed (`upsert:true` needs `SELECT` on `storage.objects`, never granted), dashboard save failed (`.upsert()`'s `ON CONFLICT DO UPDATE` needs `SELECT` on PII columns, correctly revoked). All root-caused via direct reproduction and fixed without reopening the PII security fix. (2026-07-07, `docs/specs/2026-07-07-dashboard-and-header-bugfixes.md`)
- [x] **Verification document upload** (sub-project 1 of 3: upload → AI first-pass → admin panel) — `verification_documents` table, `submit_for_verification()` RPC with a narrow owner-initiated `pending`-transition exception carved into the existing status-protection trigger, `dashboard.tsx` moved to `dashboard/index.tsx` with a new status card, and `dashboard/verification.tsx` (6 upload slots incl. the workers'-comp exemption path). On branch `feature/verification-documents`. (2026-07-07, `docs/specs/2026-07-07-verification-documents.md`, `docs/superpowers/plans/2026-07-07-verification-documents.md`). Built via subagent-driven-development; found and root-caused 2 real bugs along the way: a Postgres GUC-placeholder bug that broke ALL `contractor_profiles` writes on any pooled connection that had run the new RPC once (fixed same-day, new migration, never touched the applied one), and a filename-display bug in the upload page (fixed + re-verified). Also found and fixed an unrelated, pre-existing, app-wide bug while browser-testing: `<Toaster/>` was defined but never mounted, so every `toast.success()`/`toast.error()` call in the whole app was a silent no-op. Full hostile-client + real-browser E2E verification passed; sub-projects 2 (AI check) and 3 (admin panel) come next, each needing their own spec.

## In progress

_(none — see Todo below for what's next)_

## 🔴 Blocking bugs — fix next, before further feature work

_(none)_

## Todo — Week 1 (per V1-DECISIONS-AND-SCOPE.md)

- [ ] **Verification sub-project 2: AI first-pass document check** — Edge Function reading uploaded docs, extracting license #/name/expiry, optional CA CSLB cross-check (unconfirmed feasibility, not a settled requirement). No spec written yet.
- [ ] **Verification sub-project 3: admin review panel** — the first admin UI in the app (review queue, approve/reject, which is what actually sets `verification_status` to `verified`/`rejected`). No spec written yet. Two design questions found during sub-project 1's testing that need a decision when this is built:
  1. **Hard requirement (final whole-branch review):** the owner has legitimate full CRUD on their own `verification_documents` rows (correct per RLS), and `submit_for_verification()` only checks row *existence* per required `doc_type`, never that a real file was actually uploaded — a row with `file_path: ''` satisfies it. Acceptable for sub-project 1 (only reaches `pending`, never `verified`), but the admin panel MUST verify each `file_path` actually resolves to a real, readable object in the `verification-docs` storage bucket before approving — never trust row presence alone.
  2. **Design question (full regression test, 2026-07-07):** a contractor can silently replace any uploaded document — including required ones — while their submission is `pending` under active admin review, with no signal anywhere (no timestamp, no flag) for an admin to detect a mid-review swap. Not a security hole (RLS stays owner-scoped correctly; no privilege escalation), but a review-integrity gap. Needs a decision: block replace while `pending`, add a "modified since submission" indicator/timestamp, or accept as-is since the admin always reviews current state.
- [ ] Company profile polish (cover photo, cleanup)

## Todo — Week 2

- [ ] Stripe memberships (Free/Pro/Elite) gating access/messaging/directory visibility
- [ ] Realtime messaging (also the intended controlled path for contact reveal, per the security fix)
- [ ] Reviews (verified-connection only)
- [ ] Basic portfolio (project photos) if time allows
- [ ] Polish + deploy to production; test as each role

## Carried-over items (small, not blocking)

- [x] `dashboard.tsx`'s own-profile fetch — confirmed working in a real authenticated browser session (2026-07-06, during directory-search Task 10). The save path is now also fixed (2026-07-07) and verified via direct script (insert + update paths both succeed, data persists) — a real browser click-through of the Save button specifically is still worth doing to fully close this out.
- [ ] Configure Google OAuth provider (Client ID/secret) in the new Supabase project's Auth settings — email/password auth works now regardless
- [ ] Clean up hostile-client test data (`hostile-a-*`/`hostile-b-*` users + profiles) on the new Supabase project
- [ ] Clean up throwaway test contractor accounts/profiles created during directory-search Tasks 10 and 12 (`task10-city-combobox-test@…`, `task12-e2e-test@…`, plus their `contractor_profiles` rows and the `city-fk-test-*`/`plain-test-co-*` rows from Tasks 8–11) on the new Supabase project
- [ ] Clean up throwaway test accounts/profiles + `verification_documents` rows created while building/testing verification document upload (`task3-route-verify-*`, `task4-status-card-verify-*`, `task5-verification-e2e-*`, `toast-fix-verify-*`, `task6-final-regression-*` @rahul-test-buildconnect.dev) on the new Supabase project
- [ ] Rotate the GitHub PAT embedded in the git remote URL
- [ ] Shut down the old Lovable-provisioned Supabase project (`hmgcurjgghaaqncgzdgn`) once the new one is confirmed solid
- [ ] Decide Resend setup for real production email (currently borrowing another client's Resend account for dev/testing only — see `docs/V1-DECISIONS-AND-SCOPE.md` Day-1 setup)
- [ ] **Low priority:** intermittent SSR hydration-mismatch console error on `FilterBar`'s company-name `<Input>` (`/contractors`), found 2026-07-07 during directory-search Task 12 verification — `style={{}}` flagged as mismatched even though no `style` prop exists anywhere in `Input` or `FilterBar`'s code path, and it is not caused by a browser extension (reproduced in an extension-free Canary profile). Reproduction rate: 2/9 cold-navigation attempts against `bun run dev`; 0/10 against an actual running production server build (`NITRO_PRESET=node-server bun run build` + `node .output/server/index.mjs`, since `bun run preview` is currently broken post-eject — see the entry below). Root cause unconfirmed; leading theory is a Vite dev-mode timing race between SSR HTML generation and the client's unbundled ESM module fetch, not a deterministic app bug. Revisit if the reproduction rate increases or it's ever seen against a real deployed build.
- [ ] `bun run preview` is broken in this repo (unrelated to directory-search) — fails with `Error [ERR_MODULE_NOT_FOUND]: .../dist/server/server.js`, found 2026-07-07 while investigating the hydration-mismatch item above. Cause: `@lovable.dev/vite-tanstack-config` only points nitro's build output at `dist/server`/`dist/client` (the paths TanStack Start's preview plugin expects) when running inside the Lovable sandbox (`isSandbox`); post-eject, `isSandbox` is false, so builds use nitro's own default `.output/` layout with the `cloudflare-module` preset instead, which `vite preview` can't find. Needs a decision (e.g. explicit `nitro: { preset: ... }` + matching `output` paths in `vite.config.ts`, or a documented alternative local-preview command) — not fixed here since it touches the shared, "do not edit manually" Lovable config and is out of this task's scope.
- [ ] **Investigate:** possible save-persistence race on `/dashboard`'s profile form, found 2026-07-08 during admin-panel end-to-end browser testing — clicking "Save profile" showed a success toast, but an immediate reload sometimes showed the edited fields reverted to their pre-save values; a second attempt with a ~1s pause before reload persisted correctly. Not confirmed as a real bug (could be test-automation timing, not reproduced deliberately) — needs a few more attempts, ideally by a human clicking through normally, before treating as root-caused.
- [ ] **Low priority:** accessibility gaps found 2026-07-08 during admin-panel browser testing — verification/profile form inputs (`/dashboard`, `/dashboard/verification`) lack `htmlFor`/`aria-label` associations between `<label>` and `<input>`, and the admin review page's inline "Reason for rejection" textarea + confirm button (`/admin/verification/$contractorId`) aren't picked up correctly by an accessibility-tree snapshot despite rendering correctly visually. Not functional bugs, worth a dedicated a11y polish pass.
- [ ] **Low priority:** a company-name directory search with a trailing space (e.g. `"QA "`) returned zero results where the same query without the trailing space matched correctly — found 2026-07-07 during full-regression directory-search testing, reproduced once, not chased further. Worth a quick look (likely needs a `.trim()` on the search input or query param) if it turns out to affect real users.
- [ ] Clean up throwaway test accounts/profiles from the full pre-merge regression pass (2026-07-07): `fullflow-test-*`, `signout-fix-verify-*`, `authedge-dup-*`, `autocomplete-fix-verify-*`, `profile-edge-*`, `qa-search-01` through `qa-search-24`, `verif-edge-*` @rahul-test-buildconnect.dev, plus their `contractor_profiles`/`verification_documents` rows.
- [ ] Clean up throwaway test accounts/profiles from admin-panel testing (2026-07-08): `admin-panel-nonadmin-test@…`, `admin-e2e-approve-*`, `admin-e2e-reject-*` @rahul-test-buildconnect.dev, plus the many leftover pending test contractors visible in the admin queue from earlier sessions (Task2 Test Co, Diag Co ×2, Task 5 Test Co, Full Flow Test Construction Co, Verif Edge Test Co, Task3 Hostile C).
- [ ] **Investigate:** signup form (`/auth?mode=signup`) silently failed to fill/submit once during a full-flow regression test (2026-07-07) when a browser-automation agent interacted with the form immediately after `domcontentloaded` — Full name/Email fields ended up empty, no console error, no submission. Did not reproduce on a deliberate retry with a short settle wait. Leading theory: a hydration/input-handler-attachment timing race, not a confirmed systemic bug — needs a few more reproduction attempts (including as a real human, not just automation) before treating as a root-caused issue.
- [ ] Directory listing cards (`/contractors`) show company name/city/tagline/logo but no trade badge/tag — only the full profile page surfaces trades. Found during a full-flow regression test (2026-07-07); unclear if intentional (design choice, keep cards compact) or a gap — confirm with Melvin/design before treating as a bug.
- [ ] Clean up throwaway test accounts/profiles from the full-flow regression test and sign-out-fix verification (`fullflow-test-*`, `signout-fix-verify-*` @rahul-test-buildconnect.dev) on the new Supabase project.
