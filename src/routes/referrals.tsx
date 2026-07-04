import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/referrals")({
  head: () => ({
    meta: [
      { title: "Referral Board — BuildConnect USA" },
      { name: "description", content: "Active construction job referrals — find subs and projects fast." },
    ],
  }),
  component: () => (
    <div className="container-app py-16">
      <h1 className="font-display text-4xl font-bold uppercase">Referral Board</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        Post a need, find a sub, win a job. Referral board launches in Phase 3.
      </p>
    </div>
  ),
});
