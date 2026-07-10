# Stripe Memberships — Design Spec

**Date:** 2026-07-10
**Status:** Approved by Rahul after live design discussion, incorporating Melvin's 2026-07-10 direction update (see `docs/V1-DECISIONS-AND-SCOPE.md`'s "⚠️ Amendments — 2026-07-10" section) and a security review round (independently verified before being incorporated — see "Security review findings" below).

## What this is

Week 2's monetization feature: Free/Pro/Elite membership tiers via Stripe Checkout, gating both the contractor directory and the ability to initiate messaging (both of which already exist and are currently open to everyone). This closes the two remaining `❌` items in `docs/FLOWS.md` §4 and §6.

## Direction from Melvin (2026-07-10) — binding on this spec

Per the amendments section in `docs/V1-DECISIONS-AND-SCOPE.md`:

1. **Directory = members-only, paid-browse by default.** A Free account gets a listed profile and can receive/reply to messages, but cannot browse/search the directory or initiate a new conversation. This is built behind a single flag so a future "open the directory to all signed-in users" ask is a one-line change, not a rebuild. (The doc itself notes this exact paid-vs-any-signed-in split is still an interpretation pending Melvin's one-line confirm — building on this assumption is explicitly fine per his instruction to keep building; only *go-live* waits on him, not this decision.)
2. **Leads stays out of this V1**, full stop — no code, no doc changes to the "no leads" rule in `CLAUDE.md`/`HANDOFF.md`. (Reopened as a possible next-phase/Elite-flagship feature after V1, per Melvin's "maybe we need to add the leads option" — not a firm confirm, not touched here.)
3. **Build now on our own Stripe test-mode account**; swap to Melvin's live credentials later. Reference Prices by `lookup_key`, never a hardcoded price ID, so the swap is an env/dashboard change, not a code change.
4. **Final tier pricing is not yet confirmed** — use clearly-marked placeholder amounts.

## Data model

Two new nullable columns on `contractor_profiles`:
- `stripe_customer_id text` — set once a contractor starts checkout (or resolves an existing Stripe Customer).
- `stripe_subscription_id text` — set once a subscription exists; the webhook's anchor for mapping a `customer.subscription.*` event back to a contractor.

`membership_tier` (`'free' | 'pro' | 'elite'`) already exists and is unchanged in shape — only how it gets written changes (see "Tier sync" below).

## Directory gate (`search_contractors` RPC)

A constant flag at the top of the function:

```sql
directory_paid_only constant boolean := true; -- 2026-07-10 decision; flip to false to open the directory to all signed-in users, no other change needed
```

When `true`:
- `anon`'s `EXECUTE` grant on `search_contractors` is revoked entirely — it has no legitimate use case once the directory is members-only.
- `authenticated` callers are self-checked inside the function: if `auth.uid()` resolves to a contractor whose `membership_tier` is not `pro`/`elite`, the function raises a clean exception ("a paid membership is required to browse the directory") — same self-check pattern as every other RPC in this codebase, gating on tier instead of role.

## Messaging gate (`get_or_create_conversation` RPC)

One added check: the **caller's own** `membership_tier` must be `pro`/`elite` to initiate a new conversation — checked before the existing self-message/nonexistent-target guards and the race-safe upsert. Nothing else in the messaging feature changes:
- Replying to / reading an existing conversation is untouched (those paths don't call this RPC).
- A Pro/Elite contractor can still message a Free contractor — the gate is on the caller, not the target — satisfying "Free can receive/reply."

## Stripe integration

### Checkout (`supabase/functions/create-checkout-session`)

Authenticated-JWT-only (the caller's own session — this is invoked by our frontend on behalf of a signed-in user, not by Stripe, so no shared-secret/webhook-signature scheme is needed here). Steps:
1. Resolve or create a Stripe Customer for the caller; persist `stripe_customer_id` if newly created.
2. Set `client_reference_id` = the caller's `auth.uid()` on the Checkout Session — this is how the webhook maps `checkout.session.completed` back to a BuildConnect user.
3. Resolve the requested tier's Price via `lookup_key` (e.g. `pro_monthly`, `elite_monthly`) — never a hardcoded price ID.
4. Create a subscription-mode Checkout Session, return the hosted URL for the frontend to redirect to.

### Managing an existing subscription (`supabase/functions/create-portal-session`)

Authenticated-JWT-only. Creates a Stripe Billing Portal session using the caller's stored `stripe_customer_id`, returns the portal URL. Stripe's hosted portal handles upgrade/downgrade/cancel/card-update — no custom UI built for any of this.

### Webhook (`supabase/functions/stripe-webhook`) — the second Edge Function in the app

Verifies Stripe's own signature scheme (confirmed against Supabase's current official example): `npm:stripe@^22`, `stripe.webhooks.constructEventAsync(body, signature, webhookSecret, undefined, cryptoProvider)` with `cryptoProvider = Stripe.createSubtleCryptoProvider()` (needed because Deno's Web Crypto API differs from Node's), reading the raw `.text()` body and the `Stripe-Signature` header. This is a different auth scheme from the AI-check webhook's custom shared secret — appropriate here because Stripe itself is the caller, so its own signature verification applies directly.

Handles three events:
- `checkout.session.completed` — persist `stripe_customer_id`/`stripe_subscription_id` from the session's `client_reference_id`/customer/subscription fields.
- `customer.subscription.updated`
- `customer.subscription.deleted`

**For every subscription-related event, the handler re-fetches that subscription's current state directly from the Stripe API (`stripe.subscriptions.retrieve(...)`) rather than trusting the event payload's embedded status**, then maps status → tier (`active`/`trialing` → the purchased tier; anything else → `free`) and calls the sync RPC with that freshly-fetched state. This is the mitigation for Stripe's documented out-of-order/duplicate delivery behavior — a live re-fetch always reflects ground truth regardless of delivery order, closing the specific "a late `canceled` arriving after a fresh `active`" scenario that a naive "trust this event's payload" approach would not. Duplicate delivery of the *same* event is separately harmless, since re-fetching and setting the same tier twice is idempotent by construction — no event-ID tracking needed.

### `sync_membership_from_stripe(target_user_id uuid, new_tier membership_tier)` RPC

`SECURITY DEFINER`. **Security review finding, hard requirement**: unlike every other RPC in this codebase (which are granted to `authenticated` and self-check `has_role`/ownership/caller-identity), this RPC has no legitimate self-check available — its only real caller is the webhook. Following the established "grant to authenticated" pattern here would mean any signed-in contractor could call `sync_membership_from_stripe(their_own_id, 'elite')` and self-grant a paid tier for free — reopening the exact self-grant vulnerability class the original security fixes closed. Therefore:

```sql
revoke execute on function public.sync_membership_from_stripe(uuid, public.membership_tier) from public, anon, authenticated;
grant execute on function public.sync_membership_from_stripe(uuid, public.membership_tier) to service_role;
```

`auth.uid()` is null in a service-role request context (no user session), so the existing `protect_contractor_status_columns` trigger's `auth.uid() is not null` bypass condition already permits this write with zero changes needed to that trigger.

## Precondition: Stripe test-mode setup

Before checkout can work, the Stripe test-mode account needs two Products (Pro, Elite) each with a recurring Price carrying the exact `lookup_key`s the code references (`pro_monthly`, `elite_monthly`). This is a manual, human-run setup step (Stripe Dashboard or `stripe` CLI) — like every other external-service credential/setup step in this project (`supabase secrets set`, `supabase db push`), not something done from inside the agent session. The implementation plan will call this out explicitly as a step the user runs before the checkout flow can be verified end to end.

## Frontend

- **`/pricing`** (currently a stub): real Free/Pro/Elite cards, paid tiers with an "Upgrade" button calling `create-checkout-session` and redirecting to the returned URL. Prices shown are explicitly placeholder amounts pending Melvin's final confirm.
- **Dashboard**: a "Manage membership" section showing the current tier + a button opening the Customer Portal.
- **`/contractors` directory**: signed-out or Free-tier visitors see an "Upgrade to browse the directory" prompt in place of search results, not a raw RPC error.
- **Message button** (`contractor.$slug.tsx`): a Free-tier caller sees an "Upgrade to message contractors" prompt instead of attempting `get_or_create_conversation` and hitting a raw error toast.

## Error handling

- A failed or abandoned checkout leaves `membership_tier` unchanged — it only ever changes via the webhook after a real Stripe event, never from the checkout redirect itself.
- A webhook signature failure returns 400 and logs the error, matching Stripe's own documented convention.

## Testing approach

Consistent with this project's established method (no automated test suite): hostile-client scripting — critically, confirming `authenticated` genuinely cannot call `sync_membership_from_stripe` directly (the exact self-grant risk the security review caught), plus confirming Free tier can reply to but not initiate a conversation, and cannot call `search_contractors` — plus Stripe CLI test-mode event triggers (`stripe trigger checkout.session.completed`, `stripe trigger customer.subscription.updated`, `stripe trigger customer.subscription.deleted`) for the webhook path, plus a real browser walkthrough: checkout with a Stripe test card end to end, confirm the tier updates and both gates (directory, messaging) lift correctly.

## Out of scope (explicitly deferred)

- **Lead/RFQ marketplace.** Stays fully out of this V1 per Melvin's explicit instruction — not touched, no doc changes, even though it's been reopened as a likely next-phase/Elite-flagship feature.
- **Final tier pricing and exactly what Elite includes beyond Pro.** Melvin hasn't confirmed either — placeholder prices ship now, changing them later is a Stripe dashboard edit (via `lookup_key`), not a code change.
- **Opening the directory to all signed-in users regardless of tier.** The `directory_paid_only` flag exists specifically so this is a one-line flip if Melvin asks for it later — not built as an option in the UI now.
- **Trial periods.** Not requested; no trial logic in the Checkout Session or the status→tier mapping (only `active`/`trialing` are treated as paid, but no code path currently produces a `trialing` subscription since no trial is configured on the Stripe Price).
