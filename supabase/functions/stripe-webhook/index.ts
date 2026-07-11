// stripe-webhook
//
// Verifies Stripe's own signature scheme (confirmed against Supabase's
// current official example): npm:stripe@^22,
// stripe.webhooks.constructEventAsync(...) with
// Stripe.createSubtleCryptoProvider() (needed because Deno's Web Crypto API
// differs from Node's), reading the raw .text() body and the
// Stripe-Signature header. Distinct from verify-documents-ai's custom
// shared-secret scheme -- appropriate here because Stripe itself is the
// caller, so its own signature verification applies directly.
//
// See docs/specs/2026-07-10-stripe-memberships.md, "Webhook".
import "@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import Stripe from "npm:stripe@^22";

function requireEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) {
    throw new Error(`${name} is not set -- this function cannot start without it`);
  }
  return value;
}

const SUPABASE_URL = requireEnv("SUPABASE_URL");
const SERVICE_ROLE_KEY = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
const STRIPE_SECRET_KEY = requireEnv("STRIPE_SECRET_KEY");
const STRIPE_WEBHOOK_SECRET = requireEnv("STRIPE_WEBHOOK_SECRET");

const stripe = new Stripe(STRIPE_SECRET_KEY);
const cryptoProvider = Stripe.createSubtleCryptoProvider();
const serviceClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

const LOOKUP_KEY_TO_TIER: Record<string, "pro" | "elite"> = {
  pro_monthly: "pro",
  elite_monthly: "elite",
};

// Resolves a BuildConnect user id from a Stripe customer id, for the two
// event types that carry no client_reference_id (only checkout.session.completed
// does). Primary path: contractor_profiles.stripe_customer_id, populated by
// create-checkout-session or a prior run of handleCheckoutCompleted below.
// Fallback: the Customer's own metadata.user_id (set at Customer-creation
// time in create-checkout-session) -- a real race this closes: a
// customer.subscription.* event can arrive before checkout.session.completed
// has finished persisting stripe_customer_id.
async function resolveUserIdByCustomer(stripeCustomerId: string): Promise<string | null> {
  const { data } = await serviceClient
    .from("contractor_profiles")
    .select("user_id")
    .eq("stripe_customer_id", stripeCustomerId)
    .maybeSingle();
  if (data?.user_id) return data.user_id as string;

  const customer = await stripe.customers.retrieve(stripeCustomerId);
  if ((customer as Stripe.DeletedCustomer).deleted) return null;
  const userId = (customer as Stripe.Customer).metadata?.user_id ?? null;
  if (userId) {
    // Self-heal: persist stripe_customer_id now that we've resolved it via metadata.
    await serviceClient
      .from("contractor_profiles")
      .update({ stripe_customer_id: stripeCustomerId })
      .eq("user_id", userId);
  }
  return userId;
}

// For EVERY subscription-related event, re-fetch the subscription's current
// state live from Stripe rather than trusting the event payload's embedded
// status. This is the documented Stripe mitigation for out-of-order/duplicate
// delivery -- a live re-fetch always reflects ground truth regardless of
// delivery order, closing "a late canceled arriving after a fresh active."
// Duplicate delivery of the SAME event is separately harmless since
// re-fetching and setting the same tier twice is idempotent -- no event-ID
// tracking needed.
async function applyTierFromSubscription(userId: string, subscription: Stripe.Subscription) {
  const lookupKey = subscription.items.data[0]?.price?.lookup_key ?? null;
  const purchasedTier = lookupKey ? LOOKUP_KEY_TO_TIER[lookupKey] : undefined;

  const isActiveish =
    subscription.status === "active" ||
    subscription.status === "trialing" ||
    subscription.status === "past_due"; // grace period: a single failed charge
                                         // shouldn't lock out a paying member
                                         // mid-cycle while Stripe's own
                                         // dunning retries are still running --
                                         // product judgment, flagged for
                                         // Melvin to override if he wants
                                         // stricter enforcement.

  let tier: "free" | "pro" | "elite";
  if (isActiveish) {
    if (!purchasedTier) {
      // A paying/trialing/grace-period subscription whose Price carries no
      // recognized lookup_key (e.g. a new tier added in Stripe without
      // updating LOOKUP_KEY_TO_TIER). Never silently downgrade a real payer
      // to free for this reason -- throw so Stripe retries and the gap is
      // loud in Edge Function logs, not a silent billing bug.
      throw new Error(
        `stripe-webhook: subscription ${subscription.id} is ${subscription.status} but its price lookup_key ('${lookupKey}') has no mapped tier`,
      );
    }
    tier = purchasedTier;
  } else {
    // canceled, unpaid, incomplete_expired, incomplete, paused
    tier = "free";
  }

  const { error: updateError } = await serviceClient
    .from("contractor_profiles")
    .update({ stripe_subscription_id: subscription.id })
    .eq("user_id", userId);
  if (updateError) {
    console.error(`stripe-webhook: failed to persist stripe_subscription_id for user ${userId}: ${updateError.message}`);
  }

  const { error: syncError } = await serviceClient.rpc("sync_membership_from_stripe", {
    target_user_id: userId,
    new_tier: tier,
  });
  if (syncError) {
    // This is the actual money-critical write. supabase-js returns errors in
    // the result object rather than throwing, so without this explicit
    // throw a failed tier sync would silently return 200 to Stripe, which
    // marks the event delivered and never retries -- leaving the
    // contractor's tier wrong with no automatic recovery.
    throw new Error(`stripe-webhook: sync_membership_from_stripe failed for user ${userId}: ${syncError.message}`);
  }
}

async function handleCheckoutCompleted(session: Stripe.Checkout.Session) {
  const userId = session.client_reference_id;
  if (!userId) {
    console.error(`stripe-webhook: checkout.session.completed ${session.id} has no client_reference_id`);
    return;
  }
  if (typeof session.customer === "string") {
    const { error } = await serviceClient
      .from("contractor_profiles")
      .update({ stripe_customer_id: session.customer })
      .eq("user_id", userId);
    if (error) {
      console.error(`stripe-webhook: failed to persist stripe_customer_id for user ${userId}: ${error.message}`);
    }
  }
  if (typeof session.subscription !== "string") return;

  const subscription = await stripe.subscriptions.retrieve(session.subscription, {
    expand: ["items.data.price"],
  });
  await applyTierFromSubscription(userId, subscription);
}

async function handleSubscriptionEvent(subscriptionFromEvent: Stripe.Subscription) {
  const subscription = await stripe.subscriptions.retrieve(subscriptionFromEvent.id, {
    expand: ["items.data.price"],
  });
  const userId = await resolveUserIdByCustomer(subscription.customer as string);
  if (!userId) {
    console.error(`stripe-webhook: could not resolve a BuildConnect user for Stripe customer ${subscription.customer}`);
    return;
  }
  await applyTierFromSubscription(userId, subscription);
}

Deno.serve(async (req: Request): Promise<Response> => {
  const signature = req.headers.get("Stripe-Signature");
  const body = await req.text();

  let event: Stripe.Event;
  try {
    if (!signature) throw new Error("missing Stripe-Signature header");
    event = await stripe.webhooks.constructEventAsync(
      body,
      signature,
      STRIPE_WEBHOOK_SECRET,
      undefined,
      cryptoProvider,
    );
  } catch (err) {
    console.error(`stripe-webhook: signature verification failed: ${err instanceof Error ? err.message : String(err)}`);
    return new Response(JSON.stringify({ error: "invalid signature" }), { status: 400 });
  }

  try {
    switch (event.type) {
      case "checkout.session.completed":
        await handleCheckoutCompleted(event.data.object as Stripe.Checkout.Session);
        break;
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
        await handleSubscriptionEvent(event.data.object as Stripe.Subscription);
        break;
      default:
        break;
    }
  } catch (err) {
    // Stripe retries on any non-2xx response for events it genuinely
    // delivered -- a thrown error here (including the two new throws above)
    // must propagate to a 500 so a real, transient failure gets retried
    // instead of silently returning 200 with the tier left wrong.
    console.error(`stripe-webhook: handler error for event ${event.id} (${event.type}): ${err instanceof Error ? err.message : String(err)}`);
    return new Response(JSON.stringify({ error: "internal error" }), { status: 500 });
  }

  return new Response(JSON.stringify({ received: true }), { status: 200 });
});
