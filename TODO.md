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

## In progress

_(none)_

## 🔴 Blocking bugs — fix next, before further feature work

_(none)_

## Todo — Week 1 (per V1-DECISIONS-AND-SCOPE.md)

- [ ] Company profile polish (cover photo, cleanup)
- [ ] Verification: doc upload (license + responsible-person ID) → AI first-pass check → admin panel → Verified badge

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
- [ ] Rotate the GitHub PAT embedded in the git remote URL
- [ ] Shut down the old Lovable-provisioned Supabase project (`hmgcurjgghaaqncgzdgn`) once the new one is confirmed solid
- [ ] Decide Resend setup for real production email (currently borrowing another client's Resend account for dev/testing only — see `docs/V1-DECISIONS-AND-SCOPE.md` Day-1 setup)
- [ ] Header (`src/routes/__root.tsx`) always shows signed-out nav ("Sign in" / "Join the Network") regardless of actual auth state — pre-existing since the first commit, found 2026-07-06 during directory-search Task 12's signed-in click-through, not caused by or in scope of this branch
- [ ] **Low priority:** intermittent SSR hydration-mismatch console error on `FilterBar`'s company-name `<Input>` (`/contractors`), found 2026-07-07 during directory-search Task 12 verification — `style={{}}` flagged as mismatched even though no `style` prop exists anywhere in `Input` or `FilterBar`'s code path, and it is not caused by a browser extension (reproduced in an extension-free Canary profile). Reproduction rate: 2/9 cold-navigation attempts against `bun run dev`; 0/10 against an actual running production server build (`NITRO_PRESET=node-server bun run build` + `node .output/server/index.mjs`, since `bun run preview` is currently broken post-eject — see the entry below). Root cause unconfirmed; leading theory is a Vite dev-mode timing race between SSR HTML generation and the client's unbundled ESM module fetch, not a deterministic app bug. Revisit if the reproduction rate increases or it's ever seen against a real deployed build.
- [ ] `bun run preview` is broken in this repo (unrelated to directory-search) — fails with `Error [ERR_MODULE_NOT_FOUND]: .../dist/server/server.js`, found 2026-07-07 while investigating the hydration-mismatch item above. Cause: `@lovable.dev/vite-tanstack-config` only points nitro's build output at `dist/server`/`dist/client` (the paths TanStack Start's preview plugin expects) when running inside the Lovable sandbox (`isSandbox`); post-eject, `isSandbox` is false, so builds use nitro's own default `.output/` layout with the `cloudflare-module` preset instead, which `vite preview` can't find. Needs a decision (e.g. explicit `nitro: { preset: ... }` + matching `output` paths in `vite.config.ts`, or a documented alternative local-preview command) — not fixed here since it touches the shared, "do not edit manually" Lovable config and is out of this task's scope.
