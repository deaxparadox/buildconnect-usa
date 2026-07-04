import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/pricing")({
  head: () => ({
    meta: [
      { title: "Membership Plans — BuildConnect USA" },
      { name: "description", content: "Free, Pro $99/mo, Elite $299/mo. Membership plans for contractors." },
    ],
  }),
  component: () => (
    <div className="container-app py-16 text-center">
      <h1 className="font-display text-4xl font-bold uppercase">Membership plans</h1>
      <p className="mx-auto mt-3 max-w-xl text-muted-foreground">
        See full plan comparison on the landing page. Stripe checkout launches
        in Phase 4.
      </p>
      <Link
        to="/"
        hash="pricing"
        className="mt-8 inline-flex bg-gold px-6 py-3 text-sm font-bold uppercase tracking-wider text-gold-foreground"
      >
        See plans
      </Link>
    </div>
  ),
});
