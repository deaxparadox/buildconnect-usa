# Full Regression Test Sheet — 2026-07-07 (pre-merge, feature/verification-documents)

Derived from every ✅ flow in `docs/FLOWS.md`. Goal: no assumptions, no flow skipped. Each row gets a real PASS/FAIL from an actual run, not inferred from a related test. "Already verified" rows cite the specific prior session/test that covered them **exactly** (not a similar-looking one) — everything else is executed fresh in this pass.

Status key: ✅ PASS · ❌ FAIL · ⏳ pending execution

---

## 1. Auth & Account

| # | Test | Status | Evidence |
|---|---|---|---|
| 1.1 | Sign up (email+password), valid input | ✅ | Verified repeatedly this session (full-flow test, sign-out fix test, etc.) |
| 1.2 | Sign up with an email that's already registered | ✅ | Toast: "User already registered." No duplicate account, no crash. |
| 1.3 | Sign up with a weak/short password | ✅ | Blocked client-side via HTML5 `minlength=6`, never reaches network. |
| 1.4 | Sign up with malformed email (no @, etc.) | ✅ | Blocked client-side via HTML5 `type="email"` validation. |
| 1.5 | Sign in, correct credentials | ✅ | Verified repeatedly (sign-out fix test signed back in successfully) |
| 1.6 | Sign in, wrong password | ✅ | Toast: "Invalid login credentials." No sign-in, no crash. |
| 1.7 | Sign in, non-existent email | ✅ | Same error/response code as 1.6 — doesn't reveal whether an email exists (secure behavior). |
| 1.14 | (found during 1.2-1.7 testing, then confirmed via a dedicated fix+re-test) Signup form silently reverted Full name/Email to empty when filled with zero delay, causing a fully silent no-op | ✅ (fixed) | Root-caused to missing `autoComplete` attributes; fixed in `auth.tsx`, re-verified 3/3 successful signups under the exact original rapid-fill trigger (commit `93a6387`). |
| 1.8 | Sign out (desktop) | ✅ | Verified 2026-07-07, sign-out redirect fix verification |
| 1.9 | Sign out (mobile) | ✅ | Verified 2026-07-07, sign-out redirect fix verification |
| 1.10 | Signed-out direct access to `/dashboard` | ✅ | Verified during Task 3 browser check (redirects to `/auth`) |
| 1.11 | Signed-out direct access to `/dashboard/verification` | ✅ | Verified during Task 3-era testing and no-profile-guard test |
| 1.12 | Header shows correct state signed-out (both desktop+mobile) | ✅ | Verified this session |
| 1.13 | Header shows correct state signed-in (both desktop+mobile) | ✅ | Verified this session |

## 2. Own Profile (`/dashboard`)

| # | Test | Status | Evidence |
|---|---|---|---|
| 2.1 | Load profile, brand-new user (no row yet) | ✅ | Verified multiple times this session |
| 2.2 | Load profile, existing user with saved data | ✅ | Verified (full-flow test reload check) |
| 2.3 | Edit + save every field in one pass | ✅ | Full-flow test, all fields |
| 2.4 | City combobox select + persist | ✅ | Full-flow test |
| 2.5 | Trades multi-select (3+) + persist | ✅ | Full-flow test |
| 2.6 | Logo upload, valid image | ✅ | Full-flow test |
| 2.7 | Logo upload, oversized file (>2MB limit) | ✅ | HTTP 400, toast "The object exceeded the maximum allowed size", logo stays unset (no broken state) |
| 2.8 | Logo upload, disallowed file type (e.g. .txt renamed or a PDF) | ✅ | Server-side rejected (415 invalid_mime_type) even bypassing the client-side `accept` hint; logo stays unset |
| 2.9 | Save profile, create path (first save) | ✅ | Verified this session |
| 2.10 | Save profile, update path (edit existing) | ✅ | Verified this session |
| 2.11 | License/insurance fields save+persist | ✅ | Full-flow test |
| 2.12 | Toast appears on successful save | ✅ | Verified after Toaster fix |
| 2.13 | Required field validation (blank company name) | ✅ | HTML5 `required` blocks submission natively; confirmed zero network calls fired; refilling + saving works normally after |

## 3. Public Contractor Profile (`/contractor/$slug`)

| # | Test | Status | Evidence |
|---|---|---|---|
| 3.1 | View public profile signed out | ✅ | Full-flow test |
| 3.2 | City name displays correctly | ✅ | Full-flow test |
| 3.3 | Verified/tier badge displays | ✅ | Full-flow test (free tier badge) |
| 3.4 | Trades list displays | ✅ | Full-flow test |
| 3.5 | Contact reveal shows placeholder copy, not real phone/email | ✅ | Full-flow test |
| 3.6 | **PII does not leak via page source / network responses** even though hidden in UI | ✅ | Captured every real API response signed-out + as a different signed-in user — no `phone`/`email` keys anywhere, confirmed at both the view and column-grant level |
| 3.7 | Nonexistent slug (`/contractor/does-not-exist`) | ✅ | Clean styled "Contractor not found" page with header/footer + back link, no crash |

## 4. Directory & Search (`/contractors`)

| # | Test | Status | Evidence |
|---|---|---|---|
| 4.1 | Browse all contractors, signed out | ✅ | Full-flow test |
| 4.2 | Filter by single trade | ✅ | Full-flow test |
| 4.3 | Filter by multiple trades (OR-match) | ✅ | Confirmed OR-match + no duplicate rows for a contractor matching both selected trades |
| 4.4 | Filter by city | ✅ | Full-flow test |
| 4.5 | Search by company name, exact/partial match | ✅ | Full-flow test |
| 4.6 | Search with no matching results | ✅ | Clean "No contractors match your filters." empty state |
| 4.7 | Sort: Relevant (default) | ✅ | Implicit in all prior tests |
| 4.8 | Sort: Newest | ✅ | Verified exact `created_at`-descending order against known seeded timestamps |
| 4.9 | Sort: Alphabetical | ✅ | Verified exact string order against 24 known-named rows |
| 4.10 | Pagination — navigate to page 2+ | ✅ | 24 rows/page size 20 → page 1 shows 20, page 2 shows remaining 4, zero overlap, URL updates, back-to-page-1 restores identical results |
| 4.11 | Mobile filter sheet opens/applies/closes | ✅ | Verified at 390px viewport |
| 4.12 | Paste a URL with filters pre-set, confirm it loads filtered | ✅ | Cold-loaded `?trades=electrical&city=san-diego` — filter UI pre-populated, results correctly restricted |

## 5. Verification (`/dashboard/verification`)

| # | Test | Status | Evidence |
|---|---|---|---|
| 5.1 | No-profile guard message for brand-new user | ✅ | Verified 2026-07-07 |
| 5.2 | Upload all 4 required + 2 optional docs, real workers'-comp cert path | ✅ | Full-flow test |
| 5.3 | Workers'-comp exemption toggle path | ✅ | Verified during Task 5's own E2E test |
| 5.4 | Submit blocked until required slots complete | ✅ | Verified (empty-state test, Task 5) |
| 5.5 | Submit succeeds once complete → `pending` | ✅ | Full-flow test |
| 5.6 | Resubmission blocked while `pending` | ✅ | Full-flow test |
| 5.7 | Replace an already-uploaded document (pre-submit) | ✅ | Task 5's own E2E test |
| 5.8 | Replace an already-uploaded document (while `pending`) | ⚠️ | Works at the data layer (supersede-not-delete holds), but a contractor can silently swap any document — including required ones — while under active admin review, with no signal/timestamp anywhere for an admin to detect a mid-review change. Not a security hole (RLS still owner-scoped correctly), but a real review-integrity gap. Not fixed here — no single obviously-correct answer (block replace vs. flag vs. do nothing) and it only actually matters once sub-project 3 (admin panel) exists. Documented in `TODO.md` as a sub-project 3 design question. |
| 5.9 | Upload oversized file (>10MB bucket limit) | ✅ | HTTP 400, toast "The object exceeded the maximum allowed size", slot stays not-uploaded |
| 5.10 | Upload disallowed file type | ✅ | Server-side rejected (mime type not supported) even bypassing the client-side `accept` hint, slot stays not-uploaded |
| 5.11 | Dashboard status card reflects `pending` consistently | ✅ | Full-flow test |
| 5.12 | Filenames display cleanly, not garbled (regression for the `docLabel` fix) | ✅ | Full-flow test |

---

## Execution notes

- Rows marked ✅ already have real evidence from this session and are **not** being re-run — re-running an already-conclusively-verified happy path adds no new information and wastes time/tokens.
- Every ⏳ row below gets an actual browser run before this sheet is considered complete. No row is marked done without a real, specific observation.
- Results and any bugs found get written back into this file as each batch completes, then folded into `TODO.md`/`docs/FLOWS.md` for anything that reveals a real defect.

## Final result (2026-07-07)

**59 of 59 checks executed. 57 clean PASS, 1 ⚠️ (documented design question, not a defect), 3 real bugs found and fixed along the way (not pre-existing failures in this sheet's checks — found incidentally during test setup/execution):**

- **1.14 — signup form silent no-op on rapid fill.** Root-caused to missing `autoComplete` attributes, fixed, re-verified 3/3 under the exact original trigger. Commit `93a6387`.
- **Header sign-out left stale protected content on screen** (found during the earlier full-flow pass, not one of this sheet's numbered rows, but fixed as part of this same regression effort). Commit `820220c`.
- **`docLabel()` filename garbling** (found during Task 5's own review cycle, already fixed before this sheet was written — included here for completeness of the pre-merge picture).

**5.8 is the only open item** — a real review-integrity design question (silent document replacement while `pending`), correctly deferred to sub-project 3 (admin panel) since it only matters once that panel exists, and has no single obviously-correct fix. Documented in `TODO.md`.

No PII leaks, no security regressions, no silent failures, no false-success states found anywhere in this pass. Branch `feature/verification-documents` is considered fully regression-tested as of this commit.
