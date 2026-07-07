import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useCities } from "@/hooks/use-cities";

export const Route = createFileRoute("/_admin/verification/")({
  head: () => ({ meta: [{ title: "Verification Queue — Admin — BuildConnect USA" }] }),
  component: AdminVerificationQueue,
});

type QueueRow = {
  id: string;
  slug: string;
  company_name: string;
  city_id: string | null;
  state: string;
  verification_status: "unverified" | "pending" | "verified" | "rejected";
  rejection_reason: string | null;
  updated_at: string;
};

function useQueue(statusFilter: string[]) {
  return useQuery({
    queryKey: ["admin_verification_queue", statusFilter],
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("admin_list_verification_queue", {
        status_filter: statusFilter,
      });
      if (error) throw error;
      return data as QueueRow[];
    },
  });
}

function QueueTable({ rows, cities, emptyMessage }: { rows: QueueRow[]; cities: { id: string; name: string }[] | undefined; emptyMessage: string }) {
  if (!rows.length) {
    return <p className="mt-8 text-center text-muted-foreground">{emptyMessage}</p>;
  }
  return (
    <div className="mt-6 divide-y divide-border border border-border">
      {rows.map((row) => (
        <Link
          key={row.id}
          // `as any`: the `/admin/verification/$contractorId` route doesn't exist yet
          // (Task 6). Drop these casts once that route lands and the generated route
          // tree knows about it — see sibling precedent in dashboard/index.tsx (commit 715a4c8).
          to={"/admin/verification/$contractorId" as any}
          params={{ contractorId: row.id } as any}
          className="flex items-center justify-between gap-4 p-4 hover:bg-accent"
        >
          <div>
            <p className="font-medium">{row.company_name}</p>
            <p className="text-xs text-muted-foreground">
              {cities?.find((c) => c.id === row.city_id)?.name ?? "—"}, {row.state}
            </p>
            {row.rejection_reason && (
              <p className="mt-1 text-xs text-destructive">Rejected: {row.rejection_reason}</p>
            )}
          </div>
          <Badge variant={row.verification_status === "verified" ? "default" : "outline"} className="uppercase">
            {row.verification_status}
          </Badge>
        </Link>
      ))}
    </div>
  );
}

function AdminVerificationQueue() {
  const [tab, setTab] = useState<"pending" | "history">("pending");
  const { data: cities } = useCities();
  const { data: pending, isLoading: loadingPending } = useQueue(["pending"]);
  const { data: history, isLoading: loadingHistory } = useQueue(["verified", "rejected"]);

  return (
    <div className="container-app py-12">
      <h1 className="font-display text-3xl font-bold uppercase">Verification Queue</h1>

      <Tabs value={tab} onValueChange={(v) => setTab(v as "pending" | "history")} className="mt-6">
        <TabsList>
          <TabsTrigger value="pending">Pending</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
        </TabsList>
        <TabsContent value="pending">
          {loadingPending ? (
            <Loader2 className="mt-8 h-6 w-6 animate-spin text-muted-foreground" />
          ) : (
            <QueueTable rows={pending ?? []} cities={cities} emptyMessage="No submissions waiting for review." />
          )}
        </TabsContent>
        <TabsContent value="history">
          {loadingHistory ? (
            <Loader2 className="mt-8 h-6 w-6 animate-spin text-muted-foreground" />
          ) : (
            <QueueTable rows={[...(history ?? [])].reverse()} cities={cities} emptyMessage="No decisions yet." />
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
