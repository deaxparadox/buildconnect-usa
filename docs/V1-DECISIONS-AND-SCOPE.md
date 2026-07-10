# BuildConnect USA — V1 Decisions & 2-Week Scope

**Locked 2026-07-04** — Melvin answered the plan questions (Jul 3) and **approved** (Jul 4). This is the working agreement we build against. The 6-week and 4-week docs remain as background; **this is the live plan.**

---

## Confirmed decisions (from Melvin)

| # | Question | Melvin's answer | What it means for the build |
|---|---|---|---|
| 1 | OK to leave Lovable? | **Yes** | We eject to our **own Supabase + local dev** (full control). Melvin tests the live app, doesn't edit in Lovable. |
| 2 | Launch market? | **Los Angeles** (asked about national) | Build **national-capable** (nothing hard-coded to LA), but focus seeding + license verification on **California** first. See national note below. |
| 3 | What do people pay for? | **Networking + access to other contractors. NO leads.** | 🔑 **Big simplification: the lead/RFQ marketplace is OUT.** Paid membership unlocks access/visibility/messaging across the network — not job leads. Gating is about *who can see and contact whom.* |
| 4 | Verification requirements? | **All state-required contractor license docs + ID of the person responsible for the license.** Wants **AI to do the checking, or AI + team ("both").** | Build an **AI first-pass check** (read the license/ID, pull license #, name, expiry; validate; cross-check against California state data where possible) → **your team confirms** → badge granted. Best of both. Plays directly to our document-reading strength from the estimator project. |
| 5 | Reviews policy? | **Only from people they've worked with** | Verified-connection reviews only (no anonymous/fake ratings). |
| 6 | Stripe account? | **Yes, has one** | Use Melvin's Stripe. |
| 7 | Timeline? | Wants **2 weeks**; will pay the 4-week rate. Agreed: **fast V1, then iterate with testing + feedback.** | Commit to a **2-week Version 1** covering the networking core, then improve via feedback rounds. |

---

## ⚠️ Amendments — 2026-07-10 (Melvin replied after a silent week; from the Upwork conversation)

Two decisions update the table above:

- **Directory = members-only** (amends decision #3's access model). Melvin chose members-only over the open/public directory. **Interpretation, pending a one-line confirm: browsing/searching the directory requires a *paid* membership — the directory itself is the paid product. A Free account gets a listed profile + can receive/reply to messages, but cannot browse/search or initiate contact.** This reverses the reversible "open directory" default we were building on — tightening open→gated is a single gate in `search_contractors` + the messaging RPCs. Note: it drops the SEO/Google-discovery angle the client Plan-Overview PDF pitched; Melvin was re-shown that trade-off in the Jul-9 update and chose members-only anyway (on record).

- **Leads — reopened as the NEXT PHASE / Elite flagship** (softens decision #3's "NO leads"). Prompted by "what makes Elite worth $299 now that leads are gone?", Melvin said *"maybe we need to add the leads option."* **This does NOT change the current 2-week V1 — leads stays out of this build.** It realigns with what the client Plan-Overview PDF already documented (job-lead marketplace = *"the biggest money-maker… right after launch"*). Plan: finish networking-V1, then build the lead/RFQ marketplace as the immediate next phase and make it **Elite's** headline value. **Do NOT change the "no leads" rule in `CLAUDE.md` / `HANDOFF.md` until Melvin firmly confirms leads is in** — it's currently a "maybe."

Also 2026-07-10: tracker raised to **60 hrs/wk**; Melvin provisioning **Supabase / Stripe / Resend / Gemini (key + credits)** access. The Gemini key unblocks live-testing the already-built AI verification check.

**Still pending Melvin's confirm (blocks go-live, not the build):** (a) members = paid-only vs. any-signed-in (interpretation above); (b) final prices + exactly what Elite includes; (c) firm leads-in-or-out decision.

---

## Answer to Melvin's national question (to relay)

> *"Los Angeles. What's the difference if we do nationally? Will it take more time?"*

The app is built to work nationwide either way — going national isn't really more *coding* time. The real differences are two:

1. **A network needs to look full to be useful.** If we spread across the whole country on day one, the directory looks empty everywhere. Concentrating on **LA/California first** means real contractors actually find each other — then we expand city by city once it's dense.
2. **License checking is state-by-state.** California has one licensing system; the whole country has 50 different ones. Since we're doing **AI license verification**, starting with California keeps that simple and accurate. National verification is a much bigger job we add as we expand.

**Recommendation:** launch LA/California, build it so expanding nationally later is easy, and grow outward once LA has momentum. This is faster *and* makes the network feel alive.

---

## What changed vs. the earlier plans

- ❌ **Lead / RFQ marketplace removed** — Melvin explicitly wants no leads. This drops the single biggest deferred feature. Good — simpler, faster.
- 💰 **Monetization = access/networking.** Paid tiers gate directory access, messaging, and visibility (not leads). We'll set the exact free-vs-paid line in Week 2 (e.g. free = listed profile; paid = full directory browse + messaging + verified badge).
- 🤖 **Verification gains an AI first-pass** (new) — auto-read + validate license/ID docs, team confirms. Leverages our OCR/estimator experience.
- ⏱️ **Timeline → 2-week V1 + iterate**, not a single 4-week drop.

---

## The 2-Week Version 1 (what we commit to)

Focused on the **networking core Melvin is charging for**: verified pros who can find and contact each other, behind a paid membership.

### Week 1 — Foundation, trust, discovery
- **Days 1–2 — Eject + security:** own Supabase, local dev, native Google sign-in; fix the 3 critical security holes (no self-admin, no self-granted badge/tier, no bulk contact scraping).
- **Directory + search** (California cities): filters by trade/city, verified-first ranking.
- **Company profile polish** (cover photo, cleanup).
- **Verification:** doc upload (license + responsible-person ID) → **AI first-pass check** → **admin panel** for your team to confirm/reject → **Verified badge**.

### Week 2 — Money + networking
- **Memberships (Stripe):** Free / Pro / Elite; gate access + messaging + directory visibility (the paid value).
- **Messaging (realtime):** the core networking feature — pros connect and talk inside the app.
- **Reviews:** verified-connection only.
- **Basic portfolio** (project photos on profiles) if time allows.
- **Polish + deploy** to production; test as each role.

---

## Moves to iteration (V1.1+, after Melvin's feedback)

Not cut — done next, once V1 is live and being tested:
- Full **project feed** with likes/comments/saves.
- **Notifications** (in-app bell + email).
- **SEO city/trade pages** at scale.
- **National expansion** + multi-state license verification.
- **Referral / job-passing board** (pro-to-pro; Melvin didn't prioritize it — parked).
- **Multiple team members** per company.
- Cross-sell with the **takeoff estimator**.

---

## Day-1 setup — what Atul needs to provision (accounts I can't create)

- [ ] **Supabase project** (your account) — I'll supply the schema + migrations to load.
- [ ] **Google OAuth credentials** (Google Cloud console) → into Supabase Auth.
- [ ] **Stripe test keys** from Melvin's account (for Week 2).
- [ ] **Resend** (email) — Week 2/iteration.
- [ ] Look into **California CSLB license data/API** access for the AI verification cross-check.

## Day-1 — what I start on immediately (no accounts needed)
- The **security migration** (3 fixes) — self-contained, ready to run on the new Supabase project.
- The **native Google OAuth swap** (removing the Lovable auth wrapper).
- The eject checklist execution.

---

*Working pace per Melvin: full-time, ~50 hrs/week. No slack for scope changes mid-V1 — new ideas go into the iteration list, not V1.*
