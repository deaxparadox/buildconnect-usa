import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Check, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/hooks/use-auth";
import { useOwnMembershipTier } from "@/hooks/use-own-membership-tier";

export const Route = createFileRoute("/pricing")({
  head: () => ({
    meta: [
      { title: "Membership Plans — BuildConnect USA" },
      { name: "description", content: "Free, Pro, and Elite membership plans for verified contractors." },
    ],
  }),
  component: PricingPage,
});

// Prices are explicitly placeholder amounts pending Melvin's final confirm
// (see docs/specs/2026-07-10-stripe-memberships.md, "Out of scope").
const PLANS = [
  {
    tier: "free" as const,
    name: "Free",
    price: "$0",
    description: "A listed profile, and you can receive and reply to messages.",
    features: ["Public profile listing", "Receive & reply to messages", "No directory browsing"],
  },
  {
    tier: "pro" as const,
    name: "Pro",
    price: "$99/mo",
    description: "Browse the full directory and message any contractor directly.",
    features: ["Everything in Free", "Browse & search the directory", "Start new conversations"],
  },
  {
    tier: "elite" as const,
    name: "Elite",
    price: "$299/mo",
    description: "Everything in Pro, for firms who want top-tier standing in the network.",
    features: ["Everything in Pro", "Top-tier membership status"],
  },
];

function PricingPage() {
  const { user } = useAuth();
  const { tier: currentTier } = useOwnMembershipTier();
  const [checkingOutTier, setCheckingOutTier] = useState<string | null>(null);

  async function handleUpgrade(tier: "pro" | "elite") {
    setCheckingOutTier(tier);
    try {
      const { data, error } = await supabase.functions.invoke("create-checkout-session", {
        body: { tier },
      });
      if (error) throw error;
      if (!data?.url) throw new Error("no checkout URL returned");
      window.location.href = data.url;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to start checkout");
      setCheckingOutTier(null);
    }
  }

  return (
    <div className="container-app py-16">
      <div className="text-center">
        <h1 className="font-display text-4xl font-bold uppercase">Membership plans</h1>
        <p className="mx-auto mt-3 max-w-xl text-muted-foreground">
          Free lists your company. Pro and Elite unlock the full directory and messaging.
        </p>
      </div>

      <div className="mt-12 grid gap-6 md:grid-cols-3">
        {PLANS.map((plan) => {
          const isCurrent = currentTier === plan.tier;
          return (
            <Card key={plan.tier} className="flex flex-col p-6">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-xl font-bold uppercase">{plan.name}</h2>
                {isCurrent && <Badge variant="outline">Current plan</Badge>}
              </div>
              <p className="mt-2 text-3xl font-bold">{plan.price}</p>
              <p className="mt-2 text-sm text-muted-foreground">{plan.description}</p>
              <ul className="mt-4 flex-1 space-y-2 text-sm">
                {plan.features.map((f) => (
                  <li key={f} className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-gold" /> {f}
                  </li>
                ))}
              </ul>
              {plan.tier !== "free" && (
                <>
                  {!user ? (
                    <Button asChild className="mt-6 bg-gold text-gold-foreground hover:bg-gold/90">
                      <Link to="/auth" search={{ mode: "signup" }}>Sign up to upgrade</Link>
                    </Button>
                  ) : (
                    <Button
                      className="mt-6 bg-gold text-gold-foreground hover:bg-gold/90"
                      disabled={isCurrent || checkingOutTier === plan.tier}
                      onClick={() => handleUpgrade(plan.tier)}
                    >
                      {checkingOutTier === plan.tier && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                      {isCurrent ? "Current plan" : `Upgrade to ${plan.name}`}
                    </Button>
                  )}
                </>
              )}
            </Card>
          );
        })}
      </div>
    </div>
  );
}
