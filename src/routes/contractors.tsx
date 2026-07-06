import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { Check, ChevronsUpDown, Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const directorySearch = z.object({
  trades: z.string().catch(""),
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

function FilterBar({
  search,
  cities,
  trades,
}: {
  search: z.infer<typeof directorySearch>;
  cities: { id: string; slug: string; name: string }[];
  trades: { id: string; slug: string; name: string }[];
}) {
  const navigate = useNavigate({ from: Route.fullPath });
  const [cityOpen, setCityOpen] = useState(false);
  const [tradeOpen, setTradeOpen] = useState(false);
  const selectedCity = cities.find((c) => c.slug === search.city);
  const selectedTrades = search.trades ? search.trades.split(",") : [];

  function updateSearch(patch: Partial<z.infer<typeof directorySearch>>) {
    navigate({ search: (prev) => ({ ...prev, ...patch, page: 1 }) });
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Input
        placeholder="Company name"
        defaultValue={search.q}
        onChange={(e) => updateSearch({ q: e.target.value })}
        className="max-w-xs"
      />

      <Popover open={cityOpen} onOpenChange={setCityOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" role="combobox" aria-expanded={cityOpen} className="justify-between">
            {selectedCity ? selectedCity.name : "Any city"}
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-64 p-0">
          <Command>
            <CommandInput placeholder="Search city…" />
            <CommandList>
              <CommandEmpty>No city found.</CommandEmpty>
              <CommandGroup>
                <CommandItem onSelect={() => { updateSearch({ city: undefined }); setCityOpen(false); }}>
                  Any city
                </CommandItem>
                {cities.map((c) => (
                  <CommandItem
                    key={c.id}
                    value={c.name}
                    onSelect={() => { updateSearch({ city: c.slug }); setCityOpen(false); }}
                  >
                    <Check className={cn("mr-2 h-4 w-4", search.city === c.slug ? "opacity-100" : "opacity-0")} />
                    {c.name}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      <Popover open={tradeOpen} onOpenChange={setTradeOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" role="combobox" aria-expanded={tradeOpen} className="justify-between">
            {selectedTrades.length ? `${selectedTrades.length} trade${selectedTrades.length > 1 ? "s" : ""}` : "Any trade"}
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-64 p-0">
          <Command>
            <CommandInput placeholder="Search trade…" />
            <CommandList>
              <CommandEmpty>No trade found.</CommandEmpty>
              <CommandGroup>
                {trades.map((t) => {
                  const checked = selectedTrades.includes(t.slug);
                  return (
                    <CommandItem
                      key={t.id}
                      value={t.name}
                      onSelect={() =>
                        updateSearch({
                          trades: (checked
                            ? selectedTrades.filter((s) => s !== t.slug)
                            : [...selectedTrades, t.slug]
                          ).join(","),
                        })
                      }
                    >
                      <Check className={cn("mr-2 h-4 w-4", checked ? "opacity-100" : "opacity-0")} />
                      {t.name}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      <select
        className="h-9 border border-input bg-transparent px-3 text-sm"
        value={search.sort}
        onChange={(e) => updateSearch({ sort: e.target.value as typeof search.sort })}
      >
        <option value="relevant">Most relevant</option>
        <option value="newest">Newest</option>
        <option value="alphabetical">Alphabetical</option>
      </select>

      {selectedTrades.map((slug) => {
        const t = trades.find((tr) => tr.slug === slug);
        if (!t) return null;
        return (
          <Badge key={slug} variant="outline" className="gap-1">
            {t.name}
            <button onClick={() => updateSearch({ trades: selectedTrades.filter((s) => s !== slug).join(",") })}>×</button>
          </Badge>
        );
      })}
    </div>
  );
}

function useDirectorySearch(
  search: z.infer<typeof directorySearch>,
  cities: { id: string; slug: string }[] | undefined,
  trades: { id: string; slug: string }[] | undefined,
) {
  return useQuery({
    queryKey: ["contractor-search", search, !!cities, !!trades],
    enabled: !!cities && !!trades,
    queryFn: async () => {
      const cityId = search.city ? cities!.find((c) => c.slug === search.city)?.id ?? null : null;
      const selectedTrades = search.trades ? search.trades.split(",") : [];
      const tradeIds = selectedTrades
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
  const { data: cities } = useCities();
  const { data: trades } = useTrades();
  const { data: rows, isLoading, isError, refetch } = useDirectorySearch(search, cities, trades);
  const totalCount = rows?.[0]?.total_count ?? 0;

  return (
    <div className="container-app py-16">
      <h1 className="font-display text-4xl font-bold uppercase">Contractor directory</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        {totalCount > 0 ? `${totalCount} verified pros and counting.` : "Search verified pros by trade, city, and license."}
      </p>
      <div className="mt-6">
        <FilterBar search={search} cities={cities ?? []} trades={trades ?? []} />
      </div>
      <div className="mt-10 flex items-center gap-3 border border-border bg-card p-4">
        <Search className="h-5 w-5 text-muted-foreground" />
        <span className="text-sm text-muted-foreground">
          {isLoading ? "Loading…" : isError ? "Failed to load." : `${rows?.length ?? 0} results on this page`}
        </span>
      </div>
    </div>
  );
}
