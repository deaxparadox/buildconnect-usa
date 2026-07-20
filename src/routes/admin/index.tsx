import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/admin/")({
  head: () => ({ meta: [{ title: "Admin Overview — BuildConnect USA" }] }),
  component: AdminOverview,
});

interface OverviewStats {
  pending_verification_count: number;
  unverified_count: number;
  verified_count: number;
  rejected_count: number;
  free_tier_count: number;
  pro_tier_count: number;
  elite_tier_count: number;
  total_reviews: number;
  total_projects: number;
}

function AdminOverview() {
  const [stats, setStats] = useState<OverviewStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (supabase as any)
      .rpc("admin_get_overview_stats")
      .then(({ data, error }: { data: OverviewStats[] | null; error: unknown }) => {
        if (!error && data && data.length > 0) setStats(data[0]);
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="container-app flex min-h-[40vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!stats) {
    return (
      <div className="container-app py-12 max-w-3xl">
        <p className="mt-8 text-destructive">Something went wrong loading the overview.</p>
      </div>
    );
  }

  return (
    <div className="container-app py-12 max-w-3xl">
      <h1 className="mt-4 font-display text-3xl font-bold uppercase">Admin Overview</h1>

      <Link
        to="/admin/verification"
        className="mt-8 block border border-border bg-card p-4 hover:bg-accent"
      >
        <p className="text-sm text-muted-foreground">Pending verification</p>
        <p className="font-display text-3xl font-bold">{stats.pending_verification_count}</p>
      </Link>

      <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3">
        <div className="border border-border p-4">
          <p className="text-sm text-muted-foreground">Unverified</p>
          <p className="text-xl font-bold">{stats.unverified_count}</p>
        </div>
        <div className="border border-border p-4">
          <p className="text-sm text-muted-foreground">Verified</p>
          <p className="text-xl font-bold">{stats.verified_count}</p>
        </div>
        <div className="border border-border p-4">
          <p className="text-sm text-muted-foreground">Rejected</p>
          <p className="text-xl font-bold">{stats.rejected_count}</p>
        </div>
        <div className="border border-border p-4">
          <p className="text-sm text-muted-foreground">Free tier</p>
          <p className="text-xl font-bold">{stats.free_tier_count}</p>
        </div>
        <div className="border border-border p-4">
          <p className="text-sm text-muted-foreground">Pro tier</p>
          <p className="text-xl font-bold">{stats.pro_tier_count}</p>
        </div>
        <div className="border border-border p-4">
          <p className="text-sm text-muted-foreground">Elite tier</p>
          <p className="text-xl font-bold">{stats.elite_tier_count}</p>
        </div>
        <div className="border border-border p-4">
          <p className="text-sm text-muted-foreground">Total reviews</p>
          <p className="text-xl font-bold">{stats.total_reviews}</p>
        </div>
        <div className="border border-border p-4">
          <p className="text-sm text-muted-foreground">Total projects</p>
          <p className="text-xl font-bold">{stats.total_projects}</p>
        </div>
      </div>
    </div>
  );
}
