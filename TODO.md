# TODO — BuildConnect USA

Live status tracker. Update this as work lands — it's the single source of truth for **what's done, in progress, and next**.

- For *why* something is scoped the way it is, see `docs/V1-DECISIONS-AND-SCOPE.md` (the live plan).
- For session-continuity context (who/what/roles), see `docs/HANDOFF.md`.
- For implementation detail on completed work, see `docs/specs/`.

---

## Done

- [x] **Eject from Lovable** — native Google OAuth (`supabase.auth.signInWithOAuth`), removed `.lovable/` + `@lovable.dev/cloud-auth-js`, pointed at Atul's own Supabase project, standardized on bun. (2026-07-06)
- [x] **Security fixes (the 3 critical holes)** — self-admin signup, self-granted verified/tier/featured, bulk PII read. Verified end-to-end via hostile-client API testing. (2026-07-06, `docs/specs/2026-07-06-eject-completion-and-security-fixes.md`)

## In progress

_(none)_

## Todo — Week 1 (per V1-DECISIONS-AND-SCOPE.md)

- [ ] Directory + search (California cities): filters by trade/city, verified-first ranking
- [ ] Company profile polish (cover photo, cleanup)
- [ ] Verification: doc upload (license + responsible-person ID) → AI first-pass check → admin panel → Verified badge

## Todo — Week 2

- [ ] Stripe memberships (Free/Pro/Elite) gating access/messaging/directory visibility
- [ ] Realtime messaging (also the intended controlled path for contact reveal, per the security fix)
- [ ] Reviews (verified-connection only)
- [ ] Basic portfolio (project photos) if time allows
- [ ] Polish + deploy to production; test as each role

## Carried-over items (small, not blocking)

- [ ] Click through `dashboard.tsx`'s new RPC-based own-profile fetch in a real authenticated browser session (verified at the data layer only so far)
- [ ] Configure Google OAuth provider (Client ID/secret) in the new Supabase project's Auth settings — email/password auth works now regardless
- [ ] Clean up hostile-client test data (`hostile-a-*`/`hostile-b-*` users + profiles) on the new Supabase project
- [ ] Rotate the GitHub PAT embedded in the git remote URL
- [ ] Shut down the old Lovable-provisioned Supabase project (`hmgcurjgghaaqncgzdgn`) once the new one is confirmed solid
- [ ] Decide Resend setup for real production email (currently borrowing another client's Resend account for dev/testing only — see `docs/V1-DECISIONS-AND-SCOPE.md` Day-1 setup)
