# BuildConnect USA — Flow Catalog

Every user-facing flow in the product, one place: what exists, what doesn't, and what to click through to verify it. This is the master checklist for manual testing (this project has no automated test suite — browser click-through per role is the actual QA method) and the map of what's actually built vs. still ahead.

- For **task-level status** (what's in progress right now), see `TODO.md`.
- For **why** something is scoped the way it is, see `docs/V1-DECISIONS-AND-SCOPE.md`.
- For **implementation detail**, see `docs/specs/`.

Keep this updated as flows land or change — when a flow moves from ❌/🚧 to ✅, update its entry here.

## Status legend

| Symbol | Meaning |
|---|---|
| ✅ | Implemented and verified (browser click-through or direct API testing) |
| ⚠️ | Implemented, but not yet verified end-to-end, or verified with a caveat |
| 🚧 | Partially implemented (some pieces exist, key pieces missing) |
| ❌ | Not implemented (stub page or nothing at all) |

---

## 1. Auth & Account

| Flow | Status | Where | Notes |
|---|---|---|---|
| Sign up (email + password) | ✅ | `src/routes/auth.tsx` | Role is whitelisted server-side (`handle_new_user()`) — a signup can't grant itself `admin` regardless of what the client sends. Verified via hostile-client scripting. |
| Sign in (email + password) | ✅ | `src/routes/auth.tsx` | |
| Sign in with Google | ⚠️ | `src/routes/auth.tsx` | Code path is real (`supabase.auth.signInWithOAuth`), but **blocked**: Google OAuth provider (Client ID/secret) isn't configured in the Supabase project's Auth settings yet — see `TODO.md`. Untestable until that's done. |
| Sign out | ✅ | `src/routes/__root.tsx` (header) | Header previously never checked auth state at all (fixed 2026-07-07). A second bug found the same day: signing out while on a protected route left the page's content rendered underneath the now-signed-out header, since the sign-out button never navigated anywhere. Fixed by navigating to `/` after `signOut()`, matching the pattern already used correctly elsewhere in the app — verified on both desktop and mobile nav. |
| Auth guard on protected routes | ✅ | `src/routes/_authenticated/route.tsx` | Redirects signed-out users away from `/dashboard`. |
| Header reflects real auth state | ✅ | `src/routes/__root.tsx` | Shows Dashboard/Sign out when signed in, Sign in/Join when not — both desktop and mobile nav. |
| Email confirmation | ⚠️ | Supabase Auth settings | Currently **disabled** for this dev project (so signups get an immediate session) — confirm intended setting before real users sign up; re-enabling changes the signup flow (no immediate session, needs email click). |

## 2. Contractor Profile (own — `/dashboard`)

| Flow | Status | Where | Notes |
|---|---|---|---|
| Load own profile | ✅ | `dashboard.tsx` via `get_own_contractor_profile()` RPC | Handles both an existing profile and a brand-new user with no profile row (fixed 2026-07-07 — the RPC returns an all-null-fields row, not true `null`, for new users; the guard now checks `data?.id`). |
| Edit company info (name, tagline, about, website, contact) | ✅ | `dashboard.tsx` | |
| Select city (combobox) | ✅ | `dashboard.tsx` | Against the normalized `cities` table (Task 10 of the directory-search plan). |
| Select trades (multi-select checkboxes) | ✅ | `dashboard.tsx` | |
| Upload company logo | ✅ | `dashboard.tsx`, `logos` storage bucket | Fixed 2026-07-07 — `upsert:true` needs `SELECT` on `storage.objects`, which the bucket's RLS never granted the owner; added. |
| Save profile (create or update) | ✅ | `dashboard.tsx` `handleSave` | Fixed 2026-07-07 — was `.upsert()`, which needs `SELECT` on every payload column including PII columns `authenticated` correctly lost access to; replaced with an explicit insert-or-update branch. Verified via direct script (both paths); **a real click of the Save button in the browser is still worth doing** to fully close this out. |
| License/insurance fields | ✅ | `dashboard.tsx` | Stored (`license_number`, `license_state`, `insurance_verified`, `bonded`) — no verification pipeline consumes them yet, see §5. |
| `verification_status` / `membership_tier` / `featured` are owner-immutable | ✅ | DB trigger (`protect_contractor_status_columns`) | Verified via hostile-client scripting — an owner cannot self-set these via direct API calls, on insert or update. |

## 3. Public Contractor Profile (`/contractor/$slug`)

| Flow | Status | Where | Notes |
|---|---|---|---|
| View public profile (signed out) | ✅ | `contractor.$slug.tsx` | Shows safe fields only (`contractor_profiles_public` view) — no phone/email/license. |
| City name displays correctly | ✅ | `contractor.$slug.tsx` | Resolves `city_id` → name via the shared `useCities()` hook (fixed 2026-07-07 — three files previously had a React Query cache-key collision that could silently break this depending on navigation order). |
| Verified badge / membership tier badge | ✅ | `contractor.$slug.tsx` | Displays correctly; a contractor now reaches `verified` through the real product flow (upload documents → admin approves, see §5) — no longer only reachable via a manual DB update. |
| Trades list | ✅ | `contractor.$slug.tsx` | |
| Contact reveal (phone/email) | ✅ | `contractor.$slug.tsx` (Message button) → `/dashboard/messages/$conversationId` | The old placeholder text is gone — a real "Message" button now leads into the messaging thread, where contact info reveals only via each side's own explicit "Share my contact info" action (§7). Raw contact columns still aren't readable by anyone but the owner/admin directly (the PII security fix) — messaging's `get_shared_contact_info()` RPC is the sole controlled exception. |
| Project showcase on profile | ❌ | `contractor.$slug.tsx` | Placeholder text only ("launches in the next phase"). No `projects`/`project_media` tables exist. |

## 4. Directory & Search (`/contractors`)

| Flow | Status | Where | Notes |
|---|---|---|---|
| Browse all contractors | ✅ | `contractors.tsx` | Via `search_contractors` RPC. |
| Filter by trade (multi-select) | ✅ | `contractors.tsx` | OR-matching across selected trades, no duplicate rows (uses `EXISTS`, not a join). |
| Filter by city | ✅ | `contractors.tsx` | Against the normalized `cities` table, not free-text matching. |
| Search by company name | ✅ | `contractors.tsx` | Case-insensitive substring match. No debounce yet — fires on every keystroke (tracked as a minor follow-up, not blocking). |
| Sort (relevant / newest / alphabetical) | ✅ | `contractors.tsx` | "Relevant" and all other sorts still rank verified-then-featured first, by design. |
| Numbered pagination | ✅ | `contractors.tsx` | Deterministic (uses the row's own `id` as a final tiebreaker so results don't shift between pages). Renders every page as a link — fine at current scale, would need windowing (first/prev/…/last) before real volume. |
| Mobile filter sheet | ✅ | `contractors.tsx` | Same `FilterBar` reused in a bottom sheet under `md` breakpoint. |
| URL is shareable/bookmarkable | ✅ | `contractors.tsx` | Filters live in the URL as human-readable, comma-separated params (e.g. `?trades=framing,roofing&city=los-angeles`), not JSON-encoded. |
| Directory visibility gated by membership tier | ❌ | — | Explicitly Week 2 scope (Stripe memberships) — directory currently shows everyone regardless of tier. |
| Featured/verified boost | ✅ | `search_contractors` RPC | `featured` is admin-only-settable (protected by the DB trigger); ranking logic verified via hostile-client scripting with a real differentiator test (verified-not-featured outranks featured-not-verified). |

## 5. Verification (all 3 sub-projects done and merged to `master`)

| Flow | Status | Where | Notes |
|---|---|---|---|
| License + responsible-person ID upload + submit for review | ✅ | `/dashboard/verification` | Contractor uploads 4 required docs (CSLB license, qualifying-person ID, contractor's bond, workers' comp — or a self-declared exemption) + 2 optional trust signals, then submits via `submit_for_verification()` RPC, which server-side-validates completeness and flips `verification_status` to `pending`. Replacing a document supersedes (not deletes) the old row, and is blocked outright once `pending` (owner regains edit access only after an admin decides). To test: sign up, save a company name on `/dashboard`, go to `/dashboard/verification`, upload each slot, submit. |
| AI first-pass document check | ✅ | `supabase/functions/verify-documents-ai`, surfaced in `/admin/verification/$contractorId` | Sub-project 2 of 3. When a contractor submits for review, a DB trigger + Database Webhook fires the `verify-documents-ai` Edge Function, which reads each active document from Storage, verifies it belongs to that contractor (`file_path` must start with their own `user_id`), and calls Gemini 2.5 Flash to extract fields and flag `doc_type_mismatch`/`license_number_mismatch`/`expired` (license-number comparison normalizes both sides, including stripping a typed `"CSLB"` prefix, before comparing). Results land in `verification_document_ai_results` (zero grant to `authenticated`/`anon` — admin-only via `admin_get_verification_detail()`, confirmed via a direct hostile API call returning 403 from a contractor's own account). The admin detail page shows "AI check in progress…", extracted fields + flags, or a failure message per document, with a "Re-run AI check" button (shown when a result is missing or failed). Full end-to-end browser-verified: a deliberate license-number mismatch flags correctly, a genuine match with cosmetic formatting differences does not false-flag, and approve/reject are unaffected either way. To test: on `master`, sign in as `search-rpc-test-admin@rahul-test-buildconnect.dev`, open any pending contractor's detail page. |
| Admin review panel | ✅ | `/admin/verification`, `/admin/verification/$contractorId` | Role-gated (not just auth-gated — `beforeLoad` checks `user_roles` for `admin`, redirects non-admins to `/`). Pending/History tabs list submissions via `admin_list_verification_queue()`; the detail page shows the typed license number/state alongside inline document previews (signed URLs) via `admin_get_verification_detail()`, and lets the admin Approve (`admin_approve_verification()` — cross-checks every required document against real Supabase Storage objects, not just row presence) or Reject with a required reason (`admin_reject_verification()`, shown back to the contractor on `/dashboard/verification`). To test: sign in as `search-rpc-test-admin@rahul-test-buildconnect.dev`, navigate to `/admin/verification`. No nav link exists yet (URL-only for V1, by design). |
| Verified badge assignment | ✅ | `admin_approve_verification()` RPC | The admin panel above is now the sanctioned path to `verified`/`rejected` — a raw client `UPDATE` to `verification_status` remains fully blocked for non-admins in every case except the one narrow RPC-driven `pending` transition, verified via hostile-client scripting after all admin-panel frontend work landed. |

## 6. Membership & Payments (Week 2 — not built)

| Flow | Status | Where | Notes |
|---|---|---|---|
| Stripe checkout (Free/Pro/Elite) | ❌ | `pricing.tsx` (stub) | `membership_tier` enum exists in the DB; no Stripe integration, no webhook, no checkout flow. |
| Membership gates access/messaging/visibility | ❌ | — | Depends on Stripe integration above. |
| `/pricing` page | ❌ | `pricing.tsx` | Placeholder stub (~26 lines), no real content or functionality. |

## 7. Messaging (done, browser-verified end to end; on `feature/messaging`, not yet merged to `master`)

| Flow | Status | Where | Notes |
|---|---|---|---|
| Realtime conversations | ✅ | `/dashboard/messages` (inbox), `/dashboard/messages/$conversationId` (thread) | 1:1 only (no group chat), open messaging (no connection-request gate for V1). Any signed-in contractor can message any other via a real "Message" button on `/contractor/$slug`, which calls `get_or_create_conversation()` — race-safe (`ON CONFLICT DO NOTHING` + re-select) and idempotent (repeat calls for the same pair return the same conversation, never a duplicate). Messages deliver live via Postgres Changes, inheriting the same RLS that protects direct reads (a participant-OR condition can't be expressed as a client-side filter, so the inbox subscribes unfiltered and relies on RLS to scope events per-subscriber; the thread route uses a plain `conversation_id=eq.` filter). Read receipts ("Sent"→"Seen") and unread counts (computed live, not stored) are both real. To test: sign in as any contractor, visit another contractor's public profile, click "Message". |
| Contact reveal via messaging | ✅ | `get_shared_contact_info()` RPC, surfaced in the thread route | The intended controlled path referenced by §3's "Contact reveal" and the PII security fix's design. A contractor's phone/email only becomes visible to a specific other person once THAT PERSON has clicked "Share my contact info" themselves — sharing is one-directional per person and reads live from `contractor_profiles` on every call (never a frozen snapshot), so an updated phone/email is immediately visible to anyone already shared with, no re-share needed. Both gating conditions (participant-only; only the other side's share unlocks their info, never your own) were independently verified via hostile-client scripting and an adversarial code review. To test: two contractors message each other, each clicks "Share my contact info" independently, confirm each sees the other's real info only after that specific side has shared. |

## 8. Reviews (Week 2 — not built)

| Flow | Status | Where | Notes |
|---|---|---|---|
| Submit a review (verified-connection only) | ❌ | — | No `reviews` table. Decision already locked: reviews only from people who've actually worked together (no anonymous reviews) — enforcement mechanism not designed yet. |
| Display reviews on profile | ❌ | `contractor.$slug.tsx` | No UI section exists. |

## 9. Portfolio / Project Feed (Week 2, optional — not built)

| Flow | Status | Where | Notes |
|---|---|---|---|
| Upload project photos | ❌ | — | No `projects`/`project_media` tables, no upload UI. |
| `/feed` page | ❌ | `feed.tsx` | Placeholder stub (~19 lines). |

## 10. Referrals (parked — explicitly not in V1 scope)

| Flow | Status | Where | Notes |
|---|---|---|---|
| Post/browse referrals | ❌ | `referrals.tsx` | Placeholder stub (~18 lines). Melvin didn't prioritize this — parked on the iteration list, not scheduled. **No lead/RFQ marketplace, ever** — this is not that; a future referral board would be pro-to-pro job-passing, not a paid-leads system, if it's ever built. |

## 11. Admin (verification review done; content moderation not started)

| Flow | Status | Where | Notes |
|---|---|---|---|
| Admin login / access | ✅ | `/admin/*` | The `admin` role and `has_role()` check work at the DB/RLS level, and now also gate a real route group — `src/routes/admin/route.tsx`'s `beforeLoad` checks `user_roles` for `admin`, not just that the user is signed in. Still no way to *grant* the admin role from the app itself — that remains a direct SQL statement (see `TODO.md`). |
| Verification review/approval | ✅ | `/admin/verification` | See §5 — full detail. |
| Content moderation (reviews, profiles) | ❌ | — | Not designed yet. |

---

## Roles & access levels

There are three separate axes of "role" here, and it matters which one you mean — some don't actually restrict anything yet.

### Database access level (Postgres/Supabase — this is what actually enforces security)

| Level | Who | Restrictions |
|---|---|---|
| `anon` (signed out) | Anyone browsing without an account | Reads safe/public fields only (company name, city, trades, verified badge, etc.) via `contractor_profiles_public` + column grants. **Cannot** read phone/email/license/license_state. Cannot write anything. |
| `authenticated` (any signed-in user) | Any logged-in account, regardless of professional category | Full read/write on **their own** `contractor_profiles` row, except the three protected columns below. Can read others' safe fields (directory browsing) but **not** their phone/email/license directly — revoked at the column-grant level. **One controlled exception**: messaging's `get_shared_contact_info()` RPC (§7) exposes another contractor's phone/email, but only once that specific person has independently clicked "Share my contact info" themselves — never automatic, never triggerable by the requester. **Cannot** self-set `verification_status`, `membership_tier`, or `featured` — a DB trigger blocks it on both insert and update. |
| `service_role` | Never exposed to the browser — server-only (Edge Functions, Stripe webhook when built) | Bypasses RLS entirely. Reserved for privileged server-side operations. |

### App-level "professional category" (`user_roles.role`, one per account)

`admin`, `contractor`, `general_contractor`, `architect_engineer`, `supplier`, `developer`, `designer`, `homeowner`

- **Only `admin` currently changes access:** full read/write on every contractor's row, and the only role that can bypass the status-protection trigger to actually set `verified`/`membership_tier`/`featured`. Can **never** be self-granted at signup (`handle_new_user()` whitelists everything else, forcing unexpected values to `contractor`) — the only way to become admin today is a direct SQL grant. An admin UI now exists for *using* the role (§11, `/admin/verification`) — there's just no in-app way to *grant* the role itself yet.
- **The other seven are currently just a descriptive label**, picked at signup. None of them restrict or unlock anything differently from one another right now — they're all "authenticated, non-admin" as far as the security model goes. They exist for future use (e.g. distinguishing homeowners from pros in some later feature) but aren't enforced anywhere yet.

### Membership tier (`membership_tier` on each contractor's profile)

`free`, `pro`, `elite` — a real column, shown as a badge, and boosts search ranking (§4). **Doesn't gate anything yet** — per the plan this should eventually control directory visibility/messaging/access (§6, Week 2), but today it's display-only.

---

## How to use this for testing

Per this project's convention (no automated test suite — `CLAUDE.md`), testing means clicking through at each access level from the Roles section above. For each ✅ flow above, periodically re-verify as:
- **Signed-out** (`anon`)
- **Signed-in, unverified, free tier** — the default state for any new signup today. Note: messaging (§7) has no verification or tier gate at all — any two signed-in accounts at this level can already message each other and reveal contact info, unlike every other flow in this section which is scoped by access level.
- **Signed-in, verified** — now reachable through the real product flow: upload documents on `/dashboard/verification`, submit, then an admin approves at `/admin/verification` (no longer only reachable via a manual DB update)
- **Admin** — sign in as `search-rpc-test-admin@rahul-test-buildconnect.dev` (see `TODO.md` cleanup note — this is throwaway test data, not a real account) and use `/admin/verification`

When a flow's status changes, update its row here in the same commit as the code change — this file should never be more than one commit behind reality.
