# BuildConnect USA — Build Handoff (START HERE)

**You are picking up an approved, funded client build. Read this file first, then the docs it points to. Do not start coding until you've read them.**

- **This file** — orientation, current state, setup, conventions, review loop. For live task status (done/in progress/todo), see `TODO.md`, not this file.
- **`TODO.md`** — live status tracker. Check this for what's actually done vs. next.
- **`docs/FLOWS.md`** — every user flow in the product (implemented or not), organized for manual testing/QA. Update it in the same commit as any change that affects a flow's status.
- **`docs/V1-DECISIONS-AND-SCOPE.md`** — the LIVE PLAN. Confirmed client decisions + the exact 2-week V1 scope. This overrides the older plan docs.
- **`docs/BUILDCONNECT-ANALYSIS.md`** — full codebase analysis, especially **§7 (security)** and §4/§5 (data model + what's built vs. stub). §6/§8/§9/§10 (roadmap/opportunities/open-questions) are superseded by `V1-DECISIONS-AND-SCOPE.md` and `TODO.md` — see the warnings inline.

Background only (do not build from these — scope has since narrowed): `BUILDCONNECT-SPRINT-PLAN.md` (6wk), `BUILDCONNECT-SPRINT-PLAN-4-WEEK.md`, `FOR-MELVIN-plan-overview.md` (client-facing).

---

## Who's who / how we work

- **Client:** Melvin Guzman (Mel's Builders). **Non-technical.** He tests the *deployed* app and gives feedback — he does not read code. Communicate with him in plain English.
- **Builder:** you (this session, Sonnet). You do the implementation.
- **Reviewer/analyst:** a separate Opus session. It reviews your work for correctness, security (especially RLS), and scope. **After each milestone, package your work for that review** (see "Review loop" at the bottom).
- **Pace:** full-time (~50 hrs/wk). Target **2-week Version 1, then iterate on feedback.** No scope changes mid-V1 — new ideas go on the iteration list, not into V1.

---

## What this project is (one paragraph)

BuildConnect USA is a **verified professional network for construction** (LinkedIn + Houzz + Yelp for the trades). Pros build company profiles, get a verified trust badge (license/insurance reviewed), find each other in a directory, message each other, and pay a **membership for networking + access to other contractors**. Stack: **TanStack Start (React 19) + Vite + Supabase** (Postgres/Auth/Storage/Realtime) + **Edge Functions** for server-side (Stripe webhook, email). Built originally in Lovable; **ejected to our own Supabase + local dev** (done — see `TODO.md`).

---

## 🔑 Confirmed client decisions (do not re-litigate)

1. **Off Lovable** → our own Supabase project + local dev. Melvin approved; he won't use the Lovable editor.
2. **Launch LA/California first**, but build **national-capable** (never hard-code LA).
3. **Monetization = paid membership for networking + access to other contractors. NO leads.** There is **no lead/RFQ marketplace** — do not build one. Paid tiers gate *access, messaging, and directory visibility*.
4. **Verification** = the state-required contractor license documents **+ ID of the person responsible for the license**. Melvin wants **AI to do a first-pass check + his team to confirm ("both").** Build: AI reads/validates the docs (license #, name, expiry; cross-check vs. California data where feasible) → admin approves → badge.
5. **Reviews** = only from people they've actually worked with (verified-connection; no anonymous reviews).
6. **Stripe** = Melvin has an account; use his keys.

Full detail + rationale: `docs/V1-DECISIONS-AND-SCOPE.md`.

---

## Current state of the code

**Framework:** TanStack Start, file-based routes in `src/routes/`. `src/routes/README.md` documents the routing conventions — follow them (bare `$param`, `__root.tsx`, don't create Next.js-style folders).

**Security model:** the browser talks to Supabase Postgres **directly**. There is no API server. **RLS policies + column grants ARE the security.** Every table you create ships with RLS, and every policy must be reasoned about adversarially (assume the client is hostile and calls the API directly, bypassing your UI).

**Built & working (see `docs/FLOWS.md` for the full, per-flow breakdown — this is just a summary):**
- Landing page — `src/routes/index.tsx` (content is hardcoded).
- Auth (email; Google is coded but blocked on OAuth provider config) — `src/routes/auth.tsx`, header now correctly reflects real auth state.
- Contractor profile editor — `src/routes/_authenticated/dashboard/index.tsx` (logo upload, trades, city, license/insurance, verification status card) — save/upload bugs from the earlier security fix are now fixed (2026-07-07).
- **Verification document upload** — `src/routes/_authenticated/dashboard/verification.tsx` (6 upload slots incl. workers'-comp exemption, submit-for-review) — shipped 2026-07-07, see `docs/specs/2026-07-07-verification-documents.md` and `docs/superpowers/plans/2026-07-07-verification-documents.md`. Sub-project 1 of 3 (upload → AI first-pass → admin panel).
- **Admin verification review panel** — `src/routes/admin/route.tsx` (role-gated layout), `src/routes/admin/verification/index.tsx` (queue), `src/routes/admin/verification/$contractorId.tsx` (review detail — document preview, approve/reject, plus the AI-results panel below) — shipped 2026-07-08, see `docs/specs/2026-07-07-admin-verification-panel.md` and `docs/superpowers/plans/2026-07-07-admin-verification-panel.md`. Sub-project 3 of 3 — the first admin UI in the app. An admin can now actually approve (`verified`) or reject (`rejected`, with a required reason shown to the contractor) a pending submission.
- **AI first-pass document check** — `supabase/functions/verify-documents-ai` (the first Edge Function in the app), a trigger + Database Webhook that fires it on submission, and the AI-results panel + "Re-run AI check" button folded into the admin detail page above. Sub-project 2 of 3 — completes the full verification workflow (upload → AI check → admin panel). See `docs/specs/2026-07-08-verification-ai-check.md` and `docs/superpowers/plans/2026-07-08-verification-ai-check.md`. Built, fully browser-verified, and merged to `master` (2026-07-09).
- Public profile — `src/routes/contractor.$slug.tsx` (gates contact behind sign-in; a real "Message" button now replaces the old placeholder — see Realtime messaging below).
- **Directory + search** — `src/routes/contractors.tsx` (trade/city filters, name search, sort, pagination, mobile sheet) — shipped 2026-07-06/07, see `docs/superpowers/plans/2026-07-06-directory-search.md`.
- **Realtime messaging** — `conversations`/`messages` tables, `get_or_create_conversation()` and `get_shared_contact_info()` RPCs, `src/routes/_authenticated/dashboard/messages/index.tsx` (inbox) + `.../$conversationId.tsx` (thread — live messages, read receipts, contact-info share/reveal), plus the entry point on the public profile and a nav badge in `src/routes/__root.tsx`. Sequenced deliberately before Stripe memberships (reversed from the original Week 2 order) so the core find→message→connect loop is real and testable before payment gating layers on top. See `docs/specs/2026-07-09-messaging.md` and `docs/superpowers/plans/2026-07-09-messaging.md`. Built, fully browser-verified end to end with two real contractors, and merged to `master` (2026-07-09).
- **Stripe memberships (Free/Pro/Elite)** — real Stripe Checkout (`supabase/functions/create-checkout-session`) and Customer Portal (`create-portal-session`), a `stripe-webhook` Edge Function that re-fetches live subscription state from Stripe's API (not the event payload) before syncing via a `service_role`-only `sync_membership_from_stripe()` RPC, and the directory (§4) + conversation-initiation (§7) gates on top — Free tier can't browse/search the directory or start a new conversation, but can still reply to one already started with them, and individual profile pages stay public regardless of tier. `src/routes/pricing.tsx` (real plan cards + checkout), dashboard Membership card + "Manage membership" (portal), `contractors.tsx` (directory gate), `contractor.$slug.tsx` (Message-button gate). See `docs/specs/2026-07-10-stripe-memberships.md`. Built via subagent-driven-development (11 tasks + final integration pass + a whole-branch review round + a full real-user test-sheet pass), fully browser-verified end to end with a genuinely fresh contractor completing a real Stripe test-mode payment, and merged to `master` (2026-07-11). The whole-branch review (a final most-capable-model pass over the complete diff) caught one cross-task gap no single task's own reviewer was positioned to see: the pre-existing `get_own_contractor_profile()` RPC's `SELECT *` was shipping the two new Stripe id columns to the browser on nearly every authenticated page load; fixed by rewriting it to explicitly null those two fields by name before returning (low exploitability — identifiers, not secrets — but the spec's requirement was unconditional). Also caught the Elite pricing card promising "featured placement" that nothing actually wires up (`featured` is a separate admin-only flag, untouched by tier) — copy softened, `docs/FLOWS.md` corrected to match. A follow-up real-user test sheet (`docs/TEST-SHEET-2026-07-11-stripe-memberships.md`, 27/27 pass) then found one more real bug via actual click-through (not hostile-client scripting): a third instance of an auth-loading race already fixed twice earlier in the branch (Task 10's directory page, the Message button) — this time 4 separate spots on `/contractor/$slug` briefly showing the fully signed-out CTA to an already-signed-in visitor. Fixed with the same `authLoading` guard pattern, re-verified with render-state polling (0 flashes across 8 runs).
- **Reviews** — the final piece of the core loop (find → message → connect → **review**). A "verified connection" requires both participants to have actually exchanged at least one message (not merely that a conversation row exists — an existence-only rule would let a Pro review-bomb contractors who never replied, caught during spec review before any code was written). Star rating (1-5) + required comment, editable/deletable by the author (`submit_review()` upserts), an admin delete-only moderation backstop (`delete_review()`), average rating + full list on the public profile via the ungated `get_reviews_for_contractor()` RPC. Not gated by membership tier. See `docs/specs/2026-07-12-reviews.md`. Built via subagent-driven-development (5 tasks + a whole-branch review), fully browser-verified end to end, and merged to `master` (2026-07-14, pushed to origin). Real-browser verification during the frontend task found a genuine, deep bug: the original design's plain RLS `DELETE` policy silently affected zero rows on every delete, because Postgres requires a matching `SELECT`/`ALL` policy in addition to a `DELETE` policy for any row-filtering delete (confirmed against the official Postgres docs) — root-caused across 3 re-verification rounds, with the real architecture-level fork (add a `SELECT` policy vs. replace with an RPC) escalated to a human decision; delete was replaced with a `delete_review()` `SECURITY DEFINER` RPC, matching every other write path on this table. A full real-user test-sheet pass (`docs/TEST-SHEET-2026-07-12-reviews.md`, 27/27 pass) built a realistic 4-contractor network (2 real Stripe test-mode Pro upgrades) and exercised single-user, two-user, and multi-user scenarios — multi-reviewer average-rating math, edit/delete independence across concurrent reviews, the per-conversation-pair (not per-account) connection gate, and admin moderation with confirmed non-admin invisibility all held up correctly, with zero regressions to messaging/directory/profile-save.

- **Portfolio (project photos)** — the last actual feature gap in the core product. Title + optional description + 1-5 photos per project, up to 10 projects, managed on `/dashboard/portfolio`, displayed on the public profile's real "Projects" section, RPC-only access (`create_project()`, `delete_project()`, `delete_project_photo()`, `get_projects_for_contractor()` — zero direct grants on `projects`/`project_photos` from the start), admin delete-only moderation reusing `delete_review`'s pattern. Not gated by membership tier. See `docs/specs/2026-07-14-portfolio.md` and `docs/superpowers/plans/2026-07-14-portfolio.md`. Built via subagent-driven-development (7 tasks + a whole-branch review), fully hostile-client and real-browser (`canary:session-agent`) verified. Implemented on `feature/portfolio` — **not yet merged to `master`**, awaiting the go-ahead. An independent spec review caught a real gap before implementation (an unverified client-supplied photo URL could have bypassed the Storage bucket's own MIME/size limits) — fixed before any code was written. During implementation, a task review then caught a genuine bug in that very fix: it used `split_part()` to extract the photo's storage path, which silently truncates on a URL containing the delimiter twice, letting a crafted URL smuggle an attacker-controlled domain past the check on a decoy real path. This was a real architecture-level fork (narrow extraction fix vs. a bigger path-based redesign) escalated to a human decision rather than picked unilaterally; the narrow fix was chosen and shipped as a new forward migration, with an explicitly accepted residual limitation documented (self-only blast radius).
- **Docker (dev + prod) + Makefile + README** — `Dockerfile.dev`/`docker-compose.dev.yml` (hot reload, bind-mounted source) and `Dockerfile.prod`/`docker-compose.prod.yml` (multi-stage build → slim runtime), a `Makefile` (`dev-up`/`dev-down`/`dev-logs`, `prod-build`/`prod-up`/`prod-down`/`prod-logs`), and a project `README.md`. Resolves the previously-parked "`bun run preview` is broken" decision (see `TODO.md`): the shared, not-hand-edited Lovable Vite config defaults to a Cloudflare Workers build target, which isn't a runnable server — `Dockerfile.prod` sets `NITRO_PRESET=node-server` at build time instead, producing a real `.output/server/index.mjs`. Both images were actually built and run end-to-end during this work, not just written (2026-07-14).

**Stubs (placeholder pages only):** `feed.tsx`, `referrals.tsx`.

**In progress:** none. All Week 1 core-loop items (verification, directory, messaging), both Week 2 feature items (Stripe memberships, Reviews), and Portfolio (Week 2, "if time allows") are done and browser-verified — Portfolio is implemented on `feature/portfolio`, not yet merged.

**Existing DB** (in `supabase/migrations/`, 46 files as of 2026-07-14): `profiles`, `user_roles` (+ `has_role()`), `trades` (45 seeded), `contractor_profiles` (+ `rejection_reason`, + `stripe_customer_id`/`stripe_subscription_id`), `contractor_trades`, `contractor_profiles_public` (view, base-table access now locked down to owner/conversation-partner rows only), `cities` (100 CA cities seeded), `search_contractors` RPC (now tier-gated), `get_public_contractor_by_slug()` RPC (ungated single-row read, for individual profile pages), `verification_documents`, `submit_for_verification()`, `admin_approve_verification()`, `admin_reject_verification()`, `admin_list_verification_queue()`, `admin_get_verification_detail()`, `conversations`/`messages` (+ column-scoped grants), `get_or_create_conversation()` (tier-gated on new-conversation initiation only), `get_shared_contact_info()`, `sync_membership_from_stripe()` (`service_role`-only, no `authenticated` grant), `reviews` (zero direct grant of any kind — every access goes through an RPC), `submit_review()`, `has_exchanged_messages()` (internal helper), `get_reviews_for_contractor()` (ungated), `get_my_review_status()`, `delete_review()`, `projects`/`project_photos` (zero direct grant of any kind — every access goes through an RPC), `create_project()` (verifies each photo URL against a real, owned `storage.objects` row before trusting it), `get_projects_for_contractor()` (ungated), `delete_project()`, `delete_project_photo()`. Storage buckets `logos` (public), `verification-docs` (private, also accepts `text/plain` for the exemption declaration), and `project-photos` (public, 5MB limit) are created via migration with real size/MIME enforcement. The 3 original security holes are fixed — see `docs/specs/2026-07-06-eject-completion-and-security-fixes.md` — plus 4 more real bugs found via browser testing and fixed 2026-07-07 (see `docs/specs/2026-07-07-dashboard-and-header-bugfixes.md`), plus 2 more found while building verification sub-project 1 (a Postgres GUC-placeholder bug that broke all `contractor_profiles` writes on affected pooled connections, and a filename-display bug), plus 3 unrelated pre-existing app-wide bugs found during a full pre-merge regression pass (`<Toaster/>` never mounted, header sign-out not navigating away, missing `autoComplete` attributes causing a rare signup no-op — see `docs/TEST-SHEET-2026-07-07.md`, 59/59 checks), plus one more found building the admin panel: the route group was named `_admin`, which is TanStack Router's pathless-layout convention (no URL segment, same as `_authenticated`) — but `/admin` needed to be a real path segment, so the panel silently 404'd until a real browser test caught it (neither task's code review runs the app). Fixed by renaming the folder; the spec/plan docs were corrected too so it can't recur.

---

## 🟢 The 3 critical security holes — FIXED (2026-07-06)

Were exploitable from the browser console. Original detail in `BUILDCONNECT-ANALYSIS.md §7` (also marked fixed there); what was actually done + how it was verified is in `docs/specs/2026-07-06-eject-completion-and-security-fixes.md`.

1. **Anyone can self-register as `admin`** — fixed: `handle_new_user()` now whitelists non-privileged roles; anything else (including `admin`) maps to `contractor`.
2. **Contractors can self-grant `verified` / `elite` / `featured`** — fixed: a trigger blocks any non-admin/non-service-role change to those 3 columns, on insert and update.
3. **Any signed-up user can bulk-read every contractor's phone/email/license** — fixed: `authenticated` no longer has column-level SELECT on those fields at all; the owner reads their own via a dedicated function. The controlled reveal path for *other* users is now built: realtime messaging's `get_shared_contact_info()` RPC (see above and `docs/specs/2026-07-09-messaging.md`) exposes it only once the info's owner explicitly shares it with that specific person, never automatically — both gating conditions independently verified via hostile-client scripting and an adversarial code review before merge.

---

## Current status & next tasks

**`TODO.md` is the live status tracker — check it for what's done, in progress, and next.** This file (HANDOFF.md) is for session-continuity context (who/what/why), not task status — don't maintain a second copy of it here.

As of 2026-07-14: eject, the 3 critical security fixes, directory + search, all 3 verification sub-projects (document upload, AI first-pass check, admin review panel), realtime messaging, **Stripe memberships**, and **Reviews** are **all done, reviewed, fully browser-verified, and merged to `master`** (pushed to origin). **Portfolio** is also fully implemented and browser-verified on `feature/portfolio`, not yet merged. Docker (dev + prod) + a Makefile + a project README were also added, unrelated to any feature — see `TODO.md`. The full verification workflow (upload → AI check → admin panel) is functionally complete, the core networking loop (find a contractor → message them → optionally reveal contact info → **leave a review**) is real, live, and gated behind paid membership only where the client's monetization model requires it (directory browsing/search and starting a new conversation need Pro/Elite; replying, individual profile pages, and reviews stay open to everyone). Along the way this project has consistently found real bugs via live browser testing that code review alone missed (silent no-ops, stale UI after sign-out, a Postgres GUC-placeholder quirk, a route-naming convention mistake that 404'd the entire admin panel, a missing CORS handler that broke a browser-invoked Edge Function call, a license-number-normalization bug that reproduced the spec's own worked example, a missing `enabled` gate causing transient cold-load 401s on the messaging thread route, a directory-gate bypass where the underlying view stayed directly readable even after the RPC was gated, an auth-loading race that recurred across 2 pages and had to be fixed twice — once on `/contractors`, then again on `/contractor/$slug`'s Message button, then a follow-up real-user test pass found 4 more un-fixed spots on that same profile page before the whole page was finally covered, and most recently a plain RLS `DELETE` policy that silently affected zero rows on every delete because Postgres requires a matching `SELECT`/`ALL` policy in addition to a `DELETE` policy for any row-filtering delete — replaced with a `SECURITY DEFINER` RPC) — every one root-caused and fixed, not patched, per this project's standing convention (see `CLAUDE.md`). External security reviews, independently verified before being incorporated, caught real vulnerabilities before code was written for messaging (a column-grant gap that would have let a participant reassign a conversation to a stranger, and one that would have let a message recipient rewrite the sender's text under cover of marking it read), Stripe memberships (granting the tier-sync RPC to `authenticated`, following this codebase's usual RPC pattern, would have let any contractor self-grant Elite for free — caught before implementation, the RPC shipped `service_role`-only from the start), and Reviews (an existence-only "conversation exists" connection gate would have let a Pro review-bomb contractors who never replied — strengthened to require a genuine two-way message exchange before implementation). The same pre-implementation review pattern caught one more gap in the Portfolio spec (2026-07-14): `create_project` was originally drafted to trust a client-supplied photo URL with no verification it's a real object the caller owns in Storage — would have let a hostile client bypass the bucket's own MIME/size limits and inject arbitrary content — fixed by requiring the same `storage.objects` ownership join `admin_approve_verification` already established, before any implementation work began. Local/remote branches `feature/admin-verification-panel`, `feature/verification-documents`, `feature/messaging`, `feature/stripe-memberships`, and now `feature/reviews` are fully merged and stale — safe to delete whenever convenient (the local copies of all five are already deleted post-merge; only the remote copies remain). Remaining work follows the Week 1 → Week 2 scope in `docs/V1-DECISIONS-AND-SCOPE.md` — see `TODO.md` for the current breakdown (portfolio and polish/deploy are next).

For reference, what "eject" and "security fixes" meant (both complete now):
- **Eject:** point `.env` at Atul's own Supabase project; run migrations there; recreate storage buckets. Replace the Lovable auth wrapper (`src/integrations/lovable/index.ts`, dep `@lovable.dev/cloud-auth-js`) with native `supabase.auth.signInWithOAuth`. Remove `.lovable/`. **After ejecting, the Lovable constraints in `AGENTS.md` no longer apply** — normal git workflow from here.
- **Security fixes:** the 3 holes in `BUILDCONNECT-ANALYSIS.md §7`, applied as migrations and verified from a hostile client, not just the UI.

---

## How to run locally

```
bun install        # bun is the standard package manager here — no package-lock.json
bun run dev         # vite dev — TanStack Start
```
Requires `.env` with `VITE_SUPABASE_URL` + `VITE_SUPABASE_PUBLISHABLE_KEY` (and non-VITE equivalents for SSR). Without a valid Supabase project the client throws on first query.

Supabase CLI for migrations/functions: `supabase db push`, `supabase functions deploy`. Consider running Supabase locally (Docker) for offline dev.

---

## Working conventions

- **Fix workflow:** follow the ADR? → Spec → Implement workflow in `CLAUDE.md` (Operating rules) — that is the single source of truth. On top of it: always **test the whole flow in the browser** end-to-end as the relevant role (signed-out / free / pro / elite / admin) before marking anything done — no "done" without a real run.
- **RLS on every table**, reasoned adversarially. Never trust client input for `role`, `membership_tier`, `verification_status`, `featured` — that's the exact bug class above.
- **Secrets** (Stripe secret key, Resend key, service-role key) live ONLY in Edge Functions / server env — never in client code or `VITE_` vars.
- **National-capable, LA-focused.** No hard-coded "Los Angeles".
- **No lead marketplace.** If a task starts looking like lead-matching, stop — that's out of scope.
- Keep the app in a working, deployable state; deploy so Melvin can test.

---

## Review loop (how to hand work back to the analyst session)

After each milestone (eject, security fixes, each feature), produce a short summary for the Opus review session containing:
1. **What changed** — files + a one-line purpose each.
2. **DB/RLS** — every new table and its policies, in plain terms ("who can read/write what, and why a hostile client can't do X").
3. **How you tested it** — the exact flow you ran and as which role(s).
4. **Anything you're unsure about** — especially security decisions.

The reviewer will audit correctness, RLS/security, and scope creep, and feed fixes back. Treat a security finding as blocking.

---

## Pointers

- Live task status: `TODO.md`
- Flow-by-flow catalog (implemented + unimplemented, testing checklist): `docs/FLOWS.md`
- Live plan & decisions: `docs/V1-DECISIONS-AND-SCOPE.md`
- Analysis & security detail: `docs/BUILDCONNECT-ANALYSIS.md`
- Client-facing overview (what Melvin has): `docs/FOR-MELVIN-plan-overview.md`
- Routing rules: `src/routes/README.md`
