import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/admin/users")({
  head: () => ({ meta: [{ title: "Users — Admin — BuildConnect USA" }] }),
  component: AdminUsers,
});

type MembershipTier = "free" | "pro" | "elite";

interface ContractorRow {
  id: string;
  user_id: string;
  company_name: string;
  contact_email: string | null;
  login_email: string;
  slug: string;
  city: string | null;
  state: string | null;
  verification_status: "unverified" | "pending" | "verified" | "rejected";
  membership_tier: MembershipTier;
  featured: boolean;
  created_at: string;
}

function AdminUsers() {
  const [contractors, setContractors] = useState<ContractorRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [savingTierId, setSavingTierId] = useState<string | null>(null);
  const [savingFeaturedId, setSavingFeaturedId] = useState<string | null>(null);

  useEffect(() => {
    (supabase as any)
      .rpc("admin_list_contractors")
      .then(({ data, error }: { data: ContractorRow[] | null; error: unknown }) => {
        if (!error) setContractors((data ?? []) as ContractorRow[]);
      })
      .finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return contractors;
    return contractors.filter(
      (c) =>
        c.company_name.toLowerCase().includes(q) ||
        (c.contact_email ?? "").toLowerCase().includes(q) ||
        c.login_email.toLowerCase().includes(q),
    );
  }, [contractors, search]);

  async function handleTierChange(contractorId: string, tier: MembershipTier) {
    const prev = contractors.find((c) => c.id === contractorId)?.membership_tier;
    setSavingTierId(contractorId);
    setContractors((cs) => cs.map((c) => (c.id === contractorId ? { ...c, membership_tier: tier } : c)));
    try {
      const { error } = await (supabase as any).rpc("admin_set_membership_tier", {
        p_contractor_id: contractorId,
        p_tier: tier,
      });
      if (error) throw error;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update membership tier");
      if (prev) {
        setContractors((cs) => cs.map((c) => (c.id === contractorId ? { ...c, membership_tier: prev } : c)));
      }
    } finally {
      setSavingTierId(null);
    }
  }

  async function handleFeaturedToggle(contractorId: string, featured: boolean) {
    const prev = contractors.find((c) => c.id === contractorId)?.featured;
    setSavingFeaturedId(contractorId);
    setContractors((cs) => cs.map((c) => (c.id === contractorId ? { ...c, featured } : c)));
    try {
      const { error } = await (supabase as any).rpc("admin_set_featured", {
        p_contractor_id: contractorId,
        p_featured: featured,
      });
      if (error) throw error;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update featured status");
      if (prev !== undefined) {
        setContractors((cs) => cs.map((c) => (c.id === contractorId ? { ...c, featured: prev } : c)));
      }
    } finally {
      setSavingFeaturedId(null);
    }
  }

  if (loading) {
    return (
      <div className="container-app flex min-h-[40vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="container-app py-12 max-w-4xl">
      <h1 className="mt-4 font-display text-3xl font-bold uppercase">Users ({filtered.length})</h1>

      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Filter by company name or email…"
        className="mt-6 w-full border border-border bg-background p-2 text-sm"
      />

      {filtered.length === 0 ? (
        <p className="mt-8 text-muted-foreground">No contractors match.</p>
      ) : (
        <div className="mt-6 divide-y divide-border border border-border">
          {filtered.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center gap-4 p-4">
              <div className="min-w-[200px] flex-1">
                <Link to="/contractor/$slug" params={{ slug: c.slug }} className="font-medium hover:underline">
                  {c.company_name}
                </Link>
                <p className="text-sm text-muted-foreground">{c.login_email}</p>
                <p className="text-sm text-muted-foreground">
                  {c.city}
                  {c.city && c.state ? ", " : ""}
                  {c.state}
                </p>
              </div>
              <span className="text-xs uppercase text-muted-foreground">{c.verification_status}</span>
              <select
                value={c.membership_tier}
                onChange={(e) => handleTierChange(c.id, e.target.value as MembershipTier)}
                disabled={savingTierId === c.id}
                className="border border-border bg-background p-1.5 text-sm"
              >
                <option value="free">Free</option>
                <option value="pro">Pro</option>
                <option value="elite">Elite</option>
              </select>
              <label className="flex items-center gap-1.5 text-sm">
                <input
                  type="checkbox"
                  checked={c.featured}
                  disabled={savingFeaturedId === c.id}
                  onChange={(e) => handleFeaturedToggle(c.id, e.target.checked)}
                />
                Featured
              </label>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
