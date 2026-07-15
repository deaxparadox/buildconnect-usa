import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, LogOut, ExternalLink, Upload, BadgeCheck, Check, ChevronsUpDown, ArrowRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { cn } from "@/lib/utils";
import { useCities } from "@/hooks/use-cities";

export const Route = createFileRoute("/_authenticated/dashboard/")({
  head: () => ({ meta: [{ title: "Pro Dashboard — BuildConnect USA" }] }),
  component: DashboardPage,
});

function slugify(s: string) {
  return s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function DashboardPage() {
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const { data: profile, isLoading: loadingProfile } = useQuery({
    queryKey: ["contractor_profile", user.id],
    queryFn: async () => {
      // phone/email/license_number/license_state aren't SELECT-granted to
      // `authenticated` (see the security-fixes migration) — this RPC is the
      // owner's own carve-out to read their own contact fields.
      const { data, error } = await (supabase as any).rpc("get_own_contractor_profile");
      if (error) throw error;
      // A brand-new user with no profile row yet gets an object with every
      // field null (not JSON null) back from this non-SETOF function — check
      // `data?.id`, not just truthiness of `data` itself.
      if (!data?.id) return null;
      const { data: trades, error: tradesError } = await supabase
        .from("contractor_trades")
        .select("trade_id")
        .eq("contractor_id", data.id);
      if (tradesError) throw tradesError;
      return { ...data, contractor_trades: trades };
    },
  });

  const { data: trades } = useQuery({
    queryKey: ["trades"],
    queryFn: async () => {
      const { data, error } = await supabase.from("trades").select("*").order("sort_order");
      if (error) throw error;
      return data;
    },
  });

  const { data: cities } = useCities();

  const [form, setForm] = useState({
    company_name: "",
    tagline: "",
    about: "",
    website: "",
    phone: "",
    email: "",
    city_id: "" as string,
    state: "CA",
    license_number: "",
    license_state: "CA",
    year_founded: "",
    team_size: "",
    instagram: "",
    facebook: "",
    linkedin: "",
    insurance_verified: false,
    bonded: false,
    logo_url: "",
    cover_url: "",
  });
  const [selectedTrades, setSelectedTrades] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [cityOpen, setCityOpen] = useState(false);
  const [openingPortal, setOpeningPortal] = useState(false);

  async function handleManageMembership() {
    setOpeningPortal(true);
    try {
      const { data, error } = await supabase.functions.invoke("create-portal-session", {});
      if (error) throw error;
      if (!data?.url) throw new Error("no portal URL returned");
      window.location.href = data.url;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to open billing portal");
      setOpeningPortal(false);
    }
  }

  useEffect(() => {
    if (profile) {
      setForm({
        company_name: profile.company_name ?? "",
        tagline: profile.tagline ?? "",
        about: profile.about ?? "",
        website: profile.website ?? "",
        phone: profile.phone ?? "",
        email: profile.email ?? user.email ?? "",
        city_id: profile.city_id ?? "",
        state: profile.state ?? "CA",
        license_number: profile.license_number ?? "",
        license_state: profile.license_state ?? "CA",
        year_founded: profile.year_founded?.toString() ?? "",
        team_size: profile.team_size ?? "",
        instagram: profile.instagram ?? "",
        facebook: profile.facebook ?? "",
        linkedin: profile.linkedin ?? "",
        insurance_verified: profile.insurance_verified ?? false,
        bonded: profile.bonded ?? false,
        logo_url: profile.logo_url ?? "",
        cover_url: profile.cover_url ?? "",
      });
      setSelectedTrades((profile.contractor_trades ?? []).map((t: any) => t.trade_id));
    } else {
      setForm((f) => ({ ...f, email: user.email ?? "" }));
    }
  }, [profile, user.email]);

  async function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const ext = file.name.split(".").pop();
      const path = `${user.id}/logo-${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from("logos").upload(path, file, { upsert: true });
      if (error) throw error;
      const { data } = supabase.storage.from("logos").getPublicUrl(path);
      setForm((f) => ({ ...f, logo_url: data.publicUrl }));
      toast.success("Logo uploaded");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function handleCoverUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingCover(true);
    try {
      const ext = file.name.split(".").pop();
      const path = `${user.id}/cover-${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from("covers").upload(path, file, { upsert: true });
      if (error) throw error;
      const { data } = supabase.storage.from("covers").getPublicUrl(path);
      setForm((f) => ({ ...f, cover_url: data.publicUrl }));
      toast.success("Cover photo uploaded");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploadingCover(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        user_id: user.id,
        company_name: form.company_name,
        slug: profile?.slug ?? `${slugify(form.company_name)}-${user.id.slice(0, 6)}`,
        tagline: form.tagline || null,
        about: form.about || null,
        website: form.website || null,
        phone: form.phone || null,
        email: form.email || null,
        city_id: form.city_id || null,
        state: form.state,
        license_number: form.license_number || null,
        license_state: form.license_state || null,
        year_founded: form.year_founded ? parseInt(form.year_founded) : null,
        team_size: form.team_size || null,
        instagram: form.instagram || null,
        facebook: form.facebook || null,
        linkedin: form.linkedin || null,
        insurance_verified: form.insurance_verified,
        bonded: form.bonded,
        logo_url: form.logo_url || null,
        cover_url: form.cover_url || null,
      };

      // .select("id") only — phone/email/license_number/license_state aren't
      // SELECT-granted to `authenticated`, and RETURNING enforces the same
      // column privileges as SELECT, so returning "*" here would fail.
      //
      // `as any` on the client: generated types.ts is stale (pre-dates the
      // Task 2 migration that dropped `city` and added `city_id`), same as
      // the `cities` query above and the RPC call below — not a real `any`
      // type-safety hole, just an ungenerated schema.
      //
      // Explicit insert-or-update, not .upsert(): Postgres's `ON CONFLICT DO
      // UPDATE` (what upsert compiles to) needs SELECT privilege on every
      // column in the payload to detect the conflict — including
      // phone/email/license_number/license_state, which `authenticated`
      // correctly lost SELECT on in the PII security fix. A plain UPDATE
      // doesn't need that (no conflict to detect; we already know from
      // `profile` whether the row exists), so this avoids re-granting
      // SELECT on PII, which would reopen that hole.
      const { data: saved, error } = profile
        ? await (supabase as any)
            .from("contractor_profiles")
            .update(payload)
            .eq("user_id", user.id)
            .select("id")
            .single()
        : await (supabase as any)
            .from("contractor_profiles")
            .insert(payload)
            .select("id")
            .single();
      if (error) throw error;

      // sync trades
      await supabase.from("contractor_trades").delete().eq("contractor_id", saved.id);
      if (selectedTrades.length) {
        await supabase
          .from("contractor_trades")
          .insert(selectedTrades.map((t) => ({ contractor_id: saved.id, trade_id: t })));
      }

      toast.success("Profile saved");
      qc.invalidateQueries({ queryKey: ["contractor_profile", user.id] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function handleSignOut() {
    await supabase.auth.signOut();
    qc.clear();
    navigate({ to: "/" });
  }

  if (loadingProfile) {
    return (
      <div className="container-app flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="container-app py-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl font-bold uppercase">Pro Dashboard</h1>
          <p className="mt-1 text-muted-foreground">
            Signed in as <span className="font-medium text-foreground">{user.email}</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          {profile?.slug && (
            <Button asChild variant="outline">
              <Link to="/contractor/$slug" params={{ slug: profile.slug }}>
                View public profile <ExternalLink className="ml-2 h-4 w-4" />
              </Link>
            </Button>
          )}
          <Button variant="ghost" onClick={handleSignOut}>
            <LogOut className="mr-2 h-4 w-4" /> Sign out
          </Button>
        </div>
      </div>

      {profile && (
        <div className="mt-4 flex flex-wrap gap-2">
          <Badge variant="outline" className="uppercase">{profile.membership_tier}</Badge>
          <Badge variant={profile.verification_status === "verified" ? "default" : "outline"} className="uppercase">
            {profile.verification_status === "verified" && <BadgeCheck className="mr-1 h-3 w-3" />}
            {profile.verification_status}
          </Badge>
        </div>
      )}

      <form onSubmit={handleSave} className="mt-10 grid gap-8 lg:grid-cols-3">
        <section className="lg:col-span-2 space-y-6 border border-border bg-card p-6">
          <h2 className="font-display text-xl font-bold uppercase">Company</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Label htmlFor="company_name">Company name *</Label>
              <Input id="company_name" required value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="tagline">Tagline</Label>
              <Input id="tagline" placeholder="What you do, in one line" value={form.tagline} onChange={(e) => setForm({ ...form, tagline: e.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="about">About</Label>
              <Textarea id="about" rows={5} value={form.about} onChange={(e) => setForm({ ...form, about: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="website">Website</Label>
              <Input id="website" type="url" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="phone">Phone</Label>
              <Input id="phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="contact_email">Contact email</Label>
              <Input id="contact_email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="year_founded">Year founded</Label>
              <Input id="year_founded" type="number" value={form.year_founded} onChange={(e) => setForm({ ...form, year_founded: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="city_combobox_trigger">City</Label>
              <Popover open={cityOpen} onOpenChange={setCityOpen}>
                <PopoverTrigger asChild>
                  <Button
                    id="city_combobox_trigger"
                    type="button"
                    variant="outline"
                    role="combobox"
                    aria-expanded={cityOpen}
                    className="w-full justify-between font-normal"
                  >
                    {cities?.find((c) => c.id === form.city_id)?.name ?? "Select a city"}
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-64 p-0">
                  <Command>
                    <CommandInput placeholder="Search city…" />
                    <CommandList>
                      <CommandEmpty>No city found.</CommandEmpty>
                      <CommandGroup>
                        {(cities ?? []).map((c) => (
                          <CommandItem
                            key={c.id}
                            value={c.name}
                            onSelect={() => { setForm({ ...form, city_id: c.id }); setCityOpen(false); }}
                          >
                            <Check className={cn("mr-2 h-4 w-4", form.city_id === c.id ? "opacity-100" : "opacity-0")} />
                            {c.name}
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>
            <div>
              <Label htmlFor="state">State</Label>
              <Input id="state" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="team_size">Team size</Label>
              <Input id="team_size" placeholder="e.g. 5–10" value={form.team_size} onChange={(e) => setForm({ ...form, team_size: e.target.value })} />
            </div>
          </div>

          <h2 className="mt-8 font-display text-xl font-bold uppercase">License & Insurance</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="license_number">License number</Label>
              <Input id="license_number" value={form.license_number} onChange={(e) => setForm({ ...form, license_number: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="license_state">License state</Label>
              <Input id="license_state" value={form.license_state} onChange={(e) => setForm({ ...form, license_state: e.target.value })} />
            </div>
            <label className="flex items-center gap-2">
              <Checkbox id="insurance_verified" checked={form.insurance_verified} onCheckedChange={(v) => setForm({ ...form, insurance_verified: !!v })} />
              <span className="text-sm">Insured</span>
            </label>
            <label className="flex items-center gap-2">
              <Checkbox id="bonded" checked={form.bonded} onCheckedChange={(v) => setForm({ ...form, bonded: !!v })} />
              <span className="text-sm">Bonded</span>
            </label>
          </div>

          <h2 className="mt-8 font-display text-xl font-bold uppercase">Social</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <Label htmlFor="instagram">Instagram</Label>
              <Input id="instagram" placeholder="@handle" value={form.instagram} onChange={(e) => setForm({ ...form, instagram: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="facebook">Facebook</Label>
              <Input id="facebook" value={form.facebook} onChange={(e) => setForm({ ...form, facebook: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="linkedin">LinkedIn</Label>
              <Input id="linkedin" value={form.linkedin} onChange={(e) => setForm({ ...form, linkedin: e.target.value })} />
            </div>
          </div>
        </section>

        <aside className="space-y-6">
          <div className="border border-border bg-card p-6">
            <h2 className="font-display text-lg font-bold uppercase">Logo</h2>
            <div className="mt-4 flex items-center gap-4">
              <div className="flex h-20 w-20 items-center justify-center border border-border bg-muted">
                {form.logo_url ? (
                  <img src={form.logo_url} alt="Logo" className="h-full w-full object-cover" />
                ) : (
                  <span className="text-xs text-muted-foreground">No logo</span>
                )}
              </div>
              <label className="cursor-pointer">
                <input type="file" accept="image/*" className="hidden" onChange={handleLogoUpload} />
                <span className="inline-flex items-center border border-border bg-background px-3 py-2 text-sm font-medium hover:bg-accent">
                  {uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
                  Upload
                </span>
              </label>
            </div>
          </div>

          <div className="border border-border bg-card p-6">
            <h2 className="font-display text-lg font-bold uppercase">Cover photo</h2>
            <div className="mt-4 space-y-3">
              <div className="flex h-20 w-full items-center justify-center border border-border bg-muted">
                {form.cover_url ? (
                  <img src={form.cover_url} alt="Cover" className="h-full w-full object-cover" />
                ) : (
                  <span className="text-xs text-muted-foreground">No cover photo</span>
                )}
              </div>
              <label className="cursor-pointer">
                <input type="file" accept="image/*" className="hidden" onChange={handleCoverUpload} />
                <span className="inline-flex items-center border border-border bg-background px-3 py-2 text-sm font-medium hover:bg-accent">
                  {uploadingCover ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
                  Upload
                </span>
              </label>
            </div>
          </div>

          <div className="border border-border bg-card p-6">
            <h2 className="font-display text-lg font-bold uppercase">Verification</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {profile?.verification_status === "verified"
                ? "Your account is verified."
                : profile?.verification_status === "pending"
                  ? "Your documents are under review."
                  : profile?.verification_status === "rejected"
                    ? "Your last submission was rejected — resubmit with updated documents."
                    : "Upload your license and insurance documents to get verified."}
            </p>
            <Button asChild variant="outline" className="mt-4 w-full">
              <Link to="/dashboard/verification">
                Manage verification <ArrowRight className="ml-2 h-4 w-4" />
              </Link>
            </Button>
          </div>

          <div className="border border-border bg-card p-6">
            <h2 className="font-display text-lg font-bold uppercase">Membership</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Current plan: <span className="font-medium text-foreground uppercase">{profile?.membership_tier ?? "free"}</span>
            </p>
            {profile?.membership_tier && profile.membership_tier !== "free" ? (
              <Button
                variant="outline"
                className="mt-4 w-full"
                onClick={handleManageMembership}
                disabled={openingPortal}
              >
                {openingPortal && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Manage membership
              </Button>
            ) : (
              <Button asChild variant="outline" className="mt-4 w-full">
                <Link to="/pricing">
                  Upgrade <ArrowRight className="ml-2 h-4 w-4" />
                </Link>
              </Button>
            )}
          </div>

          <div className="border border-border bg-card p-6">
            <h2 className="font-display text-lg font-bold uppercase">Trades</h2>
            <p className="mt-1 text-xs text-muted-foreground">Pick all that apply.</p>
            <div className="mt-4 space-y-2 max-h-80 overflow-y-auto pr-2">
              {trades?.map((t) => {
                const checked = selectedTrades.includes(t.id);
                return (
                  <label key={t.id} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={checked}
                      onCheckedChange={(v) =>
                        setSelectedTrades((prev) =>
                          v ? [...prev, t.id] : prev.filter((x) => x !== t.id),
                        )
                      }
                    />
                    {t.name}
                  </label>
                );
              })}
            </div>
          </div>

          <Button type="submit" className="w-full bg-gold text-gold-foreground hover:bg-gold/90" disabled={saving}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save profile
          </Button>
        </aside>
      </form>
    </div>
  );
}
