# BuildConnect USA — Product & Engineering Analysis

**Analyst role:** Engineer + Product Owner review
**Date:** 2026-07-02
**Codebase:** `melvin-build-connect-pro` (Lovable project, TanStack Start + Lovable Cloud/Supabase)
**Source reviewed:** full `src/` tree, all 4 Supabase migrations, `.lovable/plan.md`, and the Lovable build conversation with Melvin.

---

## 1. Executive summary

**What it is:** BuildConnect USA is a **verified contractor network** for the U.S. construction industry — "LinkedIn + Houzz + Yelp for the trades." Contractors, GCs, architects/engineers, designers, suppliers, developers, and homeowners get company profiles, a searchable directory, a project showcase feed, a referral/job board, reviews, messaging, and paid memberships (Free / Pro $99 / Elite $299).

**Where it actually is today:** The project is at the **end of Phase 1** of a 5-phase plan. What genuinely works: **the landing page, auth (email + Google), the contractor profile editor, and the public profile page.** Everything else the marketing promises — directory search, the feed, referrals, reviews, messaging, payments, verification, admin — is **a placeholder page or not built at all.**

**The honest status line:** This is a **polished vertical slice (~20–25% of the described product)**, not a working network yet. The foundation is solid and the right decisions were made (RLS, roles in a separate table, SEO-friendly public pages). But there are **three critical security holes** that must be fixed before real users touch it (see §7) — most importantly, **anyone can self-register as `admin`, and any contractor can grant themselves the "verified" badge and "Elite" tier for free.** The verified badge is the entire trust proposition, and right now it's forgeable.

---

## 2. The product vision (what Melvin asked for)

From the original prompt + the Lovable plan, the intended platform lets construction pros:

- Create professional **company profiles** (logo, about, license, insurance, service areas, socials).
- **Showcase completed projects** (photos, before/after, jobsite updates) in a social feed.
- Be **found** in a searchable, SEO-friendly directory by trade + city + license status.
- **Get verified** (license/insurance/business-license reviewed by admins → trust badge).
- **Refer and win jobs** via a referral/job board.
- Build reputation through **project-based reviews**.
- **Message** each other 1:1.
- Pay for **memberships** (Free / Pro / Elite) that unlock the badge, ranking boost, upload limits, lead alerts, analytics.

Melvin's one concrete change request during the build was to **expand the trade list** (he sent ~30 trades: Surveyor, Structural/Civil/Geotechnical Engineer, Demolition, Grading & Excavation, Shoring, Waterproofing, Stucco, Siding, Fire Sprinklers, Drywall, Finish Carpentry, Cabinets, Countertops, Glass, Garage Doors, Masonry, Fireplace, Fencing, Swimming Pool, Solar, Back-Up Power, Low Voltage, …). Lovable added 23, total now **45 trades**.

---

## 3. Architecture & stack

| Layer | Choice | Notes |
|---|---|---|
| Framework | **TanStack Start** (React 19) + Vite 8 | File-based routing (`src/routes/`), SSR for SEO on public pages. |
| Styling | Tailwind v4 + shadcn/ui (Radix) | Full UI-primitive library already vendored in `src/components/ui/`. Design system = black/steel/gold, `Oswald` display + `Inter` body. |
| Backend | **Lovable Cloud = Supabase** | Postgres + Auth + Storage + (future) edge functions. No separate API server. |
| Data access | `@supabase/supabase-js` directly from the client | No backend API layer — the browser talks to Postgres through RLS. This makes **Row-Level Security the entire security model.** |
| Auth | Supabase email/password + Google OAuth (via `@lovable.dev/cloud-auth-js`) | Session in `localStorage`, `_authenticated` route guard via `beforeLoad`. |
| State/data | TanStack Query | Caching + SSR hydration. |

**Key architectural consequence:** because the client hits Postgres directly, **every security guarantee lives in RLS policies and column grants.** There is no server-side business-logic layer to enforce "only admins can verify" — so any such rule must be encoded in the database, or added as an edge function. This is where the current critical bugs come from (§7).

---

## 4. Data model — current state

**Tables that exist** (migrations `20260626` + `20260629`):

- `profiles` — 1:1 with `auth.users` (name, avatar, headline, city/state). Public read.
- `user_roles` — enum `app_role`: `admin | contractor | general_contractor | architect_engineer | supplier | developer | designer | homeowner`. Roles kept **out** of `profiles` (correct pattern). `has_role()` security-definer function.
- `trades` — 45 seeded trades. Public read.
- `contractor_profiles` — the core company record (company info, license, insurance/bonded flags, socials, `verification_status`, `membership_tier`, `featured`). Owner-all + admin-all RLS.
- `contractor_trades` — M:N join contractor↔trade.
- `contractor_profiles_public` — a **view** exposing only non-sensitive columns (no phone/email/license), so anon visitors can browse without seeing contact PII.

Storage buckets referenced in code: **`logos`** (public, used by dashboard) and **`verification-docs`** (private, RLS by user folder) — though no UI uploads verification docs yet.

**Tables that DON'T exist yet** (needed for Phases 2–4):

`projects`, `project_media`, `project_likes/comments/saves`, `referrals`, `referral_responses`, `reviews`, `conversations` + `messages`, `subscriptions`/`billing`, `verification_documents`, `notifications`, `connections/follows`, `leads/RFQs`.

---

## 5. Feature inventory — built vs. stub vs. missing

| Feature | Route / file | Status | Reality |
|---|---|---|---|
| Landing page (hero, trades, how-it-works, benefits, showcase, pricing, testimonials, FAQ, footer) | `routes/index.tsx` (560 ln) | ✅ **Built** | Complete, polished. All content is **hardcoded** (stats "2,400+ pros / 18K posts", testimonials, plan features are static). |
| Auth — email/password + Google | `routes/auth.tsx` | ✅ **Built** | Works. Signup captures role. ⚠️ role is client-controlled (see §7). Email-confirmation behavior depends on Supabase project settings. |
| Route guard | `routes/_authenticated/route.tsx` | ✅ **Built** | `beforeLoad` redirects unauthenticated users to `/auth`. |
| Contractor profile editor | `routes/_authenticated/dashboard.tsx` (354 ln) | ✅ **Built** | Company info, license/insurance, socials, **logo upload**, trade multi-select, upsert + trade sync. Solid. |
| Public contractor profile | `routes/contractor.$slug.tsx` | ✅ **Built** | Reads public view; **gates phone/email/license behind sign-in**. Projects section is a "coming soon" note. |
| Contractor **directory / search** | `routes/contractors.tsx` | 🔸 **Stub** | Static placeholder with a **disabled** search box. "Launches in Phase 2." No query, no filters, no results. |
| Project **feed** | `routes/feed.tsx` | 🔸 **Stub** | One paragraph. "Launches in Phase 2." |
| **Referral** board | `routes/referrals.tsx` | 🔸 **Stub** | One paragraph. "Launches in Phase 3." |
| **Pricing** page | `routes/pricing.tsx` | 🔸 **Stub** | Redirects to landing `#pricing`. "Stripe launches in Phase 4." |
| Project posts / showcase | — | ❌ **Missing** | No table, no upload, no feed. |
| Reviews & ratings | — | ❌ **Missing** | Promised in FAQ; nothing exists. |
| 1:1 Messaging | — | ❌ **Missing** | Planned Phase 3. |
| Memberships / Stripe / gating | — | ❌ **Missing** | Plans are cosmetic. No checkout, no entitlement enforcement. |
| Verification workflow (doc upload → admin review → badge) | — | ❌ **Missing** | Bucket + storage RLS exist; **no upload UI and no admin review UI.** Badge is currently self-settable (§7). |
| **Admin dashboard** | — | ❌ **Missing** | No `/admin` route despite the plan and FAQ ("our admin team reviews each document"). |
| Notifications / email | — | ❌ **Missing** | Planned Phase 4. |
| SEO directory URLs `/contractors/$trade/$city` | — | ❌ **Missing** | Planned; not created. Big organic-acquisition opportunity. |

---

## 6. What it will take to be a full working product

> ⚠️ **Roadmap superseded — background only.** This phase plan predates Melvin's confirmed decisions in `V1-DECISIONS-AND-SCOPE.md` (2026-07-04), which is the live plan/priority order. Notably: **no lead/RFQ marketplace, ever** (see §8 item 1 and §9 item 7 below, both contradicted). The technical breakdown of individual features here is still useful reference; the phase grouping and sequencing is not.

Grouped by the plan's phases, with the concrete engineering work each needs.

### Phase 2 — Directory + Project Showcase (the next real milestone)
- **Directory search:** query `contractor_profiles_public` with filters (trade via `contractor_trades`, city/state, `verification_status`, `membership_tier`, years in business). Add pagination + sort (featured/verified first). Wire the currently-disabled search box.
- **SEO directory pages:** `/contractors/$trade/$city` server-rendered with per-page `<title>`/og tags. This is the primary organic growth channel — worth prioritizing.
- **Projects:** new tables `projects` + `project_media`; `projects` storage bucket; upload UI (multi-image, before/after); render a gallery on the contractor profile (replaces the "coming soon" block) and a global `/feed`.
- **Social primitives:** likes / comments / saves (tables + RLS + optimistic UI).

### Phase 3 — Referrals + Reviews + Messaging
- **Referrals:** `referrals` + `referral_responses`; post/browse/filter by trade+city; status Open/Filled/Closed; SEO URL `/referrals/$city-$trade`.
- **Reviews:** `reviews` table tied to a contractor (ideally to a **verified project or transaction** to prevent fake reviews); star aggregate on profile.
- **Messaging:** `conversations` + `messages`; Supabase Realtime channels; unread counts. This is where **contact-gating** should really live (reveal via message, not raw phone scrape — see §7).

### Phase 4 — Membership + Verification + Admin
- **Stripe** (Lovable's built-in payments): Free/Pro/Elite; a `subscriptions` table fed by **webhook** (never client-set). Entitlements enforced in RLS/edge functions: badge eligibility, upload limits, ranking boost, lead alerts, analytics.
- **Verification workflow:** doc-upload UI → `verification_documents` → admin review → sets `verification_status='verified'`. Must be **admin/service-role only** (currently self-settable).
- **Admin dashboard** (`/admin`, gated by `has_role('admin')`): approve/verify contractors, feature profiles, moderate reviews/referrals, basic analytics.
- **Notifications:** in-app bell + email (Resend) for messages, reviews, verification updates.

### Cross-cutting (needed regardless of phase)
- Replace hardcoded landing stats/testimonials with real data (or clearly label them as illustrative).
- Empty/loading/error states across new list pages.
- Rate-limiting / abuse controls on contact reveal and messaging.
- Analytics + error monitoring (error-capture scaffolding already exists in `src/lib/`).

---

## 7. 🔴 Security & correctness review — fix before real users

Because the client talks to Postgres directly, these are all **RLS/trigger** issues, and they're exploitable from the browser console regardless of what the UI shows.

### CRITICAL-1 — Anyone can self-register as `admin`
`handle_new_user()` copies the role straight from client-supplied signup metadata:
```sql
COALESCE((NEW.raw_user_meta_data->>'role')::public.app_role, 'contractor')
```
The signup call sends `options.data = { role }`. The UI's dropdown never offers "admin," but a user can call `supabase.auth.signUp({ ..., options:{ data:{ role:'admin' } } })` directly. `'admin'` is a valid enum value → they get the admin role. Admin then unlocks **admin-all on every `contractor_profiles` row** and **read access to everyone's private verification documents.**
**Fix:** never trust client metadata for role. Whitelist non-privileged roles in the trigger (map anything unexpected → `contractor`), and grant `admin` only manually / via a service-role path.

### CRITICAL-2 — Contractors can forge their own "verified" badge and paid tier
`contractor_profiles` has an owner policy `FOR ALL USING (auth.uid()=user_id) WITH CHECK (auth.uid()=user_id)`, and `verification_status`, `membership_tier`, and `featured` all live on that table. So an owner can `update` their row to `verification_status='verified'`, `membership_tier='elite'`, `featured=true` for free (the dashboard doesn't expose it, but the API allows it). **This defeats the core trust signal and the entire revenue model.**
**Fix:** move these three columns behind a policy that blocks owner writes (e.g. split into an admin/service-role-only update path, a `WITH CHECK` that forbids changing them, or a separate `contractor_status` table written only by admin/Stripe webhook).

### HIGH-3 — Contact/PII is readable in bulk by any signed-up user
The gate "sign in to see phone & email" is real for anonymous visitors, but the base-table policy `"Contractor authenticated read" USING (true)` lets **any authenticated account read every contractor's phone, email, and license number.** Since signup is free and self-serve, a scraper just makes one account and harvests the whole network's contact list — which is the platform's core asset.
**Fix:** don't expose raw contact columns to all authenticated users. Reveal contact only through a controlled path (messaging, a "request contact" action, or Pro-gated + rate-limited), and keep raw phone/email/license out of any broadly-readable policy or view.

### Notes / lower severity
- **Redundant anon access paths:** migrations 3 and 4 leave both a column-granted anon SELECT on the base table *and* the public view. Works, but pick one to reduce confusion and audit surface.
- **Slug never updates** when company name changes (keeps the original slug). Usually fine (stable URLs), just be intentional about it.
- **Email confirmation:** signup navigates straight to the dashboard; whether emails are actually verified depends on the Supabase project's auth settings — confirm it's configured as intended.
- **Publishable Supabase key in `.env`** is expected/safe (anon key). Just make sure no service-role key ever lands client-side.

---

## 8. Product opportunities — what else to add (competitor lens)

> ⚠️ **Item 1 below is superseded.** Melvin explicitly ruled out a lead/RFQ marketplace (`V1-DECISIONS-AND-SCOPE.md`) — monetization is membership for networking/access only. Items 2–9 aren't scope-committed but don't contradict the live plan; treat this section as an idea backlog, not a build order.

Positioned against Angi / Thumbtack / Houzz / BuildZoom, here's where BuildConnect can differentiate and monetize:

1. **Lead / RFQ marketplace (the real money).** A homeowner or GC posts a job → matched verified contractors get notified → they respond/quote. This is the Thumbtack/Angi monetization engine and a natural extension of the referral board. The "lead alerts in your service area" Elite feature already implies it — build it as a first-class flow.
2. **Automated license verification via CSLB.** California (the launch market) publishes contractor-license lookup data. Auto-checking license #, status, and expiry would (a) slash admin workload, (b) make the verified badge genuinely trustworthy, (c) be a strong marketing claim. *Worth confirming the current CSLB API/data terms before building.*
3. **Trust moat on reviews:** allow reviews **only from a completed connection/project**, not anonymous drive-bys. "Verified project review" is a real differentiator vs. Yelp-style fakes.
4. **SEO programmatic pages:** `/contractors/$trade/$city` at scale (e.g. "framing contractors Pasadena") is a huge, cheap acquisition channel for a directory. Already in the plan — prioritize it.
5. **Response-time & reliability badges** (like messaging "responds within an hour") — cheap to compute, strong signal.
6. **Team/multi-user companies:** one company, multiple seats (owner + estimator + PM). The schema is currently one-user-per-company (`user_id UNIQUE`); revisit before Pro/Elite sales.
7. **Cross-sell with Melvin's takeoff estimator** (his other project): a contractor in the network could run a plan through the estimator and attach the takeoff to a bid/referral. Ties the two products into one contractor workflow.
8. **Mobile-first / PWA:** contractors live on phones at jobsites. Ensure the feed + messaging + profile editing are excellent on mobile; consider installable PWA + push.
9. **Elite analytics:** profile views, search impressions, contact clicks, lead conversion — justifies the $299 tier.

---

## 9. Recommended roadmap (prioritized)

> ⚠️ **Superseded by `V1-DECISIONS-AND-SCOPE.md` and `TODO.md`.** Item 7 (lead/RFQ marketplace) is explicitly out of scope, permanently. For current priority order and live status, use `TODO.md`; item 1 here (security hardening) is the one part of this list that's actually been executed, and it's done — see `docs/specs/2026-07-06-eject-completion-and-security-fixes.md`.

1. **Security hardening sprint (do first, ~1–2 days):** fix CRITICAL-1, CRITICAL-2, HIGH-3 above. Non-negotiable before any real signups — the trust badge and revenue model depend on it.
2. **Phase 2 core:** directory search + filters (make the existing page real) → project posts + feed → gallery on profiles. This is what makes the app feel alive and is the biggest visible gap vs. the marketing.
3. **SEO directory pages** `/contractors/$trade/$city` — growth engine, relatively cheap on this SSR stack.
4. **Phase 4 verification + admin** (bring forward from Phase 4): the badge is central; you need the doc-upload + admin-review loop and an `/admin` page early, not last.
5. **Phase 3 referrals + reviews + messaging.**
6. **Stripe memberships + entitlement gating.**
7. **Lead/RFQ marketplace** as the flagship monetization once the network has supply.
8. Replace hardcoded landing stats with real counts (or label them illustrative) to avoid credibility risk.

---

## 10. Open questions for Melvin

> ⚠️ **Answered.** Melvin answered all of these on 2026-07-03; see `V1-DECISIONS-AND-SCOPE.md` for the confirmed decisions. Kept here as a historical record of what was asked.

- **Launch market:** LA County / California first, then national? (Affects license-verification integration and SEO city list.)
- **Who pays, and for what exactly?** Is the badge Pro-gated, or free-but-admin-verified? Are leads the paid product or the membership? This decides the entitlement model.
- **Verification bar:** what documents are required, and who reviews them (Melvin's team, or automated via CSLB)?
- **Reviews:** open reviews, or only from verified connections/projects?
- **Homeowner side:** how central are homeowners vs. a pure pro-to-pro network? (Changes the lead-flow design.)
- **Do the landing stats (2,400+ pros, 18K posts) need to reflect reality**, or stay as aspirational marketing for now?

---

*Prepared from a full read of the codebase and the Lovable build log. Status assessments reflect what is actually implemented in `src/` and the migrations as of 2026-07-02, not what the marketing copy or plan describes.*
