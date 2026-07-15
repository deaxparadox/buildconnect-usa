import { useState } from "react";
import { createFileRoute, notFound, Link, useNavigate } from "@tanstack/react-router";
import { useSuspenseQuery, queryOptions } from "@tanstack/react-query";
import { BadgeCheck, Globe, MapPin, Instagram, Facebook, Linkedin, Lock, Loader2, Star } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { useCities } from "@/hooks/use-cities";
import { useOwnMembershipTier } from "@/hooks/use-own-membership-tier";
import { ContractorReviewsSection, type ReviewWithReviewer } from "@/components/contractor-reviews-section";
import { ContractorProjectsSection, type ProjectWithPhotos } from "@/components/contractor-projects-section";

const contractorQuery = (slug: string) =>
  queryOptions({
    queryKey: ["contractor", slug],
    queryFn: async () => {
      // contractor_profiles_public's direct grant was revoked (Task 2 of the
      // Stripe memberships plan) -- this RPC is the only remaining public
      // read path, and stays ungated (individual profile pages are public by
      // design, only the aggregate directory is tier-gated).
      const { data, error } = await (supabase as any).rpc("get_public_contractor_by_slug", {
        target_slug: slug,
      });
      if (error) throw error;
      // get_public_contractor_by_slug is declared RETURNS public.contractor_profiles_public
      // (a non-SETOF composite), so a missing slug comes back as a truthy
      // object with every field null rather than a real JS null -- same
      // quirk get_own_contractor_profile() has (see use-own-membership-tier.ts).
      // Check a real column instead of the object's own truthiness, and do
      // it before the trades query so we never run that query with a null id.
      if (!data?.id) throw notFound();
      const { data: tradeRows, error: tradesError } = await supabase
        .from("contractor_trades")
        .select("trades(id, name, slug)")
        .eq("contractor_id", (data as any).id);
      if (tradesError) throw tradesError;
      const { data: reviewRows, error: reviewsError } = await (supabase as any).rpc("get_reviews_for_contractor", {
        p_target_user_id: (data as any).user_id,
      });
      if (reviewsError) throw reviewsError;
      const { data: projectRows, error: projectsError } = await (supabase as any).rpc("get_projects_for_contractor", {
        p_contractor_id: (data as any).id,
      });
      if (projectsError) throw projectsError;
      return { ...(data as any), contractor_trades: tradeRows, reviews: reviewRows ?? [], projects: projectRows ?? [] };
    },
  });

// Raw contact fields (phone/email/license) have no direct reveal path.
// Nobody but the owner/admin can read them (see the security-fixes
// migration) — a signed-in visitor reaches the contractor via messaging
// (get_or_create_conversation) instead of ever seeing phone/email here.

export const Route = createFileRoute("/contractor/$slug")({
  loader: ({ context, params }) => context.queryClient.ensureQueryData(contractorQuery(params.slug)),
  head: ({ loaderData }) => ({
    meta: loaderData
      ? [
          { title: `${loaderData.company_name} — BuildConnect USA` },
          {
            name: "description",
            content: loaderData.tagline || `${loaderData.company_name} on BuildConnect USA — verified contractor in ${loaderData.city ?? "California"}.`,
          },
          { property: "og:title", content: loaderData.company_name },
          ...(loaderData.logo_url ? [{ property: "og:image", content: loaderData.logo_url }] : []),
        ]
      : [{ title: "Contractor — BuildConnect USA" }],
  }),
  component: ContractorPage,
  notFoundComponent: () => (
    <div className="container-app py-24 text-center">
      <h1 className="font-display text-3xl font-bold uppercase">Contractor not found</h1>
      <Link to="/contractors" className="mt-4 inline-block text-sm underline">Back to directory</Link>
    </div>
  ),
  errorComponent: ({ error }) => (
    <div className="container-app py-24 text-center">
      <p className="text-sm text-destructive">{error.message}</p>
    </div>
  ),
});

function ContractorPage() {
  const { slug } = Route.useParams();
  const { data: c } = useSuspenseQuery(contractorQuery(slug));
  const { user, loading: authLoading } = useAuth();
  const { tier: myTier, isLoading: loadingTier } = useOwnMembershipTier();
  const { data: cities } = useCities();
  const navigate = useNavigate();
  const [messaging, setMessaging] = useState(false);
  const cityName = cities?.find((city) => city.id === c.city_id)?.name;
  const trades = (c.contractor_trades ?? []).map((t: any) => t.trades).filter(Boolean);
  const reviews = (c.reviews ?? []) as ReviewWithReviewer[];
  const reviewCount = reviews.length;
  const averageRating = reviewCount > 0 ? reviews.reduce((sum, r) => sum + r.rating, 0) / reviewCount : null;
  const projects = (c.projects ?? []) as ProjectWithPhotos[];

  async function handleMessage() {
    setMessaging(true);
    try {
      const { data, error } = await (supabase as any).rpc("get_or_create_conversation", {
        other_user_id: c.user_id,
      });
      if (error) throw error;
      navigate({ to: "/dashboard/messages/$conversationId", params: { conversationId: data } });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to start conversation");
    } finally {
      setMessaging(false);
    }
  }

  return (
    <div className="bg-background">
      {c.cover_url && (
        <div className="h-40 w-full overflow-hidden sm:h-56 lg:h-64">
          <img src={c.cover_url} alt="" className="h-full w-full object-cover" />
        </div>
      )}
      <div className="border-b border-border bg-ink text-background">
        <div className="container-app py-14">
          <div className="flex flex-wrap items-start gap-6">
            <div className={cn("h-24 w-24 shrink-0 border border-background/20 bg-background/5", c.cover_url && "-mt-16")}>
              {c.logo_url ? (
                <img src={c.logo_url} alt={c.company_name} className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-2xl font-bold text-gold">
                  {c.company_name.charAt(0)}
                </div>
              )}
            </div>
            <div className="flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-4xl font-bold uppercase">{c.company_name}</h1>
                {c.verification_status === "verified" && (
                  <Badge className="bg-gold text-gold-foreground"><BadgeCheck className="mr-1 h-3 w-3" />Verified</Badge>
                )}
                {c.membership_tier !== "free" && (
                  <Badge variant="outline" className="border-gold text-gold uppercase">{c.membership_tier}</Badge>
                )}
              </div>
              {c.tagline && <p className="mt-2 text-lg text-background/80">{c.tagline}</p>}
              <div className="mt-3 flex flex-wrap items-center gap-4 text-sm text-background/70">
                {reviewCount > 0 ? (
                  <span className="flex items-center gap-1">
                    <Star className="h-4 w-4 fill-gold text-gold" />
                    {averageRating!.toFixed(1)} ({reviewCount} {reviewCount === 1 ? "review" : "reviews"})
                  </span>
                ) : (
                  <span>No reviews yet</span>
                )}
                {(cityName || c.state) && (
                  <span className="flex items-center gap-1"><MapPin className="h-4 w-4" />{[cityName, c.state].filter(Boolean).join(", ")}</span>
                )}
                {c.year_founded && <span>Since {c.year_founded}</span>}
                {c.team_size && <span>{c.team_size} team</span>}
              </div>
            </div>
            {authLoading ? null : !user && (
              <Button className="bg-gold text-gold-foreground hover:bg-gold/90" asChild>
                <Link to="/auth"><Lock className="mr-2 h-4 w-4" />Sign in to contact</Link>
              </Button>
            )}
          </div>
        </div>
      </div>

      <div className="container-app grid gap-10 py-12 lg:grid-cols-3">
        <section className="lg:col-span-2 space-y-8">
          {c.about && (
            <div>
              <h2 className="font-display text-xl font-bold uppercase">About</h2>
              <p className="mt-3 whitespace-pre-line text-foreground/80">{c.about}</p>
            </div>
          )}
          {trades.length > 0 && (
            <div>
              <h2 className="font-display text-xl font-bold uppercase">Trades</h2>
              <div className="mt-3 flex flex-wrap gap-2">
                {trades.map((t: any) => (
                  <Badge key={t.id} variant="outline">{t.name}</Badge>
                ))}
              </div>
            </div>
          )}
          <ContractorProjectsSection slug={slug} projects={projects} />
          <ContractorReviewsSection
            slug={slug}
            targetUserId={c.user_id}
            reviews={reviews}
            viewerUserId={user?.id ?? null}
            authLoading={authLoading}
          />
        </section>

        <aside className="space-y-6">
          <div className="border border-border bg-card p-6">
            <h3 className="font-display text-sm font-bold uppercase">Contact</h3>
            <ul className="mt-3 space-y-2 text-sm">
              {c.website && (
                <li className="flex items-center gap-2"><Globe className="h-4 w-4 text-muted-foreground" /><a className="underline" href={c.website} target="_blank" rel="noreferrer">Website</a></li>
              )}
              {authLoading ? (
                // useAuth's getSession() call hasn't resolved yet -- render
                // nothing rather than flash the signed-out "Sign in to see
                // phone & email" prompt at an already-authenticated visitor.
                null
              ) : user ? (
                user.id === c.user_id ? (
                  <li className="text-muted-foreground">This is your own profile.</li>
                ) : loadingTier ? (
                  // useOwnMembershipTier's query is still in flight -- render
                  // nothing rather than flash the "Upgrade" prompt at a
                  // Pro/Elite user before we actually know their tier.
                  null
                ) : myTier === "free" || myTier === null ? (
                  <li>
                    <Button size="sm" asChild variant="outline">
                      <Link to="/pricing">Upgrade to message contractors</Link>
                    </Button>
                  </li>
                ) : (
                  <li>
                    <Button size="sm" onClick={() => handleMessage()} disabled={messaging}>
                      {messaging && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Message
                    </Button>
                  </li>
                )
              ) : (
                <li className="flex items-center gap-2 text-muted-foreground"><Lock className="h-4 w-4" /><Link to="/auth" className="underline">Sign in</Link> to see phone & email</li>
              )}
            </ul>
            {(c.instagram || c.facebook || c.linkedin) && (
              <div className="mt-4 flex gap-3 border-t border-border pt-4">
                {c.instagram && <a href={c.instagram.startsWith("http") ? c.instagram : `https://instagram.com/${c.instagram.replace("@","")}`} target="_blank" rel="noreferrer"><Instagram className="h-5 w-5" /></a>}
                {c.facebook && <a href={c.facebook} target="_blank" rel="noreferrer"><Facebook className="h-5 w-5" /></a>}
                {c.linkedin && <a href={c.linkedin} target="_blank" rel="noreferrer"><Linkedin className="h-5 w-5" /></a>}
              </div>
            )}
          </div>

          <div className="border border-border bg-card p-6">
            <h3 className="font-display text-sm font-bold uppercase">Credentials</h3>
            <ul className="mt-3 space-y-2 text-sm text-foreground/80">
              {c.insurance_verified && <li className="flex items-center gap-1"><BadgeCheck className="h-4 w-4 text-gold" /> Insured</li>}
              {c.bonded && <li className="flex items-center gap-1"><BadgeCheck className="h-4 w-4 text-gold" /> Bonded</li>}
              {!authLoading && !user && <li className="flex items-center gap-2 text-muted-foreground"><Lock className="h-4 w-4" /><Link to="/auth" className="underline">Sign in</Link> to see more</li>}
              {!authLoading && user && !c.insurance_verified && !c.bonded && (
                <li className="text-muted-foreground">No credentials listed.</li>
              )}
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
