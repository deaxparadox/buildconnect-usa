import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

const directorySearch = z.object({
  trades: z.array(z.string()).catch([]),
  city: z.string().optional(),
  q: z.string().catch(""),
  sort: z.enum(["relevant", "newest", "alphabetical"]).catch("relevant"),
  page: z.number().int().min(1).catch(1),
});

export const Route = createFileRoute("/contractors")({
  validateSearch: directorySearch,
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
  component: DirectoryPage,
});

export type ContractorSearchRow = {
  id: string;
  user_id: string;
  slug: string;
  company_name: string;
  tagline: string | null;
  about: string | null;
  logo_url: string | null;
  cover_url: string | null;
  website: string | null;
  city_id: string | null;
  state: string | null;
  service_areas: string[] | null;
  year_founded: number | null;
  team_size: string | null;
  membership_tier: string;
  verification_status: string;
  insurance_verified: boolean;
  bonded: boolean;
  featured: boolean;
  linkedin: string | null;
  facebook: string | null;
  instagram: string | null;
  created_at: string;
  updated_at: string;
  total_count: number;
};

const PAGE_SIZE = 20;

function useCities() {
  return useQuery({
    queryKey: ["cities"],
    queryFn: async () => {
      // "cities" isn't in the generated types yet (schema not regenerated) — same
      // cast pattern used for the RPC call and contractor_profiles_public elsewhere.
      const { data, error } = await (supabase as any)
        .from("cities")
        .select("id, slug, name")
        .order("sort_order");
      if (error) throw error;
      return data as { id: string; slug: string; name: string }[];
    },
    staleTime: 60 * 60 * 1000,
  });
}

function useTrades() {
  return useQuery({
    queryKey: ["trades"],
    queryFn: async () => {
      const { data, error } = await supabase.from("trades").select("id, slug, name").order("sort_order");
      if (error) throw error;
      return data;
    },
    staleTime: 60 * 60 * 1000,
  });
}

function useDirectorySearch(search: z.infer<typeof directorySearch>) {
  const { data: cities } = useCities();
  const { data: trades } = useTrades();

  return useQuery({
    queryKey: ["contractor-search", search, !!cities, !!trades],
    enabled: !!cities && !!trades,
    queryFn: async () => {
      const cityId = search.city ? cities!.find((c) => c.slug === search.city)?.id ?? null : null;
      const tradeIds = search.trades
        .map((slug) => trades!.find((t) => t.slug === slug)?.id)
        .filter((id): id is string => !!id);

      const { data, error } = await (supabase as any).rpc("search_contractors", {
        p_trade_ids: tradeIds.length ? tradeIds : null,
        p_city_id: cityId,
        p_query: search.q || null,
        p_sort: search.sort,
        p_page: search.page,
        p_page_size: PAGE_SIZE,
      });
      if (error) throw error;
      return (data ?? []) as ContractorSearchRow[];
    },
  });
}

function DirectoryPage() {
  const search = Route.useSearch();
  const { data: rows, isLoading, isError, refetch } = useDirectorySearch(search);
  const totalCount = rows?.[0]?.total_count ?? 0;

  return (
    <div className="container-app py-16">
      <h1 className="font-display text-4xl font-bold uppercase">Contractor directory</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        {totalCount > 0 ? `${totalCount} verified pros and counting.` : "Search verified pros by trade, city, and license."}
      </p>
      <div className="mt-10 flex items-center gap-3 border border-border bg-card p-4">
        <Search className="h-5 w-5 text-muted-foreground" />
        <span className="text-sm text-muted-foreground">
          {isLoading ? "Loading…" : isError ? "Failed to load." : `${rows?.length ?? 0} results on this page`}
        </span>
      </div>
    </div>
  );
}
