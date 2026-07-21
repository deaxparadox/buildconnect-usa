import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { HardHat, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/waitlist")({
  head: () => ({
    meta: [
      { title: "Join the waitlist — BuildConnect USA" },
      { name: "description", content: "Not in our launch area yet? Join the waitlist and we'll email you when BuildConnect reaches you." },
    ],
  }),
  component: WaitlistPage,
});

function WaitlistPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [loading, setLoading] = useState(false);
  const [joined, setJoined] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const { error } = await (supabase as any).rpc("join_waitlist", {
        p_name: name,
        p_email: email,
        p_city: city,
        p_state: state,
      });
      if (error) throw error;
      setJoined(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not join the waitlist");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="container-app flex min-h-[80vh] items-center justify-center py-16">
      <div className="w-full max-w-md border border-border bg-card p-8">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center bg-gold text-gold-foreground">
            <HardHat className="h-5 w-5" />
          </div>
          <span className="font-display text-lg font-bold uppercase tracking-tight">
            Build<span className="text-gold">Connect</span>
          </span>
        </div>
        <h1 className="mt-6 font-display text-3xl font-bold uppercase">Join the waitlist</h1>

        {joined ? (
          <p className="mt-4 text-sm text-muted-foreground">
            You're on the list — we'll email you as soon as BuildConnect launches near you.
          </p>
        ) : (
          <>
            <p className="mt-2 text-sm text-muted-foreground">
              Not in our launch area yet? Tell us where you are and we'll let you know the moment we reach you.
            </p>
            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <Label htmlFor="waitlist-name">Name</Label>
                <Input id="waitlist-name" value={name} onChange={(e) => setName(e.target.value)} required />
              </div>
              <div>
                <Label htmlFor="waitlist-email">Email</Label>
                <Input id="waitlist-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </div>
              <div>
                <Label htmlFor="waitlist-city">City</Label>
                <Input id="waitlist-city" value={city} onChange={(e) => setCity(e.target.value)} required />
              </div>
              <div>
                <Label htmlFor="waitlist-state">State</Label>
                <Input id="waitlist-state" value={state} onChange={(e) => setState(e.target.value)} required />
              </div>
              <Button type="submit" disabled={loading} className="w-full bg-gold text-gold-foreground hover:bg-gold/90">
                {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Join the waitlist
              </Button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
