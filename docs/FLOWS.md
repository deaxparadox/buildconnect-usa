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
| Forgot password / reset flow | ✅ | `/auth?mode=forgot`, `/auth/reset-password` | Fixed 2026-07-16 (`docs/specs/2026-07-16-forgot-password.md`). "Forgot password?" link on sign-in leads to a minimal email-only form (`resetPasswordForEmail()`), which emails a link to `/auth/reset-password` — that route listens for Supabase's `PASSWORD_RECOVERY` auth event and lets the user set a new password via `updateUser()`. Requires the redirect URL to be allowlisted in Supabase Dashboard → Authentication → URL Configuration for whichever origin is in use. |

## 2. Contractor Profile (own — `/dashboard`)

| Flow | Status | Where | Notes |
|---|---|---|---|
| Load own profile | ✅ | `dashboard.tsx` via `get_own_contractor_profile()` RPC | Handles both an existing profile and a brand-new user with no profile row (fixed 2026-07-07 — the RPC returns an all-null-fields row, not true `null`, for new users; the guard now checks `data?.id`). |
| Edit company info (name, tagline, about, website, contact) | ✅ | `dashboard.tsx` | |
| Select city (combobox) | ✅ | `dashboard.tsx` | Against the normalized `cities` table (Task 10 of the directory-search plan). |
| Select trades (multi-select checkboxes) | ⚠️ | `dashboard.tsx` | Works correctly, but only 22 trades are seeded in the live database — **not the ~45 Melvin requested** (confirmed via a live query, 2026-07-15, external issue report). Real seed-data gap, not a code bug — see `TODO.md`. |
| Upload company logo | ✅ | `dashboard.tsx`, `logos` storage bucket | Fixed 2026-07-07 — `upsert:true` needs `SELECT` on `storage.objects`, which the bucket's RLS never granted the owner; added. |
| Upload cover photo | ✅ | `dashboard/index.tsx`, `covers` storage bucket | Done 2026-07-15 (Company Profile Polish), merged to `master`. `cover_url` existed as a DB column with zero UI before this. Real-browser QA found the same `upsert:true`-needs-`SELECT`-on-`storage.objects` bug the logo bucket already had once (fixed in `20260715100100_covers_owner_select.sql`), plus a missing `cover_url` column grant on `contractor_profiles` narrowed by an earlier, unrelated Stripe migration (fixed in `20260715100200_contractor_profiles_cover_url_grant.sql`). |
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
| Cover photo banner | ✅ | `contractor.$slug.tsx` | Done 2026-07-15 (Company Profile Polish), merged to `master`. Conditional on `cover_url` being set — a contractor with no cover photo renders the exact same header as before this feature (byte-identical, verified in review). When set, a full-width banner renders above the header with the logo overlapping the seam. |
| Contact reveal (phone/email) | ✅ | `contractor.$slug.tsx` (Message button) → `/dashboard/messages/$conversationId` | The old placeholder text is gone — a real "Message" button now leads into the messaging thread, where contact info reveals only via each side's own explicit "Share my contact info" action (§7). Raw contact columns still aren't readable by anyone but the owner/admin directly (the PII security fix) — messaging's `get_shared_contact_info()` RPC is the sole controlled exception. |
| Project showcase on profile | ✅ | `contractor.$slug.tsx`, `ContractorProjectsSection`, `get_projects_for_contractor()` RPC | The old placeholder text is gone. See §9 — done, browser-verified, merged to `master`. |

## 4. Directory & Search (`/contractors`)

| Flow | Status | Where | Notes |
|---|---|---|---|
| Browse all contractors | ✅ | `contractors.tsx` | Via `search_contractors` RPC. |
| Filter by trade (multi-select) | ⚠️ | `contractors.tsx` | OR-matching across selected trades, no duplicate rows (uses `EXISTS`, not a join). Only 22 of ~45 expected trades exist to filter by — see the same seed-data gap noted in §2. |
| Filter by city | ✅ | `contractors.tsx` | Against the normalized `cities` table, not free-text matching. |
| Search by company name | ✅ | `contractors.tsx` | Case-insensitive substring match. No debounce yet — fires on every keystroke (tracked as a minor follow-up, not blocking). |
| Sort (relevant / newest / alphabetical) | ✅ | `contractors.tsx` | "Relevant" and all other sorts still rank verified-then-featured first, by design. |
| Numbered pagination | ✅ | `contractors.tsx` | Deterministic (uses the row's own `id` as a final tiebreaker so results don't shift between pages). Renders every page as a link — fine at current scale, would need windowing (first/prev/…/last) before real volume. |
| Mobile filter sheet | ✅ | `contractors.tsx` | Same `FilterBar` reused in a bottom sheet under `md` breakpoint. |
| URL is shareable/bookmarkable | ✅ | `contractors.tsx` | Filters live in the URL as human-readable, comma-separated params (e.g. `?trades=framing,roofing&city=los-angeles`), not JSON-encoded. |
| Directory visibility gated by membership tier | ✅ | `contractors.tsx`, `search_contractors` RPC, `get_public_contractor_by_slug` RPC | Browsing/searching the directory (this page) requires Pro or Elite — Free tier sees an "Upgrade to browse the directory" prompt instead of results, enforced at the data layer (RPC + revoked base-table/view grants), not just the UI. **Individual profile pages remain public** — `/contractor/$slug` is reachable and shows safe fields to anyone, signed in or not, regardless of tier; only the aggregate directory listing is gated. Verified end-to-end 2026-07-11 (Task 12) with a genuinely fresh Free-tier signup seeing the gate, then the same account seeing real results immediately after a real Stripe test-mode upgrade to Pro. |
| Featured/verified boost | ✅ | `search_contractors` RPC | `featured` is admin-only-settable (protected by the DB trigger); ranking logic verified via hostile-client scripting with a real differentiator test (verified-not-featured outranks featured-not-verified). |

## 5. Verification (all 3 sub-projects done and merged to `master`)

| Flow | Status | Where | Notes |
|---|---|---|---|
| License + responsible-person ID upload + submit for review | ✅ | `/dashboard/verification` | Contractor uploads 4 required docs (CSLB license, qualifying-person ID, contractor's bond, workers' comp — or a self-declared exemption) + 2 optional trust signals, then submits via `submit_for_verification()` RPC, which server-side-validates completeness and flips `verification_status` to `pending`. Replacing a document supersedes (not deletes) the old row, and is blocked outright once `pending` (owner regains edit access only after an admin decides). To test: sign up, save a company name on `/dashboard`, go to `/dashboard/verification`, upload each slot, submit. |
| AI first-pass document check | ✅ | `supabase/functions/verify-documents-ai`, surfaced in `/admin/verification/$contractorId` | Sub-project 2 of 3. When a contractor submits for review, a DB trigger + Database Webhook fires the `verify-documents-ai` Edge Function, which reads each active document from Storage, verifies it belongs to that contractor (`file_path` must start with their own `user_id`), and calls Gemini 2.5 Flash to extract fields and flag `doc_type_mismatch`/`license_number_mismatch`/`expired` (license-number comparison normalizes both sides, including stripping a typed `"CSLB"` prefix, before comparing). Results land in `verification_document_ai_results` (zero grant to `authenticated`/`anon` — admin-only via `admin_get_verification_detail()`, confirmed via a direct hostile API call returning 403 from a contractor's own account). The admin detail page shows "AI check in progress…", extracted fields + flags, or a failure message per document, with a "Re-run AI check" button (shown when a result is missing or failed). Full end-to-end browser-verified: a deliberate license-number mismatch flags correctly, a genuine match with cosmetic formatting differences does not false-flag, and approve/reject are unaffected either way. To test: on `master`, sign in as `search-rpc-test-admin@rahul-test-buildconnect.dev`, open any pending contractor's detail page. |
| Admin review panel | ✅ | `/admin/verification`, `/admin/verification/$contractorId` | Role-gated (not just auth-gated — `beforeLoad` checks `user_roles` for `admin`, redirects non-admins to `/`). Pending/History tabs list submissions via `admin_list_verification_queue()`; the detail page shows the typed license number/state alongside inline document previews (signed URLs) via `admin_get_verification_detail()`, and lets the admin Approve (`admin_approve_verification()` — cross-checks every required document against real Supabase Storage objects, not just row presence) or Reject with a required reason (`admin_reject_verification()`, shown back to the contractor on `/dashboard/verification`). To test: sign in as an admin, click "Admin" in the header nav (visible only to admins). |
| Verified badge assignment | ✅ | `admin_approve_verification()` RPC | The admin panel above is now the sanctioned path to `verified`/`rejected` — a raw client `UPDATE` to `verification_status` remains fully blocked for non-admins in every case except the one narrow RPC-driven `pending` transition, verified via hostile-client scripting after all admin-panel frontend work landed. |

## 6. Membership & Payments (done, browser-verified end to end, merged to `master`)

| Flow | Status | Where | Notes |
|---|---|---|---|
| `/pricing` page | ✅ | `pricing.tsx` | Real Free/Pro/Elite plan cards, shows the signed-in user's current tier, "Upgrade to Pro/Elite" buttons for signed-in non-current tiers, "Sign up to upgrade" for signed-out visitors. Prices are explicit placeholders pending Melvin's final confirm (see `docs/specs/2026-07-10-stripe-memberships.md`). |
| Stripe Checkout (Free/Pro/Elite) | ✅ | `supabase/functions/create-checkout-session`, `pricing.tsx` | Clicking "Upgrade to Pro/Elite" calls the Edge Function (Prices resolved by `lookup_key`, not hardcoded IDs, so swapping to Melvin's live Stripe account later is a config change), which returns a real hosted `checkout.stripe.com` URL. Verified 2026-07-11 (Task 12) with a real test-mode payment (`4242 4242 4242 4242`) as a genuinely fresh contractor, landing back on `/dashboard?checkout=success`. |
| `stripe-webhook` Edge Function (grant + revert) | ✅ | `supabase/functions/stripe-webhook`, `sync_membership_from_stripe()` RPC | Re-fetches live subscription state from Stripe's API (not the event payload) before syncing, closing Stripe's documented out-of-order-delivery risk. The RPC is `service_role`-only — no `authenticated` grant, so a contractor can never call it directly to self-grant a tier. Real DB-verified proof both directions: `checkout.session.completed` flips `membership_tier` to `pro`/`elite` (confirmed live 2026-07-11, Task 12: tier showed on the dashboard within seconds of redirect, no manual refresh needed to trigger it); a real Stripe Customer Portal cancellation flips it back to `free` (independently DB-verified during Task 7's build with real `SELECT` proof, not just a `200` response). |
| Stripe Customer/Billing Portal ("Manage membership") | ✅ | `supabase/functions/create-portal-session`, dashboard Membership card | Pro/Elite members see a "Manage membership" action that opens a real `billing.stripe.com` portal session. Verified during Task 9's build (reached a genuine portal session); the full cancel-in-portal → webhook → revert-to-`free` cycle was separately DB-verified with real `SELECT` proof during Task 7's build. A follow-up real-user test pass (`docs/TEST-SHEET-2026-07-11-stripe-memberships.md`, §E) clicked through a real cancellation in the actual portal — found the portal only offers "cancel at period end" (no immediate-cancel self-service option), so the tier correctly stayed at the paid level through the rest of that session rather than reverting instantly; this is intentional, correct SaaS behavior (a paying customer keeps access through the period they already paid for), not a gap. |
| Membership gates directory + messaging | ✅ | see §4 and §7 | Directory browsing/search and starting a new conversation both require Pro/Elite; replying to an existing conversation and viewing individual public profiles stay open to all tiers, including signed-out for profiles. |

Not yet built: any Elite-only perk. `featured` (§4's "Featured/verified boost") is a fully separate, admin-only-set flag — nothing in the webhook or anywhere else sets it based on `membership_tier`, so an Elite subscription does **not** currently grant featured placement despite `pricing.tsx` originally implying it (caught in whole-branch review, copy corrected 2026-07-11 — Elite's listed value today is "everything in Pro" plus status framing only, no functional differentiator yet). Also not built: any in-app way to downgrade/upgrade between Pro and Elite without going through the portal's own plan-switch UI (untested here, not part of this task's scope).

## 7. Messaging (done, browser-verified end to end, merged to `master`)

| Flow | Status | Where | Notes |
|---|---|---|---|
| Realtime conversations | ✅ | `/dashboard/messages` (inbox), `/dashboard/messages/$conversationId` (thread) | 1:1 only (no group chat). **Conversation-initiation is now Pro/Elite-gated** (added by Stripe memberships, after this row was first written) — a Free-tier contractor sees "Upgrade to message contractors" instead of a working "Message" button on another contractor's public profile. **Replying to (or reopening) an existing conversation stays open to every tier, including Free** — the gate only blocks the genuine first `INSERT` creating a new conversation row; an existing-pair lookup happens before any tier check, verified via hostile-client scripting (Free blocked from initiating to Pro; Pro can initiate to Free; Free can still reopen/reply to that same conversation; Free blocked from initiating to a second contractor with no prior conversation). Calls `get_or_create_conversation()` — race-safe (`ON CONFLICT DO NOTHING` + re-select) and idempotent. Messages deliver live via Postgres Changes, inheriting the same RLS that protects direct reads (a participant-OR condition can't be expressed as a client-side filter, so the inbox subscribes unfiltered and relies on RLS to scope events per-subscriber; the thread route uses a plain `conversation_id=eq.` filter). Read receipts ("Sent"→"Seen") and unread counts (computed live, not stored) are both real. Verified end-to-end 2026-07-11 (Task 12) as a genuine cross-account fresh-user test: a Pro-tier contractor messaged a Free-tier contractor (allowed — the sender is gated, not the recipient), the Free-tier recipient received it live and replied successfully (reply always allowed). To test: sign in as a Pro/Elite contractor, visit another contractor's public profile, click "Message". **Fixed 2026-07-16** (`docs/specs/2026-07-16-messaging-empty-state-copy.md`): the inbox's empty state now checks `useOwnMembershipTier()` — Free/no-tier viewers see "Upgrade to message contractors" linking to `/pricing`, Pro/Elite viewers see the original "Message a contractor from their profile to start one." |
| Contact reveal via messaging | ✅ | `get_shared_contact_info()` RPC, surfaced in the thread route | The intended controlled path referenced by §3's "Contact reveal" and the PII security fix's design. A contractor's phone/email only becomes visible to a specific other person once THAT PERSON has clicked "Share my contact info" themselves — sharing is one-directional per person and reads live from `contractor_profiles` on every call (never a frozen snapshot), so an updated phone/email is immediately visible to anyone already shared with, no re-share needed. Both gating conditions (participant-only; only the other side's share unlocks their info, never your own) were independently verified via hostile-client scripting and an adversarial code review. To test: two contractors message each other, each clicks "Share my contact info" independently, confirm each sees the other's real info only after that specific side has shared. |

## 8. Reviews (done, browser-verified end to end, merged to `master`)

| Flow | Status | Where | Notes |
|---|---|---|---|
| Submit a review (verified-connection only) | ✅ | `contractor.$slug.tsx`, `submit_review()` RPC | "Verified connection" = both people have actually exchanged at least one message in their conversation — not merely that a conversation row exists, so a Pro clicking "Message" once doesn't unlock reviewing someone who never replied. Enforced by `has_exchanged_messages()` (shared with the "my review status" check below, so the two paths can never drift apart). Star rating (1-5) + required comment. **Not gated by membership tier** — a Free-tier contractor can both write and receive reviews, same as replying to a message. |
| Edit own review | ✅ | same composer, `submit_review()` RPC | Submitting again while a review already exists updates it in place (`ON CONFLICT DO UPDATE`, not a second row) — an "(edited)" marker shows once `updated_at` differs from `created_at`. |
| Delete own review | ✅ | `delete_review()` RPC | Found and fixed a real bug during browser verification: the original design used a plain RLS `DELETE` policy, but Postgres requires a matching `SELECT`/`ALL` policy in addition to a `DELETE` policy for any row-filtering delete (confirmed against the official Postgres docs) — every delete looked successful but silently affected zero rows. Replaced with a `SECURITY DEFINER` RPC rather than adding a `SELECT` policy, keeping the table's "zero direct grants at all" design intact. |
| Admin can delete any review (moderation backstop) | ✅ | `delete_review()` RPC, "Remove (admin)" action in the reviews list | Same RPC as the owner-delete path, authorized via `has_role(admin)` instead of authorship. No approval queue, no admin-edit — delete-only, per the agreed V1 scope. |
| Display reviews + average rating on profile | ✅ | `contractor.$slug.tsx`, `get_reviews_for_contractor()` RPC | Ungated — visible to signed-out visitors too, same trust level as the rest of the public profile. A reviewer with no `contractor_profiles` row (possible — signup doesn't create one automatically) shows as "A BuildConnect member" instead of a broken/blank name. A rating summary (average + count, or "No reviews yet") shows near the profile header. |

Not yet built: sub-category ratings (just one overall 1-5 star, no quality/communication/timeliness breakdown), review notifications, a rating badge on directory cards (§4), pagination (not needed at current review volumes).

To test: two contractors need a **real two-way message exchange** first (§7) before either can review the other — one side clicking "Message" with no reply is not enough, and this is enforced server-side, not just hidden in the UI. Sign in as either account, visit the other's profile, submit/edit/delete a review; sign in as `search-rpc-test-admin@rahul-test-buildconnect.dev` to see the "Remove (admin)" action on someone else's review.

## 9. Portfolio (done, browser-verified end to end, merged to `master`) / Project Feed (Week 2, optional — not built)

| Flow | Status | Where | Notes |
|---|---|---|---|
| Upload project photos + create project | ✅ | `/dashboard/portfolio`, `create_project()` RPC, `project-photos` Storage bucket | Owner-only. Title required, description optional, 1-5 photos per project, max 10 projects per contractor (form replaced by a "reached the maximum" message at the cap). Every photo URL is verified against a real `storage.objects` row the caller owns (folder-scoped by `user_id`) before being trusted — closes a path-traversal/double-delimiter bypass found and fixed during implementation (see `docs/specs/2026-07-14-portfolio.md`). |
| Delete own project / own photo | ✅ | `/dashboard/portfolio`, `delete_project()` / `delete_project_photo()` RPCs | Owner-only (resolved via `contractor_profiles.user_id`, same pattern both RPCs share). No floor enforced on a project's photo count — deleting down to zero photos leaves an empty gallery rather than being blocked, an accepted known limitation. |
| Display projects on public profile | ✅ | `contractor.$slug.tsx`, `ContractorProjectsSection`, `get_projects_for_contractor()` RPC | Ungated — visible to signed-out visitors too, same trust level as the rest of the public profile (reviews, trades). Newest project first (server-side `order by created_at desc`, genuinely `SETOF` — no composite-null footgun for a zero-project contractor, just an empty array rendering "No projects yet."). Clicking a photo thumbnail opens the full-size image in a new tab. |
| Admin can delete any project (moderation backstop) | ✅ | `delete_project()` RPC, "Remove (admin)" action in the public profile's Projects section | Same RPC as the owner-delete path, authorized via `has_role(admin)` instead of ownership. Delete-only, no approval queue, no photo-level admin delete on the public page (the owner's own `/dashboard/portfolio` page already covers per-photo removal for their own content) — same minimum-scope pattern as §8's review moderation. |
| `/feed` page | ✅ | `feed.tsx`, `src/components/project-feed-card.tsx`, `get_project_feed()` RPC, `toggle_project_like()` RPC, `post_project_comment()`/`get_project_comments()`/`delete_project_comment()` RPCs, `toggle_project_save()`/`get_saved_projects()` RPCs | Aggregates all contractors' projects into one paginated, ungated feed (open to signed-out visitors too), newest first, via keyset pagination + infinite scroll. Sub-project 1, core browsing, fixed 2026-07-17 (`docs/specs/2026-07-17-project-feed-core.md`). Sub-project 2, likes, added 2026-07-17 (`docs/specs/2026-07-17-project-feed-likes.md`) -- like count visible to everyone, toggling requires sign-in (rejected server-side for a signed-out caller, not just hidden client-side). Sub-project 3, comments, added 2026-07-17 (`docs/specs/2026-07-17-project-feed-comments.md`) -- comment thread visible to everyone (collapsed by default, "View comments" expands it), posting requires sign-in (rejected server-side), delete is author-or-admin only. Sub-project 4, saves, added 2026-07-18 (`docs/specs/2026-07-18-project-feed-saves.md`) -- private save/unsave toggle (no visible count, unlike likes), signed-out visitors see no save control at all, saved projects viewable at `/dashboard/saved` (new dashboard sub-nav tab). **Series complete.** Per-card like/comment/save logic now lives in a shared `ProjectFeedCard` component, reused by both `/feed` and `/dashboard/saved`. |
| `/dashboard/saved` page | ✅ | `saved.tsx`, `src/components/project-feed-card.tsx`, `get_saved_projects()` RPC | Owner-only view of your currently-saved projects (5th dashboard sub-nav tab, alongside Profile/Verification/Portfolio/Messages), most-recently-saved first. Unsaving a project from this page removes it from the list immediately (unlike `/feed`, where the card just updates in place). Added 2026-07-18 as part of the Project Feed saves sub-project. |

Not yet built: reordering photos within a project (upload order is fixed), editing a project's title/description after creation (delete-and-recreate only), any admin photo-level delete on the public page.

To test: sign in as any contractor, go to `/dashboard/portfolio`, add/delete a project and its photos; sign out and visit that contractor's public profile to confirm the same projects display with titles/descriptions/thumbnails, newest first; sign in as `search-rpc-test-admin@rahul-test-buildconnect.dev` and visit any contractor's profile to see the "Remove (admin)" action on someone else's project.

## 10. Referrals (parked — explicitly not in V1 scope)

| Flow | Status | Where | Notes |
|---|---|---|---|
| Post/browse referrals | ❌ | `referrals.tsx` | Placeholder stub (~18 lines). Melvin didn't prioritize this — parked on the iteration list, not scheduled. **No lead/RFQ marketplace, ever** — this is not that; a future referral board would be pro-to-pro job-passing, not a paid-leads system, if it's ever built. |

## 11. Admin (verification review + overview + unified moderation + user management done; profile moderation not started)

| Flow | Status | Where | Notes |
|---|---|---|---|
| Admin login / access | ✅ | `/admin/*` | The `admin` role and `has_role()` check work at the DB/RLS level, and gate a real route group — `src/routes/admin/route.tsx`'s `beforeLoad` checks `user_roles` for `admin`, not just that the user is signed in. `SiteHeader` now shows an "Admin" link (via `useIsAdmin()`) when signed in as an admin — fixed 2026-07-16 (`docs/specs/2026-07-16-nav-consolidation.md`), now pointing to the overview page (`/admin`) rather than straight to `/admin/verification` — fixed 2026-07-19 alongside the overview page below. Still no way to *grant* the admin role from the app itself — that remains a direct SQL statement (see `TODO.md`). |
| Admin overview | ✅ | `/admin` (bare landing page), `admin_get_overview_stats()` RPC | Added 2026-07-19 (`docs/specs/2026-07-19-admin-overview-page.md`). Pending-verification count (linking to `/admin/verification`), verification-status breakdown, membership-tier breakdown, reviews/projects totals. No engagement counts (likes/comments/saves) shown — deliberately deferred until there's real (non-test) traffic worth measuring. |
| Admin moderation view | ✅ | `/admin/moderation`, `admin_list_all_reviews()`/`admin_list_all_projects()` RPCs | Added 2026-07-19 (`docs/specs/2026-07-19-admin-moderation-view.md`). Cross-contractor list of every review and every project on the platform, with a client-side company-name filter and delete buttons reusing the existing `delete_review()`/`delete_project()` RPCs as-is — no new delete logic, just a way to find content across every contractor instead of visiting each profile individually. A 3-tab sub-nav (Overview \| Verification \| Moderation) now sits atop every `/admin/*` page. |
| Verification review/approval | ✅ | `/admin/verification` | See §5 — full detail. |
| Content moderation (reviews) | ✅ | "Remove (admin)" action on `contractor.$slug.tsx`'s reviews list, or from `/admin/moderation`; `delete_review()` RPC | Delete-only backstop, no approval queue — see §8. |
| Content moderation (projects) | ✅ | "Remove (admin)" action on `contractor.$slug.tsx`'s Projects section, or from `/admin/moderation`; `delete_project()` RPC | Delete-only backstop, no approval queue — see §9. Merged to `master`. |
| Content moderation (profiles) | ❌ | — | Not designed yet. |
| User search/management screen | ✅ | `/admin/users`, `admin_list_contractors()`/`admin_set_membership_tier()`/`admin_set_featured()` RPCs | Added 2026-07-20 (`docs/specs/2026-07-20-admin-user-management.md`) — the final piece of ISSUE-17. Lists every contractor, filterable by company name, account (login) email, or public contact email. Lets an admin manually set membership tier (Free/Pro/Elite) and the `featured` flag directly — both already-locked-down columns the status-protection trigger explicitly exempts admin-initiated changes for, not a new bypass. **Manually overriding tier bypasses the normal Stripe checkout flow** — a future Stripe webhook event for that contractor (renewal, cancellation, etc.) can silently revert the override; the page shows a visible warning about this. A 4th sub-nav tab (Overview \| Verification \| Moderation \| Users) now sits atop every `/admin/*` page. |

---

## Roles & access levels

There are three separate axes of "role" here, and it matters which one you mean — some don't actually restrict anything yet.

### Database access level (Postgres/Supabase — this is what actually enforces security)

| Level | Who | Restrictions |
|---|---|---|
| `anon` (signed out) | Anyone browsing without an account | Reads safe/public fields only (company name, city, trades, verified badge, etc.) via `contractor_profiles_public` + column grants. **Cannot** read phone/email/license/license_state. Cannot write anything. |
| `authenticated` (any signed-in user) | Any logged-in account, regardless of professional category | Full read/write on **their own** `contractor_profiles` row, except the three protected columns below. Can read others' safe fields (directory browsing) but **not** their phone/email/license directly — revoked at the column-grant level. **One controlled exception**: messaging's `get_shared_contact_info()` RPC (§7) exposes another contractor's phone/email, but only once that specific person has independently clicked "Share my contact info" themselves — never automatic, never triggerable by the requester. **Cannot** self-set `verification_status`, `membership_tier`, or `featured` — a DB trigger blocks it on both insert and update. |
| `service_role` | Never exposed to the browser — server-only (Edge Functions, e.g. `stripe-webhook`, `verify-documents-ai`) | Bypasses RLS entirely. Reserved for privileged server-side operations — e.g. the only role that can call `sync_membership_from_stripe()` to set `membership_tier`. |

### App-level "professional category" (`user_roles.role`, one per account)

`admin`, `contractor`, `general_contractor`, `architect_engineer`, `supplier`, `developer`, `designer`, `homeowner`

- **Only `admin` currently changes access:** full read/write on every contractor's row, and the only role that can bypass the status-protection trigger to actually set `verified`/`membership_tier`/`featured`. Can **never** be self-granted at signup (`handle_new_user()` whitelists everything else, forcing unexpected values to `contractor`) — the only way to become admin today is a direct SQL grant. An admin UI now exists for *using* the role (§11, `/admin/verification`) — there's just no in-app way to *grant* the role itself yet.
- **The other seven are currently just a descriptive label**, picked at signup. None of them restrict or unlock anything differently from one another right now — they're all "authenticated, non-admin" as far as the security model goes. They exist for future use (e.g. distinguishing homeowners from pros in some later feature) but aren't enforced anywhere yet.

### Membership tier (`membership_tier` on each contractor's profile)

`free`, `pro`, `elite` — a real column, shown as a badge, boosts search ranking (§4), and (since Stripe memberships, §6) **now actually gates access**: `free` cannot browse/search the directory (§4) or start a new conversation (§7) — only reply to one already started with them. `pro`/`elite` unlock both. Set only by the `stripe-webhook` Edge Function via the `service_role`-only `sync_membership_from_stripe()` RPC — never client-writable (protected by the same trigger as `verification_status`/`featured`).

---

## How to use this for testing

Per this project's convention (no automated test suite — `CLAUDE.md`), testing means clicking through at each access level from the Roles section above. For each ✅ flow above, periodically re-verify as:
- **Signed-out** (`anon`)
- **Signed-in, unverified, free tier** — the default state for any new signup today. Cannot browse the directory (§4) or start a new conversation (§7) — sees "Upgrade to browse"/"Upgrade to message contractors" prompts instead. Can still reply to a conversation someone else already started with them, and reveal contact info within it. **Reviews are not tier-gated** (§8) — a Free-tier contractor can write and receive reviews the same as Pro/Elite, as long as they've genuinely exchanged messages with the other person.
- **Signed-in, Pro or Elite** — reachable via `/pricing` → real Stripe Checkout (test card `4242 4242 4242 4242` in test mode). Unlocks directory browsing/search and starting new conversations. Canceling via the dashboard's "Manage membership" → Stripe Billing Portal is webhook-driven, but the portal only offers "cancel at period end" (no immediate-cancel option) — the tier stays at the paid level until the period actually elapses, then reverts to Free automatically, not instantly on clicking cancel.
- **Signed-in, verified** — now reachable through the real product flow: upload documents on `/dashboard/verification`, submit, then an admin approves at `/admin/verification` (no longer only reachable via a manual DB update). Independent axis from membership tier — a contractor can be verified-and-Free or unverified-and-Pro.
- **Admin** — sign in as `search-rpc-test-admin@rahul-test-buildconnect.dev` (see `TODO.md` cleanup note — this is throwaway test data, not a real account) and use `/admin/verification`

When a flow's status changes, update its row here in the same commit as the code change — this file should never be more than one commit behind reality.
