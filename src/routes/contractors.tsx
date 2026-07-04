import { createFileRoute } from "@tanstack/react-router";
import { Search } from "lucide-react";

export const Route = createFileRoute("/contractors")({
  head: () => ({
    meta: [
      { title: "Find Verified Contractors — BuildConnect USA" },
      {
        name: "description",
        content:
          "Search verified contractors, GCs, architects, and engineers by trade, city, and license status across America.",
      },
    ],
  }),
  component: DirectoryPlaceholder,
});

function DirectoryPlaceholder() {
  return (
    <div className="container-app py-16">
      <h1 className="font-display text-4xl font-bold uppercase">Contractor directory</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        Search 2,400+ verified pros by trade, city, and license. Full directory
        with filters launches in Phase 2.
      </p>
      <div className="mt-10 flex items-center gap-3 border border-border bg-card p-4">
        <Search className="h-5 w-5 text-muted-foreground" />
        <input
          placeholder="Trade, company, or city — e.g. 'framing los angeles'"
          className="flex-1 bg-transparent text-sm outline-none"
          disabled
        />
      </div>
    </div>
  );
}
