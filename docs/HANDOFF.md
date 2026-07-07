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
- **Verification document upload** — `src/routes/_authenticated/dashboard/verification.tsx` (6 upload slots incl. workers'-comp exemption, submit-for-review) — shipped 2026-07-07, see `docs/specs/2026-07-07-verification-documents.md` and `docs/superpowers/plans/2026-07-07-verification-documents.md`. This is sub-project 1 of 3 (upload → AI first-pass → admin panel) — a contractor can now submit for review, but nothing in the app can yet move them to `verified`/`rejected` (no admin UI exists).
- Public profile — `src/routes/contractor.$slug.tsx` (gates contact behind sign-in; contact reveal itself waits on messaging).
- **Directory + search** — `src/routes/contractors.tsx` (trade/city filters, name search, sort, pagination, mobile sheet) — shipped 2026-07-06/07, see `docs/superpowers/plans/2026-07-06-directory-search.md`.

**Stubs (placeholder pages only):** `feed.tsx`, `referrals.tsx`, `pricing.tsx`.

**In progress:** Nothing currently in progress — verification sub-project 1 (document upload) is done; sub-projects 2 (AI first-pass check) and 3 (admin panel) haven't started, no specs written yet. No admin UI exists anywhere in the app.

**Existing DB** (in `supabase/migrations/`, 16 files as of 2026-07-07): `profiles`, `user_roles` (+ `has_role()`), `trades` (45 seeded), `contractor_profiles`, `contractor_trades`, `contractor_profiles_public` (view), `cities` (100 CA cities seeded), `search_contractors` RPC, `verification_documents` (+ `submit_for_verification()` RPC). Storage buckets `logos` (public) and `verification-docs` (private, now also accepts `text/plain` for the exemption declaration) are created via migration with real size/MIME enforcement. The 3 original security holes are fixed — see `docs/specs/2026-07-06-eject-completion-and-security-fixes.md` — plus 4 more real bugs found via browser testing and fixed 2026-07-07 (see `docs/specs/2026-07-07-dashboard-and-header-bugfixes.md`), plus 2 more found while building verification (a Postgres GUC-placeholder bug that broke all `contractor_profiles` writes on affected pooled connections, and a filename-display bug — both fixed same-day, see the verification spec/plan), plus 3 more unrelated pre-existing app-wide bugs found and fixed during a full pre-merge regression pass: `<Toaster/>` was never mounted (every toast was silently a no-op), the header's sign-out button never navigated anywhere (a protected page's content kept rendering after sign-out), and the auth form's missing `autoComplete` attributes let rapid field-fills silently revert to empty (a real, reproducible signup no-op, fixed and re-verified). Full regression results: `docs/TEST-SHEET-2026-07-07.md` (59/59 checks, one open design question deferred to sub-project 3).

---

## 🟢 The 3 critical security holes — FIXED (2026-07-06)

Were exploitable from the browser console. Original detail in `BUILDCONNECT-ANALYSIS.md §7` (also marked fixed there); what was actually done + how it was verified is in `docs/specs/2026-07-06-eject-completion-and-security-fixes.md`.

1. **Anyone can self-register as `admin`** — fixed: `handle_new_user()` now whitelists non-privileged roles; anything else (including `admin`) maps to `contractor`.
2. **Contractors can self-grant `verified` / `elite` / `featured`** — fixed: a trigger blocks any non-admin/non-service-role change to those 3 columns, on insert and update.
3. **Any signed-up user can bulk-read every contractor's phone/email/license** — fixed: `authenticated` no longer has column-level SELECT on those fields at all; the owner reads their own via a dedicated function. No controlled reveal path for *other* users exists yet — that's messaging, still Week 2.

---

## Current status & next tasks

**`TODO.md` is the live status tracker — check it for what's done, in progress, and next.** This file (HANDOFF.md) is for session-continuity context (who/what/why), not task status — don't maintain a second copy of it here.

As of 2026-07-07: eject, the 3 critical security fixes, directory + search, and verification document upload (sub-project 1 of 3) are all **done**. 4 real bugs found via live browser testing were fixed earlier (header auth state, a null-profile crash, logo upload, dashboard save); building and full-regression-testing verification surfaced 5 more, all fixed same-day — a Postgres GUC-placeholder bug that broke all `contractor_profiles` writes on affected pooled connections, a filename-display bug in the upload page, `<Toaster/>` never being mounted (every toast anywhere in the app was a silent no-op), the header's sign-out button never navigating away (stale protected content after sign-out), and missing `autoComplete` attributes on the auth form causing a rare but real silent signup no-op. A full 59-check pre-merge regression pass (`docs/TEST-SHEET-2026-07-07.md`) covering every implemented flow + edge cases found no further bugs, no PII leaks, and one open design question deferred to sub-project 3 (silent document replacement while a submission is `pending`). Branch `feature/verification-documents` is done, reviewed, and fully regression-tested — not yet merged to `master`. **Verification sub-projects 2 (AI first-pass check) and 3 (admin panel — the first admin UI in the app) haven't started — no specs written yet.** Remaining work follows the Week 1 → Week 2 scope in `docs/V1-DECISIONS-AND-SCOPE.md` — see `TODO.md` for the current breakdown.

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
