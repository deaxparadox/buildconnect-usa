# BuildConnect USA — Compressed Build Plan (3–4 Weeks, Claude Code)

> **This is the aggressive/compressed schedule.** The safe, detailed version is `BUILDCONNECT-SPRINT-PLAN.md` (6 weeks). The full plain-English **Feature Catalog** lives in that doc — this one is the schedule + per-week checklist. Same scope, tighter timeline.

**Goal:** full, secure, chargeable **v1** in **4 weeks**, with a **3-week MVP** fallback.
**Assumes:** ejected from Lovable → **your own Supabase project + local dev** from Day 1 (full control). Standard TanStack Start + Vite frontend, Supabase (DB/auth/storage/realtime) + Edge Functions for server-side.
**Starting point:** Phase 1 done (landing, auth, profile editor, public profile).

### ⚠️ Honest confidence

| Target | Timeline | Confidence | Condition |
|---|---|---|---|
| **MVP** (eject+security, directory, projects/feed, verification/admin, Stripe) | **3 weeks** | ~75% | full-time, Melvin's answers up front |
| **Full v1** (+ referrals, reviews, messaging, notifications) | **4 weeks** | ~55–65% | everything goes right; Week 3 is the crunch |
| Full v1 + lead marketplace | 4 weeks | ❌ | defer to fast-follow |

This compresses the 6-week plan by (1) running features in parallel with Claude Code, (2) accepting some polish debt paid down in the final days, and (3) deferring the lead/RFQ marketplace + CSLB verification. **Non-negotiable:** it only holds if this is your sole focus and Melvin answers the launch questions (bottom) on Day 1.

**Working rhythm:** spec → migration + RLS → routes/UI → test the flow in the browser → commit. Own git workflow now (no Lovable sync constraint).

---

## Week 1 — Eject + secure + directory  *(the foundation week)*

**Days 1–2 · Eject from Lovable + security (must be first)**
- [ ] Create your own Supabase project; run the 4 existing `supabase/migrations/*.sql`; recreate buckets (`logos`, `projects`, `verification-docs`).
- [ ] Swap `.env` to your Supabase; replace `@lovable.dev/cloud-auth-js` with native `supabase.auth.signInWithOAuth('google')`; set up Google OAuth creds. Remove `.lovable/`.
- [ ] 🔴 **Security fixes** (from analysis §7): block admin self-registration (whitelist roles in `handle_new_user`); block owner writes to `verification_status`/`membership_tier`/`featured`; stop bulk PII (phone/email/license) reads.
- **Gate:** fresh non-admin account cannot self-verify, self-admin, or scrape contacts.

**Days 3–5 · Directory + SEO**
- [ ] Real directory: search + filters (trade, city/state, verified, tier, years), sort (featured/verified first), pagination, empty/loading states. Replace the disabled search box.
- [ ] SEO pages `/contractors/$trade/$city` (server-rendered, per-page meta).
- **Gate:** "framing / Los Angeles" returns correct results; a trade/city URL renders with proper meta.

---

## Week 2 — Projects + feed + verification + admin  *(two old weeks, parallelized)*

**Projects & feed**
- [ ] `projects` + `project_media` tables (+ RLS), `projects` storage bucket.
- [ ] Project upload/edit (multi-image, before/after, trade tags) in dashboard.
- [ ] Gallery on the contractor profile (replaces "coming soon").
- [ ] Global feed + likes/comments/saves (optimistic UI).
- [ ] Upload limits by tier (Free = 3).

**Verification + admin**
- [ ] `verification_documents` table; doc-upload UI (license/insurance/business) to the private bucket.
- [ ] `/admin` (gated by `has_role('admin')`): verification queue with doc preview → approve/reject (sets badge), feature/unfeature, contractor list, basic counts.
- **Gate:** upload a project → shows on profile + feed; upload a license → appears in admin queue → approve → verified badge shows publicly. Non-admins blocked from `/admin`.

**Risk:** image upload edge cases + admin doc preview. Half-day buffer built in.

---

## Week 3 — Payments + referrals + reviews + messaging  *(🔴 the crunch week)*

> This is the hardest week — it merges the two riskiest features (Stripe + realtime messaging) with two more. If anything slips, **messaging/reviews/referrals are what move to Week 4 or fast-follow; Stripe does not slip** (it's the revenue).

**Stripe (priority)**
- [ ] `subscriptions` table (webhook/service-role writes only).
- [ ] Stripe checkout (Free/Pro $99/Elite $299) from a real pricing page; webhook edge function → sets `membership_tier`.
- [ ] Enforce entitlements: badge eligibility, upload limits, ranking boost, lead-alert/analytics gating.
- **Gate:** Pro upgrade via Stripe test mode flips tier through the webhook (not client) and unlocks perks; downgrade reverts.

**Referrals**
- [ ] `referrals` + `referral_responses`; post/browse/filter board; statuses Open/Filled/Closed; SEO `/referrals/$city-$trade`.

**Reviews**
- [ ] `reviews` (gated to real connections); star aggregate on profile.

**Messaging**
- [ ] `conversations` + `messages`; Supabase Realtime; inbox + unread counts. Contact reveal happens here (message the pro, don't scrape).
- **Gate:** post/respond to a referral; leave a gated review that updates the average; two accounts exchange realtime messages.

---

## Week 4 — Notifications + polish + QA + deploy + buffer

- [ ] Notifications: in-app bell + email (Resend edge function) for messages/reviews/verification.
- [ ] Password reset / email confirmation.
- [ ] Mobile-first pass (feed, messaging, profile, upload); optional PWA.
- [ ] Replace hardcoded landing stats with real counts (or label illustrative).
- [ ] **Full QA sweep** as signed-out / free / pro / elite / admin. **Re-audit the Week 1 security fixes** now that all policies are in.
- [ ] Production deploy + error monitoring + absorb Week 3 slippage.
- **Gate:** clean end-to-end run per role, no console errors, security re-audit passes.

---

## 3-week MVP fallback (if 4 weeks is too tight)

Ship the **chargeable core** and defer the social layer:
- **Weeks 1–2:** exactly as above (eject+security, directory, projects/feed, verification/admin).
- **Week 3:** Stripe + entitlements + polish/QA/deploy only.
- **Deferred to fast-follow:** referrals, reviews, messaging, notifications, PWA.

This gives Melvin a live app he can charge for (profiles + directory + portfolio + verified badge + memberships) in 3 weeks, with the network/social features following right after.

---

## Deferred to fast-follow (not in 3–4 weeks)

- Lead / RFQ marketplace (the flagship monetization).
- Automatic CSLB license verification (CA).
- Multiple team members per company.
- Cross-sell with the takeoff estimator.

---

## 🚨 Hard dependencies — get on Day 1 or the timeline breaks

1. **Melvin confirms he's OK not editing in Lovable** (tests the deployed app instead) — required for the eject.
2. **Launch market** (CA-first vs national) — drives SEO + verification.
3. **What's paid** — badge Pro-gated or free-but-verified? Leads vs membership as the paid product?
4. **Verification bar** — which docs, reviewed by whom.
5. **Reviews policy** — open vs verified-connections-only.
6. **Stripe:** your own Stripe account ready (since we're off Lovable's built-in).

At this timeline there is **no slack for mid-build requirement changes.** Answers up front, or drop to the 3-week MVP.
