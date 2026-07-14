# Full End-to-End Test Sheet — 2026-07-12 (Reviews, pre-merge)

Full real-user regression of the Reviews feature (`feature/reviews`), executed as genuine users would experience it in a browser — not hostile-client scripts (those already ran per-task during implementation; see `.superpowers/sdd/task-*-report.md`). Deliberately goes beyond a single reviewer/reviewee pair: this sheet builds a small realistic network of contractors and exercises the feature from one-user, two-user, and multi-user (3-4 people) perspectives, because the "does this hold up with more than one relationship in play at once" case (average-rating math across several reviews, one review's edit/delete not disturbing another, the one-sided gate being per-conversation-pair rather than per-account) is exactly the kind of thing per-task hostile-client scripts and isolated pairwise browser checks don't surface.

Status key: ✅ PASS · ❌ FAIL · ⏳ pending execution · 📋 cited from prior evidence (not re-run) · 🚫 not reachable via real UI navigation (documented, not shortcut-tested)

## Test personas (realistic dummy data, all created via the real signup form)

| Persona | Company name | Tier | Role in this sheet |
|---|---|---|---|
| User 1 | Golden State Framing Co | Pro (real Stripe test-mode checkout) | Primary initiator — can start new conversations |
| User 2 | Pacific Coast Electrical | Pro (real Stripe test-mode checkout) | Second initiator — proves this isn't a one-initiator-only feature |
| User 3 | Sunrise Roofing & Solar | Free | Proves Free tier can fully participate in reviews (write, receive, edit, delete) despite being unable to *initiate* a new conversation |
| User 4 | Bayview Plumbing Services | Free | Second Free-tier account — used for the multi-reviewer average-rating math and the per-conversation-pair one-sided check |
| Admin | `search-rpc-test-admin@rahul-test-buildconnect.dev` | — | Existing test admin account (see `TODO.md`) — moderation checks only |

Emails: `reviews-e2e-{1,2,3,4}-<timestamp>@rahul-test-buildconnect.dev`, password `test-password-123!` for all four. Two real Stripe test-mode checkouts are required (User 1, User 2) — test card `4242 4242 4242 4242`, any future expiry, any CVC/ZIP.

---

## A. Single-user perspective (no connections exist yet)

| # | Test | Status | Evidence |
|---|---|---|---|
| A.1 | Signed-out visitor views a contractor's profile with zero reviews: rating summary shows "No reviews yet", no composer, list shows "No reviews yet." | ⏳ | |
| A.2 | A signed-in user views their OWN profile: no composer shown, regardless of tier or connection state | ⏳ | |
| A.3 | A signed-in user with zero conversations to anyone views a stranger's profile: no composer | ⏳ | |

## B. Two-user flow — full lifecycle on one pair (User 1 ↔ User 2)

| # | Test | Status | Evidence |
|---|---|---|---|
| B.1 | User 1 (Pro) visits User 2's profile, clicks "Message" for the first time — real conversation created, real message sent | ⏳ | |
| B.2 | Immediately after (User 2 hasn't replied yet): BOTH User 1 viewing User 2's profile AND User 2 viewing User 1's profile show no composer — one-sided, not yet mutual | ⏳ | |
| B.3 | User 2 replies for the first time — now BOTH sides see a composer on each other's profile the instant the exchange becomes two-way | ⏳ | |
| B.4 | User 1 submits a review of User 2 (real star pick + written comment) — toast, list entry with correct name/stars/comment, User 2's header rating summary updates | ⏳ | |
| B.5 | User 2 submits a review of User 1 too (opposite direction, mutual) — appears correctly under User 1, independent of User 1's review of User 2 | ⏳ | |
| B.6 | User 1 edits their review of User 2 (new rating + new comment) — updates in place (no duplicate row), "(edited)" marker appears, average recalculates | ⏳ | |
| B.7 | User 1 deletes their review of User 2 — disappears from the list, User 2's rating summary reverts, User 1's composer on User 2's profile reverts to "Write a review" | ⏳ | |
| B.8 | User 1 writes a fresh review of User 2 again (composer correctly shows "Write a review", not stuck on "Edit") — leaves real data in place for Section C | ⏳ | |

## C. Multi-user scenarios (User 1, 2, 3, 4 all interacting with each other)

| # | Test | Status | Evidence |
|---|---|---|---|
| C.1 | User 1 (Pro) messages User 3 (Free) first; User 3 replies (Free tier can always reply) — mutual review eligibility appears for both, despite User 3 never being able to initiate a conversation themselves | ⏳ | |
| C.2 | User 2 (Pro) messages User 4 (Free) first; User 4 replies — same check, second independent Free-tier pair | ⏳ | |
| C.3 | User 1 reviews User 3, and separately reviews User 4 (after C.1/C.2's exchanges) — confirm these are independent rows: editing/deleting one later must not touch the other | ⏳ | |
| C.4 | User 2, User 3, and User 4 each submit a review of User 1 (three different reviewers, real distinct ratings, e.g. 5/3/4) — User 1's header shows the correct **average of exactly those three ratings** and a count of 3, and the list shows all three with correct, distinguishable reviewer names/links | ⏳ | |
| C.5 | Per-pair, not per-account: User 3 and User 4 have each separately exchanged messages and reviews with User 1/User 2 (Sections C.1-C.4), but **User 3 and User 4 have never messaged each other directly.** User 3 visits User 4's profile (and vice versa) — confirm no composer appears for either, despite both being fully "review-active" elsewhere. This proves the connection gate is evaluated per conversation pair, not "has this account ever exchanged messages with anyone." | ⏳ | |

## D. Edit/delete depth with multiple reviews in play

| # | Test | Status | Evidence |
|---|---|---|---|
| D.1 | With User 1 now holding 3 incoming reviews (from User 2, 3, 4 — Section C.4), edit only User 3's review of User 1 — confirm User 2's and User 4's reviews of User 1 are untouched (same rating/comment/timestamps as before) | ⏳ | |
| D.2 | Admin deletes User 4's review of User 1 specifically (one of the three) — confirm only that one disappears; User 2's and User 3's remain; the average recalculates correctly for the remaining two | ⏳ | |
| D.3 | A non-admin (User 2 or User 3) views User 1's profile after the admin deletion — confirm no "Remove (admin)" action is visible anywhere, on anyone's review, at any time | ⏳ | |

## E. Negative / self-scoping checks (still real clicks, not raw API calls)

| # | Test | Status | Evidence |
|---|---|---|---|
| E.1 | A brand-new signed-in account with zero conversations to anyone visits a heavily-reviewed profile (User 1's, by now) — sees the real reviews and average, but no composer | ⏳ | |
| E.2 | Any of User 1-4 views their OWN profile after real reviews already exist on it — composer never appears, self-review remains structurally impossible regardless of how many reviews exist | ⏳ | |
| E.3 | Signed-out visitor, after all this data exists — sees the full real review list + average, zero composer, zero delete/admin controls of any kind | ⏳ | |

## F. Cross-cutting regression (confirm Reviews didn't break anything else)

| # | Test | Status | Evidence |
|---|---|---|---|
| F.1 | Existing messaging (unread badges, read receipts, "Share my contact info") still works, unaffected by the new review activity layered on top of the same conversations | ⏳ | |
| F.2 | Directory/search (`/contractors`) still gates correctly by tier, unaffected | ⏳ | |
| F.3 | A contractor's own profile save (`/dashboard`) still works | ⏳ | |
| F.4 | Verification upload flow — unaffected by this branch (touches no verification code) | 📋 | Cited from `docs/TEST-SHEET-2026-07-11-stripe-memberships.md` F.1 and prior sub-project sheets — this branch touches no verification-related files. |

## G. Loading-flash re-check (real accounts, not synthetic)

| # | Test | Status | Evidence |
|---|---|---|---|
| G.1 | Render-state polling on the review composer using one of the real accounts built up in Sections B/C (not a fresh throwaway) — confirm no wrong-state flash (e.g. "Write a review" flashing before correctly resolving to "Edit your review", or the composer briefly showing when it shouldn't) | ⏳ | |

## Known, documented limitation — not shortcut-tested

**"Reviewer with zero `contractor_profiles` row" (the `get_reviews_for_contractor` `LEFT JOIN` fallback, "A BuildConnect member" label) could not be reached via genuine UI navigation for this sheet, and is deliberately not force-tested with a workaround:**
- Messaging has exactly one entry point in this app — a contractor's own profile page (`/contractor/$slug`), confirmed via the messages inbox's own empty-state copy ("Message a contractor from their profile to start one.") — there is no compose/search-by-name UI. A user with no `contractor_profiles` row has no slug and no profile page, so **nobody can navigate to message them** as a target.
- They also can't reach Pro tier to become an *initiator* instead — `create-checkout-session` reads an existing `contractor_profiles` row (`select("stripe_customer_id, email, company_name")`) with no create/upsert path, so checkout requires a profile to already exist.
- Net effect: in the current product, submitting a review with zero company profile is a real, defended code path (confirmed correct by direct code review of the `LEFT JOIN` and by Task 3's SQL-level verification) but not something a genuine user can currently trigger by clicking through the app as it exists today. Forcing a live repro would require either bypassing the UI (a raw DB/API shortcut) or deleting a profile after the fact (a patch to force the state) — both are exactly what was asked not to do here, so this is flagged rather than faked.

---

## Execution notes

Every ⏳ row gets a real browser run (recorded session, not a hostile-client script) before this sheet is considered complete. Real accounts persist across sections — Section C-G reuse the same four personas and the admin account built up starting in Section B, not fresh throwaway data per row.
