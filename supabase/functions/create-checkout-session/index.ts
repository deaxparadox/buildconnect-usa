// create-checkout-session
//
// Authenticated-JWT-only (the caller's own session -- this is invoked by our
// frontend on behalf of a signed-in user, not by Stripe, so no shared-secret
// or webhook-signature scheme is needed here; the platform's own JWT gate is
// left on, verify_jwt defaults to true -- see supabase/config.toml, no entry
// needed for this function since we want the default behavior).
//
// See docs/specs/2026-07-10-stripe-memberships.md, "Checkout".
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
const SUPABASE_ANON_KEY = requireEnv("SUPABASE_ANON_KEY");
const SERVICE_ROLE_KEY = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
const STRIPE_SECRET_KEY = requireEnv("STRIPE_SECRET_KEY");

const stripe = new Stripe(STRIPE_SECRET_KEY);
const serviceClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

// Edge Functions run on a separate Deno runtime that does not add CORS
// headers automatically -- every response (including the OPTIONS preflight)
// must set these explicitly, or the browser-invoked caller gets blocked
// client-side before the request is even sent.
// https://supabase.com/docs/guides/functions/cors
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const TIER_TO_LOOKUP_KEY: Record<string, string> = {
  pro: "pro_monthly",
  elite: "elite_monthly",
};

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  // The request's own Origin header, not a client-supplied body field or a
  // hardcoded secret -- browsers set this to the actual requesting page's
  // origin and it cannot be overridden by page JS, so it's a safe base for
  // the redirect URLs without needing a SITE_URL secret kept in sync across
  // local dev / preview / production environments.
  const origin = req.headers.get("Origin");
  if (!origin) {
    return jsonResponse({ error: "missing Origin header" }, 400);
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return jsonResponse({ error: "unauthorized" }, 401);
  }

  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) {
    return jsonResponse({ error: "unauthorized" }, 401);
  }
  const userId = userData.user.id;

  let tier: string | undefined;
  try {
    ({ tier } = await req.json());
  } catch {
    return jsonResponse({ error: "invalid JSON body" }, 400);
  }
  const lookupKey = tier ? TIER_TO_LOOKUP_KEY[tier] : undefined;
  if (!lookupKey) {
    return jsonResponse({ error: "tier must be 'pro' or 'elite'" }, 400);
  }

  const { data: profile, error: profileError } = await serviceClient
    .from("contractor_profiles")
    .select("stripe_customer_id, email, company_name")
    .eq("user_id", userId)
    .maybeSingle();
  if (profileError) {
    return jsonResponse({ error: profileError.message }, 500);
  }
  if (!profile) {
    return jsonResponse({ error: "complete your contractor profile before subscribing" }, 400);
  }

  let customerId = profile.stripe_customer_id as string | null;
  if (!customerId) {
    // metadata.user_id: a second, belt-and-suspenders lookup path so a
    // customer.subscription.* event can still resolve to a user even if it
    // arrives before checkout.session.completed has persisted
    // stripe_subscription_id (real risk given Stripe's documented
    // out-of-order delivery) -- see stripe-webhook's resolveUserIdByCustomer.
    const customer = await stripe.customers.create({
      email: userData.user.email ?? undefined,
      name: profile.company_name ?? undefined,
      metadata: { user_id: userId },
    });
    customerId = customer.id;
    const { error: updateError } = await serviceClient
      .from("contractor_profiles")
      .update({ stripe_customer_id: customerId })
      .eq("user_id", userId);
    if (updateError) {
      return jsonResponse({ error: updateError.message }, 500);
    }
  }

  const prices = await stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 });
  const price = prices.data[0];
  if (!price) {
    return jsonResponse(
      { error: `no active Stripe Price found for lookup_key '${lookupKey}' -- create it in the Stripe test-mode dashboard first` },
      500,
    );
  }

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    client_reference_id: userId, // how the webhook maps checkout.session.completed back to this user
    line_items: [{ price: price.id, quantity: 1 }],
    success_url: `${origin}/dashboard?checkout=success`,
    cancel_url: `${origin}/pricing?checkout=cancelled`,
  });

  return jsonResponse({ url: session.url }, 200);
});
