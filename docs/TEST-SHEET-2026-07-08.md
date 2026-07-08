# Full End-to-End Test Sheet — 2026-07-08 (admin verification panel, pre-merge)

Full product regression, no shortcuts, executed one section at a time. Builds on `docs/TEST-SHEET-2026-07-07.md` (59/59 checks, everything up through verification document upload) — those results are cited as prior evidence and **not re-run** where this branch touched nothing relevant, since re-running an already-conclusively-verified flow adds no information. Everything the admin panel branch actually touches, plus the one thing that has **never been end-to-end testable before this branch** — a contractor genuinely reaching `verified` through the real product flow, not a manual DB update — gets fresh, real browser execution.

Status key: ✅ PASS · ❌ FAIL · ⏳ pending execution

---

## A. Admin panel access control (every entry point, every role)

| # | Test | Status | Evidence |
|---|---|---|---|
| A.1 | Signed-out, direct hit on `/admin/verification` | ⏳ | |
| A.2 | Signed-out, direct hit on `/admin/verification/<any-id>` | ⏳ | |
| A.3 | Signed-in, non-admin, direct hit on `/admin/verification` → redirected to `/`, not `/auth` | ⏳ | |
| A.4 | Signed-in, non-admin, direct hit on `/admin/verification/<any-id>` → redirected to `/` | ⏳ | |
| A.5 | Signed-in, admin, both routes load correctly | ⏳ | |
| A.6 | No nav link anywhere in the app points to `/admin` (confirm the "URL-only for V1" decision actually holds — check header, footer, dashboard) | ⏳ | |

## B. Admin queue (`/admin/verification`)

| # | Test | Status | Evidence |
|---|---|---|---|
| B.1 | Pending tab shows real pending contractors with correct company/city/state | ⏳ | |
| B.2 | History tab shows verified + rejected contractors, newest-first | ⏳ | |
| B.3 | Rejected rows in History show the rejection reason inline | ⏳ | |
| B.4 | Switching tabs doesn't lose/corrupt state, no console errors | ⏳ | |
| B.5 | Clicking a row navigates to the correct `/admin/verification/$id` | ⏳ | |
| B.6 | Empty state: a scenario with zero pending (or confirm existing empty-state copy is correct if one already exists) | ⏳ | |

## C. Admin review detail page — rendering

| # | Test | Status | Evidence |
|---|---|---|---|
| C.1 | Typed `license_number`/`license_state` display correctly for cross-check | ⏳ | |
| C.2 | Image documents (png/jpg) render inline | ⏳ | |
| C.3 | Non-image documents (the workers'-comp exemption `.txt`) render as a "View document" link, opens a real signed URL | ⏳ | |
| C.4 | Visiting a contractor who is NOT pending (e.g. already verified) — confirm Approve/Reject buttons are correctly hidden/disabled, not just cosmetically greyed | ⏳ | |

## D. Admin approve — happy path + edge cases

| # | Test | Status | Evidence |
|---|---|---|---|
| D.1 | Approve a fully-complete pending contractor → `verified`, redirected to queue, removed from Pending, appears in History | ⏳ | |
| D.2 | Attempt to approve the same contractor again immediately (simulate double-click / stale page) → clean error, no double-processing | ⏳ | |
| D.3 | A previously-rejected contractor who fixed docs and got re-approved → `rejection_reason` is cleared (not shown as stale leftover anywhere) | ⏳ | |

## E. Admin reject — happy path + edge cases

| # | Test | Status | Evidence |
|---|---|---|---|
| E.1 | Reject with empty textarea → Confirm button genuinely disabled (not just visually) | ⏳ | |
| E.2 | Reject with whitespace-only reason (spaces only) → blocked | ⏳ | |
| E.3 | Reject with a real reason → `rejected`, redirected, reason visible in History | ⏳ | |
| E.4 | Rejected contractor sees the exact reason text on their own `/dashboard/verification` | ⏳ | |
| E.5 | Rejected contractor can re-edit/re-upload documents (no longer blocked now that status left `pending`) and resubmit successfully | ⏳ | |

## F. Full verified lifecycle — the real end-to-end flow, never testable before this branch

This is the core thing worth testing thoroughly: a contractor reaching `verified` through the actual product, with the badge/effects showing up everywhere they should — not a manual DB update standing in for the whole flow, which is all that was ever possible before this branch.

| # | Test | Status | Evidence |
|---|---|---|---|
| F.1 | Fresh signup → complete full profile (all fields incl. logo, 3+ trades, real license number) → save | ⏳ | |
| F.2 | Upload all 4 required + 2 optional verification documents (real path, not the exemption shortcut this time — a real workers'-comp cert) → submit → `pending` | ⏳ | |
| F.3 | Admin finds this exact contractor in the queue, opens detail, confirms the typed license number matches what was entered in F.1, approves | ⏳ | |
| F.4 | Contractor's own `/dashboard` immediately reflects `verified` (status badge + verification card) | ⏳ | |
| F.5 | Contractor's public profile page (`/contractor/$slug`) shows the Verified badge | ⏳ | |
| F.6 | Contractor now appears in `/contractors` directory search results with the Verified badge/indicator | ⏳ | |
| F.7 | Contractor's directory ranking reflects the verified boost (appears ahead of otherwise-similar unverified contractors in default "Relevant" sort) | ⏳ | |

## G. Cross-cutting regression (things this branch touched, checked for side effects elsewhere)

| # | Test | Status | Evidence |
|---|---|---|---|
| G.1 | A contractor NOT involved in any admin action can still browse/search the directory and view public profiles normally (RLS refinement on `verification_documents` doesn't leak into unrelated read paths) | ⏳ | |
| G.2 | A contractor's `rejection_reason` is never visible to any OTHER signed-in user (network-level check, not just UI) | ⏳ | |
| G.3 | A contractor's own uploaded documents remain visible/manageable on `/dashboard/verification` while `unverified` (pre-submission) and after being `rejected` (post-decision) — only genuinely blocked during the `pending` window itself | ⏳ | |

---

## Execution notes

- Every ⏳ row gets a real browser run before this sheet is considered complete — no row marked done without a specific, verifiable observation.
- Section F is the highest-value section: it is the first time in this project's history that `verified` status can be reached and observed end-to-end through the real product, across every surface that should reflect it.
- Results and any bugs found get written back into this file as each section completes.
