# BuildConnect USA — 6-Week Build Plan (Claude Code)

**Goal:** ship a complete, secure, chargeable **v1** in ~6 weeks (1.5 months) solo, using Claude Code.
**Starting point:** end of Phase 1 (landing, auth, profile editor, public profile). See `BUILDCONNECT-ANALYSIS.md`.
**Stack reality:** client talks to Supabase Postgres directly → **RLS is the security model.** Every table below ships with policies, not as an afterthought.

**Confidence:** ~85% for full v1 (excluding the lead/RFQ marketplace, which is a fast-follow). Holds only if (a) this is the primary task and (b) Melvin's launch questions are answered up front (see bottom).

**Working agreement each week:** spec → migration(s) with RLS → routes/UI → test the flow end-to-end in the browser → keep the Lovable branch in a working state (per `AGENTS.md`, no history rewrites).

---

# Feature Catalog — everything v1 includes

Plain-English list of every feature, how it works, who it's for, and when it ships. Use the checkboxes to track progress. **Status key:** ✅ built · 🔸 stub today · 🆕 to build. **Tier** = which membership unlocks it.

---

## A. Accounts, roles & sign-in  *(mostly ✅ built)*

- [x] **Sign up / sign in** — ✅ *Wk-done* — Email + password, or one-click **Continue with Google**. New members create an account in under a minute.
- [x] **Choose your role at signup** — ✅ — You pick what you are: Contractor/Sub, General Contractor, Architect/Engineer, Designer, Supplier, Developer, or Homeowner. This tailors the experience and is used for filtering later.
- [x] **Personal profile** — ✅ — Name, avatar, city/state — the person behind the company.
- [x] **Secure login sessions** — ✅ — Stay signed in; protected pages (dashboard) redirect to login if you're not signed in.
- [ ] **Password reset / email confirmation** — 🆕 *Wk 6* — Forgot-password flow and confirm-your-email on signup (depends on turning on the email settings).

---

## B. Company profile  *(✅ built — the contractor's storefront)*

- [x] **Company details** — ✅ — Company name, tagline, "about" description, year founded, team size, city/state, service areas, website.
- [x] **Logo upload** — ✅ — Upload a company logo; shows on the profile and in the directory.
- [ ] **Cover photo** — 🆕 *Wk 2* — A banner image on the profile (field exists, upload UI to add).
- [x] **License & insurance info** — ✅ — License number + state, "insured" and "bonded" toggles. (Note: the *trusted* version of this comes via verification in section H.)
- [x] **Social links** — ✅ — Instagram, Facebook, LinkedIn.
- [x] **Trades / specialties** — ✅ — Tag your company with any of the **45 trades** (Framing, Foundation, Roofing, Electrical, Plumbing, Solar, Structural Engineer, etc.). Powers directory search.
- [x] **Public company page** — ✅ — A shareable, Google-friendly page at `/contractor/your-company` with your logo, badge, trades, and about. Contact info is hidden from the public (see D).

---

## C. Directory & search  *(🔸 placeholder today → real in Wk 1)*

- [ ] **Search the network** — 🆕 *Wk 1* · Free — Type a trade, company, or city (e.g. "framing Los Angeles") and get matching pros.
- [ ] **Filters** — 🆕 *Wk 1* · Free — Narrow by trade, city/state, verified-only, membership tier, and years in business.
- [ ] **Smart ranking** — 🆕 *Wk 1* — Verified and featured pros show first; Pro/Elite members get a ranking boost (a paid perk).
- [ ] **SEO trade + city pages** — 🆕 *Wk 1* — Auto-generated pages like "Framing Contractors in Pasadena" that rank on Google and bring in free traffic. Big long-term growth channel.

---

## D. Contact gating  *(privacy + a reason to sign in / upgrade)*

- [x] **Public sees the profile, not the phone/email** — ✅ — Anyone can view a company page, but phone, email, and license number are hidden.
- [ ] **Signed-in members can reach pros** — 🆕 *Wk 0/5* — Contact is revealed through a controlled action (in-app message, or a rate-limited "reveal contact") so the network's contact list can't be scraped in bulk.

---

## E. Projects & feed  *(🆕 the "Houzz" part — Wk 2)*

- [ ] **Post a project** — 🆕 *Wk 2* — Upload photos of completed work with a title, description, trade tags, and location.
- [ ] **Before / after** — 🆕 *Wk 2* — Pair a "before" and "after" photo — the most compelling proof of work for the trades.
- [ ] **Project gallery on your profile** — 🆕 *Wk 2* — All your posts show as a portfolio on your company page.
- [ ] **Project feed** — 🆕 *Wk 2* — A social feed of real jobsite work from across the network (the home screen of the app).
- [ ] **Like / comment / save** — 🆕 *Wk 2* — Engage with posts; save ones you like for later.
- [ ] **Upload limits by tier** — 🆕 *Wk 4* — Free = up to 3 posts; Pro/Elite = unlimited (this is what makes Free convert to paid).

---

## F. Referrals / job board  *(🆕 "find a sub, win a job" — Wk 5)*

- [ ] **Post a referral / job need** — 🆕 *Wk 5* — "Need a framer in Long Beach next week" — post it to the board.
- [ ] **Browse & filter referrals** — 🆕 *Wk 5* — Find open jobs by trade and city.
- [ ] **Respond to a referral** — 🆕 *Wk 5* · Pro — Reply/claim a job (full referral access is a Pro perk).
- [ ] **Status tracking** — 🆕 *Wk 5* — Mark referrals Open / Filled / Closed.
- [ ] **SEO referral pages** — 🆕 *Wk 5* — Google-friendly pages per city+trade.

---

## G. Reviews & reputation  *(🆕 the "Yelp" part, but trustworthy — Wk 5)*

- [ ] **Leave a review** — 🆕 *Wk 5* — Star rating + written review on a contractor.
- [ ] **Verified reviews only** — 🆕 *Wk 5* — Reviews are limited to people with a real connection/interaction, so ratings can't be faked. This is a deliberate trust advantage over Yelp.
- [ ] **Rating shown on profile** — 🆕 *Wk 5* — Average stars + count appear on the company page and influence ranking.

---

## H. Verification & trust badge  *(🆕 the core trust signal — Wk 0 + Wk 3)*

- [ ] **Badge can't be faked** — 🆕 *Wk 0* — Fix so contractors can't switch their own badge on. Only your team (admin) can grant it. **(Critical — see Week 0.)**
- [ ] **Upload verification docs** — 🆕 *Wk 3* — Contractors submit license, insurance certificate, and business license to a private, secure area.
- [ ] **Admin reviews & approves** — 🆕 *Wk 3* — Your team reviews the documents and approves → the **Verified badge** appears on the public profile.
- [ ] **Status visible to the contractor** — 🆕 *Wk 3* — Pending / Verified / Rejected shown in their dashboard.
- [ ] *(Future)* **Automatic license check (CSLB)** — ⏭ fast-follow — Auto-verify California license #/status to cut admin work and boost trust.

---

## I. Memberships & payments  *(🔸 cosmetic today → real in Wk 4)*

- [ ] **Three plans** — 🆕 *Wk 4* — **Free $0**, **Pro $99/mo**, **Elite $299/mo**.
- [ ] **Stripe checkout** — 🆕 *Wk 4* — Upgrade/downgrade with a card; billing handled by Stripe.
- [ ] **Plan perks enforced** — 🆕 *Wk 4* — Each plan actually unlocks its perks (below), not just on paper.
- [ ] **Manage subscription** — 🆕 *Wk 4* — Cancel or change plan; access adjusts automatically.

**What each plan unlocks:**

| Perk | Free | Pro $99 | Elite $299 |
|---|:--:|:--:|:--:|
| Company profile + browse directory | ✔ | ✔ | ✔ |
| Project posts | up to 3 | unlimited | unlimited |
| Verified badge (after doc review) | — | ✔ | ✔ |
| Priority directory ranking | — | ✔ | ✔✔ |
| Full referral board access | — | ✔ | ✔ |
| Direct messaging | limited | ✔ | ✔ |
| Featured placement | — | — | ✔ |
| Lead alerts in your area | — | — | ✔ |
| Business analytics | — | — | ✔ |

---

## J. Messaging  *(🆕 Wk 5)*

- [ ] **1:1 direct messages** — 🆕 *Wk 5* — Message another pro inside the app.
- [ ] **Live / realtime** — 🆕 *Wk 5* — Messages arrive instantly; no refresh.
- [ ] **Inbox + unread counts** — 🆕 *Wk 5* — Conversation list with unread badges.

---

## K. Admin dashboard *(for Melvin's team — 🆕 Wk 3)*

- [ ] **Verification queue** — 🆕 *Wk 3* — See pending contractors, preview docs, approve/reject.
- [ ] **Feature profiles** — 🆕 *Wk 3* — Manually promote a company to featured.
- [ ] **Moderate content** — 🆕 *Wk 3/5* — Remove bad reviews/referrals.
- [ ] **Basic analytics** — 🆕 *Wk 3* — Totals: members, pending, verified, posts.
- [ ] **Admin-only access** — 🆕 *Wk 0* — Locked to your team; nobody can self-promote to admin. **(Critical — see Week 0.)**

---

## L. Notifications *(🆕 Wk 6)*

- [ ] **In-app bell** — 🆕 *Wk 6* — Alerts for new messages, reviews, and verification updates.
- [ ] **Email notifications** — 🆕 *Wk 6* — The same alerts by email so pros come back.

---

## M. Quality & reach *(cross-cutting)*

- [ ] **Mobile-friendly / installable app (PWA)** — 🆕 *Wk 6* — Works great on phones (where contractors are); can be added to the home screen.
- [ ] **SEO everywhere** — 🆕 *Wk 1–6* — Company, directory, and referral pages are Google-friendly to pull in free traffic.
- [ ] **Security (RLS) on every feature** — 🆕 *ongoing* — Each new feature ships with proper access rules; re-audited in Wk 6.
- [ ] **Real numbers on the landing page** — 🆕 *Wk 6* — Replace the placeholder "2,400+ pros / 18K posts" with real counts (or label them as examples).

---

## Fast-follow (after v1 — not in the 6 weeks)

- [ ] **Lead / RFQ marketplace** — homeowner/GC posts a job → matched pros quote → paid leads. The biggest money-maker; built once there's enough supply.
- [ ] **Automatic CSLB license verification** (California).
- [ ] **Multiple team members per company** (today: one login per company).
- [ ] **Cross-sell with the takeoff estimator** — attach a material takeoff to a bid/referral.

---

## Week 0 (Day 1–2) — 🔴 Security hardening + guardrails

**Non-negotiable, before any new feature.** These are exploitable from the browser console today.

**Migrations**
- **Fix admin self-registration:** rewrite `handle_new_user()` to whitelist non-privileged roles — map any client-supplied role not in (`contractor, general_contractor, architect_engineer, supplier, developer, designer, homeowner`) to `contractor`. Never let `admin` come from `raw_user_meta_data`.
- **Lock down badge/tier/featured:** block owner writes to `verification_status`, `membership_tier`, `featured` on `contractor_profiles`. Options: split owner UPDATE policy to exclude these columns (column-level grants), or move them to an admin/service-role-only path. Owner can edit everything *except* those three.
- **Stop bulk PII scraping:** remove the blanket `authenticated USING (true)` read of raw phone/email/license. Contact is revealed only via a controlled action (see Week 5 messaging / a rate-limited "reveal contact"). Keep the public view as the default read path.

**Acceptance:** from a fresh non-admin account, attempts to (a) sign up as admin, (b) self-set verified/elite/featured, (c) read another contractor's phone/email in bulk all **fail**. Add a short `docs/SECURITY.md` noting the policy model.

---

## Week 1 — Directory + search + SEO pages

**Migrations**
- Indexes for search: trades join, city/state, `verification_status`, `membership_tier`. Optional `pg_trgm` for company-name search.
- (Optional) a `search_contractors()` RPC if client-side filter composition gets messy.

**Routes / UI**
- Rebuild `routes/contractors.tsx` into a real directory: query `contractor_profiles_public` + `contractor_trades`, filters (trade, city/state, verified, tier, years), sort (featured/verified first), pagination, empty/loading states. Enable the currently-disabled search box.
- New `routes/contractors.$trade.$city.tsx` — SEO landing pages, server-rendered with per-page `<title>`/meta/og. Sitemap entries.

**Acceptance:** search by "framing" + "Los Angeles" returns matching verified pros, sorted correctly; a trade/city URL renders server-side with correct meta.

---

## Week 2 — Projects + feed + social

**Migrations**
- `projects` (contractor_id FK, title, description, trade tags, location, before/after flag, created_at). RLS: public read, owner write.
- `project_media` (project_id FK, url, type, sort). Storage bucket `projects` (public) with owner-folder RLS.
- `project_likes`, `project_comments`, `project_saves` (user_id + project_id, RLS owner-write / public-read as appropriate).

**Routes / UI**
- Project upload/edit in the dashboard: multi-image upload, before/after pairing, trade tags.
- Gallery on `contractor.$slug.tsx` (replaces the "coming soon" block).
- Global `routes/feed.tsx`: real feed with like/comment/save, optimistic updates.

**Acceptance:** a contractor uploads a before/after project; it appears on their profile and in the feed; another user can like/comment/save it.

**Risk:** image upload UX + storage RLS. Budget a half-day for edge cases (large files, formats).

---

## Week 3 — Verification workflow + admin dashboard

**Migrations**
- `verification_documents` (user_id, doc_type [license/insurance/business], storage path, status, reviewed_by, notes). Uses the existing private `verification-docs` bucket (owner-folder RLS already present).
- Admin write path for `verification_status` / `featured` (service-role or `has_role('admin')` policy).

**Routes / UI**
- Contractor side: doc-upload UI in dashboard → submits for review → status shown (pending/verified/rejected).
- **`routes/_authenticated/admin/` (gated by `has_role('admin')`):** queue of pending verifications with doc preview → approve/reject (sets badge), feature/unfeature profiles, list/search all contractors. Basic counts (total pros, pending, verified).

**Acceptance:** contractor uploads license → appears in admin queue → admin approves → verified badge shows on public profile. Non-admins get redirected away from `/admin`.

---

## Week 4 — Memberships (Stripe) + entitlement gating

**Migrations**
- `subscriptions` (user_id, tier, status, stripe_customer_id, stripe_subscription_id, current_period_end). **Written only by webhook / service role**, never client.

**Integration / UI**
- Stripe via Lovable's built-in payments: Free / Pro $99 / Elite $299 checkout from a real `routes/pricing.tsx`.
- Webhook (edge function) → updates `subscriptions` → `membership_tier` on the profile.
- Enforce entitlements in RLS/queries: badge eligibility, project upload limits (Free = 3), directory ranking boost, lead-alert eligibility, Elite analytics access.

**Acceptance:** upgrading to Pro via Stripe test mode flips `membership_tier` through the webhook (not client), unlocks unlimited uploads + ranking boost; downgrade reverts.

**Risk (highest of the plan):** webhook + entitlement correctness + test-mode→live. Budget generously; do not leave for the last day.

---

## Week 5 — Referrals + reviews + messaging

**Migrations**
- `referrals` (poster_id, trade, city, description, status Open/Filled/Closed) + `referral_responses`. RLS: public read open referrals, owner manage.
- `reviews` (contractor_id, reviewer_id, rating, body, project_type) — **gate to reviewers with a real connection/completed interaction** to prevent fakes. Aggregate rating on profile.
- `conversations` + `messages` (participants, body, read_at). RLS: participants only.

**Routes / UI**
- `routes/referrals.tsx` + `routes/referrals.$city-$trade.tsx` (SEO): post, browse, filter, respond.
- Reviews on the contractor profile (write + aggregate stars).
- Messaging: conversation list + thread, **Supabase Realtime** for live updates, unread counts. This is the correct home for **contact reveal** (message the pro instead of scraping raw phone/email).

**Acceptance:** post a referral and respond to it; leave a gated review that updates the profile average; two accounts exchange realtime messages with unread badges.

**Risk:** realtime messaging edge cases (ordering, presence, unread). Budget a full day for polish.

---

## Week 6 — Notifications, polish, QA, deploy, buffer

- **Notifications:** in-app bell (new message / review / verification update) + email via Resend for the same events.
- **Real data:** replace hardcoded landing stats/testimonials with live counts or clearly label as illustrative.
- **Mobile-first pass:** feed, messaging, profile editing, upload — contractors are on phones. Consider installable PWA.
- **QA sweep:** run every flow signed-out / free / pro / elite / admin. Re-verify the Week 0 security fixes still hold after all the new policies landed.
- **Deploy + buffer:** production config, error monitoring (scaffolding exists in `src/lib/`), and slack for anything that slipped.

**Acceptance:** full end-to-end run as each role with no console errors; security re-audit passes.

---

## Deferred to fast-follow (NOT in the 6-week commitment)

- **Lead / RFQ marketplace** — the flagship monetization (homeowner/GC posts job → matched pros quote). +1 week; build once supply exists.
- **CSLB automated license verification** (CA) — big trust/automation win; verify API terms first.
- **Team/multi-user companies** — schema is one-user-per-company today (`user_id UNIQUE`); revisit before heavy Pro/Elite sales.
- **Cross-sell with the takeoff estimator** — attach a takeoff to a bid/referral.

---

## Hard dependencies (get these from Melvin in Week 0, or the timeline slips)

1. **Launch market** — LA County/CA first, then national? (drives SEO city list + license verification)
2. **What's actually paid** — is the verified badge Pro-gated or free-but-admin-verified? Are *leads* the paid product or the *membership*?
3. **Verification bar** — which documents, reviewed by whom (his team vs. automated CSLB)?
4. **Reviews policy** — open, or only from verified connections/projects?
5. **Homeowner role weight** — pure pro-to-pro network, or homeowner-facing lead gen?
6. **Landing stats** — must "2,400+ pros / 18K posts" be real, or stay aspirational for now?

If answers arrive late, Weeks 3–5 (verification/admin, Stripe gating, reviews) are the ones that shift.
