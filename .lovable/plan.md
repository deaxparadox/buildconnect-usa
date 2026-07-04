BuildConnectUSA is a big build (auth, profiles, directory, feed, referrals, messaging, reviews, subscriptions, admin, file uploads, verification). I'll ship it in phases so we can validate design + core flows before piling on. Each phase is a working slice — not a stub.

## Phase 0 — Foundations (this turn after you approve)
- Enable Lovable Cloud (Postgres, Auth, Storage, server functions).
- Design system in `src/styles.css`: black / white / gray with gold-yellow accent, premium "construction" feel (strong type, sharp corners, subtle grid textures). I'll pick the direction and execute — say the word if you'd rather see 3 rendered design directions first.
- Landing page: hero, how it works, featured trades, benefits, project showcase strip, membership plans, testimonials, FAQ, footer.
- Routing shell: `/`, `/auth`, `/contractors`, `/contractors/$trade/$city`, `/contractor/$slug`, `/feed`, `/referrals`, `/messages`, `/dashboard`, `/admin`.

## Phase 1 — Auth + Contractor Profiles
- Email/password + Google sign-in via Lovable Cloud.
- Role on signup: contractor / GC / architect-engineer / supplier / homeowner (stored in `user_roles` table, never on profiles).
- `profiles` + `contractor_profiles` tables, trade categories seeded (your 22 trades).
- Profile editor: company info, license #, insurance status, service areas, bio, socials, logo upload (Storage).
- Public profile page at `/contractor/$slug` with verified badge, contact button, gallery placeholder.

## Phase 2 — Directory + Project Showcase
- Searchable directory with filters (trade, city, state, verified, years, license status). SEO URLs `/contractors/$trade/$city`.
- Project posts: photos/videos, before/after, description, location, trade tags. Like / comment / save.
- Feed page + project gallery embedded on contractor profiles.

## Phase 3 — Referrals + Reviews + Messaging
- Referral board: post, filter by trade/city, status (Open/Filled/Closed), SEO URL `/referrals/$city-$trade`.
- Reviews: star rating, written review, project type, date. Aggregate on profile.
- 1:1 messaging (Postgres-backed, realtime via Supabase channels).

## Phase 4 — Membership + Verification + Admin
- Stripe (Lovable's built-in seamless integration) — Free / Pro $99 / Elite $299. Subscription gating for verified badge, upload limits, directory ranking boost.
- License/insurance/business-license document upload to private Storage bucket.
- Admin dashboard: approve contractors, verify docs, feature profiles, moderate reviews/referrals, basic analytics.
- Notifications (in-app bell + Resend email for messages, reviews, verification updates).

## Technical notes
- Stack stays on this template: TanStack Start + Lovable Cloud (Supabase under the hood). Not switching to Next.js/Vercel — this stack covers everything you listed.
- RLS on every table; roles via separate `user_roles` table with `has_role()` security-definer function.
- Public directory pages render server-side for SEO with og tags per profile/referral.
- Storage buckets: `logos` (public), `projects` (public), `verification-docs` (private, admin-only read).
- Stripe via Lovable's built-in payments (no API keys for you to manage).

## What I need from you to start
1. Approve this phased approach (or tell me to compress phases).
2. Want me to generate 3 rendered design directions first, or trust me to execute the black/white/gold premium direction directly?
3. Logo — do you have one, or should I generate a wordmark?

On approval I'll execute Phase 0 immediately (Cloud enable + design system + landing page + route shell), then continue through the phases.