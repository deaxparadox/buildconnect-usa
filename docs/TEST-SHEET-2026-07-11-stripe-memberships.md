# Full End-to-End Test Sheet — 2026-07-11 (Stripe memberships, pre-merge)

Full real-user regression of the Stripe memberships feature (`feature/stripe-memberships`), executed as a genuine user would experience it in a browser — not hostile-client scripts (those already ran per-task during implementation; see `.superpowers/sdd/task-*-report.md`). Builds on `docs/TEST-SHEET-2026-07-08.md` (everything through admin verification) and the messaging feature already merged to `master` — those flows are cited as prior evidence and **not re-run** where this branch touched nothing relevant to them. What's fresh here: every Stripe-memberships flow, click by click, as real signed-out/free/pro/elite users, plus the one thing no prior task tested in a single continuous session — the full upgrade → use gated features → downgrade cycle back to back.

Status key: ✅ PASS · ❌ FAIL · ⏳ pending execution · 📋 cited from prior evidence (not re-run)

---

## A. `/pricing` page (every access level)

| # | Test | Status | Evidence |
|---|---|---|---|
| A.1 | Signed out: Free/Pro/Elite cards render, correct placeholder prices, Pro/Elite show "Sign up to upgrade" | ⏳ | |
| A.2 | Signed in, Free tier: Free card shows "Current plan" badge, Pro/Elite show real "Upgrade to X" buttons | ⏳ | |
| A.3 | Signed in, Pro tier: Pro card shows "Current plan", Elite shows "Upgrade to Elite", Free shows no upgrade button | ⏳ | |
| A.4 | Elite copy no longer claims "featured/priority placement" (whole-branch review fix, verify it actually shipped) | ⏳ | |
| A.5 | Clicking "Upgrade to Pro" as a signed-in Free user redirects to a real `checkout.stripe.com` page with the correct product/price | ⏳ | |

## B. Stripe Checkout — real payment, happy path + edge cases

| # | Test | Status | Evidence |
|---|---|---|---|
| B.1 | Complete checkout with test card `4242 4242 4242 4242` → redirected to `/dashboard?checkout=success` | ⏳ | |
| B.2 | Tier flips to `pro`/`elite` on the dashboard without requiring a manual refresh (webhook latency check) | ⏳ | |
| B.3 | Attempting checkout again for the tier you're already on — confirm the UI actually prevents it (button disabled, not just a redundant real charge) | ⏳ | |
| B.4 | Abandon/cancel a checkout session (click Stripe's own back/cancel) → lands on `/pricing?checkout=cancelled`, tier unchanged | ⏳ | |

## C. Directory gate (`/contractors`, every access level)

| # | Test | Status | Evidence |
|---|---|---|---|
| C.1 | Signed out: "Sign in to browse the directory" prompt, no filter bar, zero `search_contractors` network calls | ⏳ | |
| C.2 | Signed in, Free tier: "Upgrade to browse the directory" prompt, zero `search_contractors` calls | ⏳ | |
| C.3 | Signed in, Pro/Elite: real filter bar + results, filters/search/pagination all work | ⏳ | |
| C.4 | No visible flash of the wrong prompt for an already-authenticated paid user on a fresh page load (Task 10's fixed race — re-confirm it stays fixed) | ⏳ | |
| C.5 | Individual profile pages (`/contractor/$slug`) remain reachable and correct for ALL access levels regardless of directory-browse tier — confirm this is still true post-merge-prep | ⏳ | |

## D. Messaging gate (profile page + cross-account)

| # | Test | Status | Evidence |
|---|---|---|---|
| D.1 | Signed in, Free tier, viewing another contractor's profile: "Upgrade to message contractors" prompt, no working Message button | ⏳ | |
| D.2 | Signed in, Pro/Elite, viewing another contractor's profile: real "Message" button, starts a real conversation | ⏳ | |
| D.3 | A Free-tier contractor who is messaged FIRST by a Pro/Elite contractor can reply successfully (gate is on the initiator, not the recipient) | ⏳ | |
| D.4 | That same Free-tier contractor, revisiting the Pro contractor's profile page again, still sees "Upgrade to message" (not a real Message button) even though they could technically reply via the inbox — confirm this known, accepted UX asymmetry (documented in the plan) still behaves as designed, not as a bug | ⏳ | |
| D.5 | A nonexistent/garbage contractor slug shows a real "Contractor not found" page, not a raw Postgres error (Task 11's fixed bug — re-confirm) | ⏳ | |

## E. Dashboard "Manage membership" + full downgrade cycle

| # | Test | Status | Evidence |
|---|---|---|---|
| E.1 | Signed in, Free tier: dashboard Membership card shows "Current plan: FREE" + "Upgrade" link to `/pricing` | ⏳ | |
| E.2 | Signed in, Pro/Elite: dashboard shows correct tier + "Manage membership" button | ⏳ | |
| E.3 | Clicking "Manage membership" opens a real `billing.stripe.com` portal session for the correct customer | ⏳ | |
| E.4 | Cancelling the subscription in the real portal, then returning to the app: directory gate re-appears (Pro/Elite → Free reverts), Message button reverts to "Upgrade to message" | ⏳ | |
| E.5 | This full cycle (checkout → gated features unlock → portal cancel → gated features re-lock) executed as ONE continuous session for the first time — no prior task ran the whole loop back to back in one sitting | ⏳ | |

## F. Cross-cutting regression (confirm Stripe memberships didn't break anything else)

| # | Test | Status | Evidence |
|---|---|---|---|
| F.1 | Verification upload flow (`/dashboard/verification`) still works — this exact flow broke once already during Task 2's base-table lockdown and was fixed; re-confirm it's genuinely still fine post-merge-prep | ⏳ | |
| F.2 | Admin verification panel (`/admin/verification`) unaffected — approve/reject still work | 📋 | Cited from `docs/TEST-SHEET-2026-07-08.md` Section D/E — this branch touches no admin-panel code. |
| F.3 | Existing messaging inbox/thread (read receipts, contact-info share) unaffected by the new tier gate on initiation | ⏳ | |
| F.4 | A contractor's own profile save flow (`/dashboard`) still works, unaffected by the narrowed `authenticated` column grant from Task 1 | ⏳ | |

---

## Execution notes

- Every ⏳ row gets a real browser run (via a recorded session, not a hostile-client script) before this sheet is considered complete.
- Section E is the highest-value section: the first time the full upgrade→use→downgrade loop runs as one continuous session rather than being proven across separate task-level tests.
- Results and any bugs found get written back into this file as each section completes.
