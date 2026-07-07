# Full Regression Test Sheet — 2026-07-07 (pre-merge, feature/verification-documents)

Derived from every ✅ flow in `docs/FLOWS.md`. Goal: no assumptions, no flow skipped. Each row gets a real PASS/FAIL from an actual run, not inferred from a related test. "Already verified" rows cite the specific prior session/test that covered them **exactly** (not a similar-looking one) — everything else is executed fresh in this pass.

Status key: ✅ PASS · ❌ FAIL · ⏳ pending execution

---

## 1. Auth & Account

| # | Test | Status | Evidence |
|---|---|---|---|
| 1.1 | Sign up (email+password), valid input | ✅ | Verified repeatedly this session (full-flow test, sign-out fix test, etc.) |
| 1.2 | Sign up with an email that's already registered | ⏳ | Not yet tested — expect a clear error, not a silent failure or duplicate account |
| 1.3 | Sign up with a weak/short password | ⏳ | Not yet tested — expect client or server validation, not a crash |
| 1.4 | Sign up with malformed email (no @, etc.) | ⏳ | Not yet tested |
| 1.5 | Sign in, correct credentials | ✅ | Verified repeatedly (sign-out fix test signed back in successfully) |
| 1.6 | Sign in, wrong password | ⏳ | Not yet tested — expect a clear error, not a silent failure |
| 1.7 | Sign in, non-existent email | ⏳ | Not yet tested |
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
| 2.7 | Logo upload, oversized file (>2MB limit) | ⏳ | Not yet tested — expect a clear rejection error, not a silent failure or crash |
| 2.8 | Logo upload, disallowed file type (e.g. .txt renamed or a PDF) | ⏳ | Not yet tested — bucket only allows png/jpeg/webp/svg |
| 2.9 | Save profile, create path (first save) | ✅ | Verified this session |
| 2.10 | Save profile, update path (edit existing) | ✅ | Verified this session |
| 2.11 | License/insurance fields save+persist | ✅ | Full-flow test |
| 2.12 | Toast appears on successful save | ✅ | Verified after Toaster fix |
| 2.13 | Required field validation (blank company name) | ⏳ | Not yet tested — `company_name` is marked required in the form |

## 3. Public Contractor Profile (`/contractor/$slug`)

| # | Test | Status | Evidence |
|---|---|---|---|
| 3.1 | View public profile signed out | ✅ | Full-flow test |
| 3.2 | City name displays correctly | ✅ | Full-flow test |
| 3.3 | Verified/tier badge displays | ✅ | Full-flow test (free tier badge) |
| 3.4 | Trades list displays | ✅ | Full-flow test |
| 3.5 | Contact reveal shows placeholder copy, not real phone/email | ✅ | Full-flow test |
| 3.6 | **PII does not leak via page source / network responses** even though hidden in UI | ⏳ | Not yet tested — check actual network response bodies on this page for phone/email, not just what's rendered |
| 3.7 | Nonexistent slug (`/contractor/does-not-exist`) | ⏳ | Not yet tested — expect a clean 404/not-found, not a crash |

## 4. Directory & Search (`/contractors`)

| # | Test | Status | Evidence |
|---|---|---|---|
| 4.1 | Browse all contractors, signed out | ✅ | Full-flow test |
| 4.2 | Filter by single trade | ✅ | Full-flow test |
| 4.3 | Filter by multiple trades (OR-match) | ⏳ | Not yet tested with 2+ trades selected simultaneously |
| 4.4 | Filter by city | ✅ | Full-flow test |
| 4.5 | Search by company name, exact/partial match | ✅ | Full-flow test |
| 4.6 | Search with no matching results | ⏳ | Not yet tested — expect a clean empty state, not an error or infinite spinner |
| 4.7 | Sort: Relevant (default) | ✅ | Implicit in all prior tests |
| 4.8 | Sort: Newest | ⏳ | Not yet tested |
| 4.9 | Sort: Alphabetical | ⏳ | Not yet tested |
| 4.10 | Pagination — navigate to page 2+ | ⏳ | Not yet tested |
| 4.11 | Mobile filter sheet opens/applies/closes | ⏳ | Not yet tested |
| 4.12 | Paste a URL with filters pre-set, confirm it loads filtered | ⏳ | Not yet tested — shareable-URL claim never actually verified by pasting a cold URL |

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
| 5.8 | Replace an already-uploaded document (while `pending`) | ⏳ | Not yet tested — does replacing a doc after submission work as expected, and does it require resubmission or silently update? |
| 5.9 | Upload oversized file (>10MB bucket limit) | ⏳ | Not yet tested |
| 5.10 | Upload disallowed file type | ⏳ | Not yet tested — bucket only allows pdf/png/jpeg/text-plain |
| 5.11 | Dashboard status card reflects `pending` consistently | ✅ | Full-flow test |
| 5.12 | Filenames display cleanly, not garbled (regression for the `docLabel` fix) | ✅ | Full-flow test |

---

## Execution notes

- Rows marked ✅ already have real evidence from this session and are **not** being re-run — re-running an already-conclusively-verified happy path adds no new information and wastes time/tokens.
- Every ⏳ row below gets an actual browser run before this sheet is considered complete. No row is marked done without a real, specific observation.
- Results and any bugs found get written back into this file as each batch completes, then folded into `TODO.md`/`docs/FLOWS.md` for anything that reveals a real defect.
