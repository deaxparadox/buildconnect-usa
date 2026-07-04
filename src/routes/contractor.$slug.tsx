import { createFileRoute, notFound, Link } from "@tanstack/react-router";
import { useSuspenseQuery, useQuery, queryOptions } from "@tanstack/react-query";
import { BadgeCheck, Globe, Phone, Mail, MapPin, Instagram, Facebook, Linkedin, Lock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";

const contractorQuery = (slug: string) =>
  queryOptions({
    queryKey: ["contractor", slug],
    queryFn: async () => {
      // Public view exposes only non-sensitive fields (no phone/email/license).
      const { data, error } = await (supabase as any)
        .from("contractor_profiles_public")
        .select("*, contractor_trades(trades(id, name, slug))")
        .eq("slug", slug)
        .maybeSingle();
      if (error) throw error;
      if (!data) throw notFound();
      return data as any;
    },
  });

const contractorContactQuery = (slug: string, enabled: boolean) =>
  queryOptions({
    queryKey: ["contractor-contact", slug],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("contractor_profiles")
        .select("phone, email, license_number, license_state")
        .eq("slug", slug)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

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
  const { user } = useAuth();
  const { data: contact } = useQuery(contractorContactQuery(slug, !!user));
  const phone = contact?.phone;
  const email = contact?.email;
  const license_number = contact?.license_number;
  const license_state = contact?.license_state;
  const trades = (c.contractor_trades ?? []).map((t: any) => t.trades).filter(Boolean);

  return (
    <div className="bg-background">
      <div className="border-b border-border bg-ink text-background">
        <div className="container-app py-14">
          <div className="flex flex-wrap items-start gap-6">
            <div className="h-24 w-24 shrink-0 border border-background/20 bg-background/5">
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
                {(c.city || c.state) && (
                  <span className="flex items-center gap-1"><MapPin className="h-4 w-4" />{[c.city, c.state].filter(Boolean).join(", ")}</span>
                )}
                {c.year_founded && <span>Since {c.year_founded}</span>}
                {c.team_size && <span>{c.team_size} team</span>}
              </div>
            </div>
            {user ? (
              (phone || email) && (
                <Button className="bg-gold text-gold-foreground hover:bg-gold/90" asChild>
                  <a href={email ? `mailto:${email}` : `tel:${phone}`}>Contact</a>
                </Button>
              )
            ) : (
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
          <div>
            <h2 className="font-display text-xl font-bold uppercase">Projects</h2>
            <p className="mt-3 text-sm text-muted-foreground">Project showcase launches in the next phase.</p>
          </div>
        </section>

        <aside className="space-y-6">
          <div className="border border-border bg-card p-6">
            <h3 className="font-display text-sm font-bold uppercase">Contact</h3>
            <ul className="mt-3 space-y-2 text-sm">
              {c.website && (
                <li className="flex items-center gap-2"><Globe className="h-4 w-4 text-muted-foreground" /><a className="underline" href={c.website} target="_blank" rel="noreferrer">Website</a></li>
              )}
              {user ? (
                <>
                  {phone && <li className="flex items-center gap-2"><Phone className="h-4 w-4 text-muted-foreground" />{phone}</li>}
                  {email && <li className="flex items-center gap-2"><Mail className="h-4 w-4 text-muted-foreground" />{email}</li>}
                </>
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
              {user && license_number && <li>License #{license_number}{license_state ? ` (${license_state})` : ""}</li>}
              {c.insurance_verified && <li className="flex items-center gap-1"><BadgeCheck className="h-4 w-4 text-gold" /> Insured</li>}
              {c.bonded && <li className="flex items-center gap-1"><BadgeCheck className="h-4 w-4 text-gold" /> Bonded</li>}
              {!user && <li className="flex items-center gap-2 text-muted-foreground"><Lock className="h-4 w-4" /><Link to="/auth" className="underline">Sign in</Link> to see license #</li>}
              {user && !license_number && !c.insurance_verified && !c.bonded && (
                <li className="text-muted-foreground">No credentials listed.</li>
              )}
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
