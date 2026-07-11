import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { BadgeCheck, Check, ChevronsUpDown, SlidersHorizontal } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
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
import { Skeleton } from "@/components/ui/skeleton";
import { Card } from "@/components/ui/card";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination";
import { cn } from "@/lib/utils";
import { useCities } from "@/hooks/use-cities";
import { useAuth } from "@/hooks/use-auth";
import { useOwnMembershipTier } from "@/hooks/use-own-membership-tier";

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

function ResponsiveFilters(props: React.ComponentProps<typeof FilterBar>) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="hidden md:block">
        <FilterBar {...props} />
      </div>
      <div className="md:hidden">
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>
            <Button variant="outline"><SlidersHorizontal className="mr-2 h-4 w-4" />Filters</Button>
          </SheetTrigger>
          <SheetContent side="bottom" className="max-h-[80vh] overflow-y-auto">
            <SheetHeader>
              <SheetTitle>Filters</SheetTitle>
            </SheetHeader>
            <div className="mt-4">
              <FilterBar {...props} />
            </div>
          </SheetContent>
        </Sheet>
      </div>
    </>
  );
}

function useDirectorySearch(
  search: z.infer<typeof directorySearch>,
  cities: { id: string; slug: string }[] | undefined,
  trades: { id: string; slug: string }[] | undefined,
  canBrowse: boolean,
) {
  return useQuery({
    queryKey: ["contractor-search", search, !!cities, !!trades],
    enabled: !!cities && !!trades && canBrowse,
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

function ContractorCard({ row, cityName }: { row: ContractorSearchRow; cityName?: string }) {
  return (
    <Link to="/contractor/$slug" params={{ slug: row.slug }}>
      <Card className="p-5 transition-shadow hover:shadow-md">
        <div className="flex items-center gap-3">
          <div className="h-12 w-12 shrink-0 border border-border bg-muted">
            {row.logo_url ? (
              <img src={row.logo_url} alt={row.company_name} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-lg font-bold text-gold">
                {row.company_name.charAt(0)}
              </div>
            )}
          </div>
          <div>
            <div className="flex items-center gap-1">
              <span className="font-display font-bold">{row.company_name}</span>
              {row.verification_status === "verified" && <BadgeCheck className="h-4 w-4 text-gold" />}
            </div>
            {cityName && <span className="text-xs text-muted-foreground">{cityName}, {row.state}</span>}
          </div>
        </div>
        {row.tagline && <p className="mt-3 text-sm text-muted-foreground">{row.tagline}</p>}
      </Card>
    </Link>
  );
}

function ResultsGrid({
  rows,
  isLoading,
  isError,
  onRetry,
  cities,
}: {
  rows: ContractorSearchRow[] | undefined;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  cities: { id: string; name: string }[];
}) {
  if (isLoading) {
    return (
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-28" />
        ))}
      </div>
    );
  }
  if (isError) {
    return (
      <div className="mt-8 border border-border bg-card p-8 text-center">
        <p className="text-sm text-destructive">Couldn't load contractors.</p>
        <Button variant="outline" className="mt-3" onClick={onRetry}>Retry</Button>
      </div>
    );
  }
  if (!rows || rows.length === 0) {
    return (
      <div className="mt-8 border border-border bg-card p-8 text-center text-muted-foreground">
        No contractors match your filters.
      </div>
    );
  }
  return (
    <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map((row) => (
        <ContractorCard key={row.id} row={row} cityName={cities.find((c) => c.id === row.city_id)?.name} />
      ))}
    </div>
  );
}

function UpgradePrompt({ signedIn }: { signedIn: boolean }) {
  return (
    <div className="mt-8 border border-border bg-card p-10 text-center">
      <h2 className="font-display text-xl font-bold uppercase">
        {signedIn ? "Upgrade to browse the directory" : "Sign in to browse the directory"}
      </h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
        {signedIn
          ? "A Pro or Elite membership unlocks searching and browsing every verified contractor."
          : "Create a free account, then upgrade to Pro or Elite to search the full directory."}
      </p>
      <Button asChild className="mt-6 bg-gold text-gold-foreground hover:bg-gold/90">
        <Link to={signedIn ? "/pricing" : "/auth"} search={signedIn ? undefined : { mode: "signup" }}>
          {signedIn ? "View plans" : "Sign up"}
        </Link>
      </Button>
    </div>
  );
}

function DirectoryPagination({ page, totalCount }: { page: number; totalCount: number }) {
  const navigate = useNavigate({ from: Route.fullPath });
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  if (totalPages <= 1) return null;
  return (
    <Pagination className="mt-8">
      <PaginationContent>
        <PaginationItem>
          <PaginationPrevious
            href="#"
            onClick={(e) => { e.preventDefault(); if (page > 1) navigate({ search: (p) => ({ ...p, page: page - 1 }) }); }}
          />
        </PaginationItem>
        {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
          <PaginationItem key={p}>
            <PaginationLink
              href="#"
              isActive={p === page}
              onClick={(e) => { e.preventDefault(); navigate({ search: (prev) => ({ ...prev, page: p }) }); }}
            >
              {p}
            </PaginationLink>
          </PaginationItem>
        ))}
        <PaginationItem>
          <PaginationNext
            href="#"
            onClick={(e) => { e.preventDefault(); if (page < totalPages) navigate({ search: (p) => ({ ...p, page: page + 1 }) }); }}
          />
        </PaginationItem>
      </PaginationContent>
    </Pagination>
  );
}

function DirectoryPage() {
  const search = Route.useSearch();
  const { user, loading: authLoading } = useAuth();
  const { tier, isLoading: loadingTier } = useOwnMembershipTier();
  const { data: cities } = useCities();
  const { data: trades } = useTrades();
  // Auth resolves asynchronously after first paint (useAuth starts at
  // user=null/loading=true), and useOwnMembershipTier reports isLoading:false
  // whenever userId is still undefined -- so tier-loading alone isn't a
  // reliable "we know the real state" signal on first mount. Fold both into
  // one flag so we never render the sign-in/upgrade prompt before auth is
  // actually known.
  const stillResolving = authLoading || loadingTier;
  const canBrowse = !!user && !stillResolving && tier !== "free" && tier !== null;
  const { data: rows, isLoading, isError, refetch } = useDirectorySearch(search, cities, trades, canBrowse);
  const totalCount = rows?.[0]?.total_count ?? 0;

  return (
    <div className="container-app py-16">
      <h1 className="font-display text-4xl font-bold uppercase">Contractor directory</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        {canBrowse && totalCount > 0 ? `${totalCount} verified pros and counting.` : "Search verified pros by trade, city, and license."}
      </p>
      {!stillResolving && !canBrowse ? (
        <UpgradePrompt signedIn={!!user} />
      ) : (
        <>
          <div className="mt-6">
            <ResponsiveFilters search={search} cities={cities ?? []} trades={trades ?? []} />
          </div>
          <ResultsGrid rows={rows} isLoading={isLoading || stillResolving} isError={isError} onRetry={refetch} cities={cities ?? []} />
          <DirectoryPagination page={search.page} totalCount={totalCount} />
        </>
      )}
    </div>
  );
}
