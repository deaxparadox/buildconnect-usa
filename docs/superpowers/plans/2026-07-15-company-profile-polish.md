# Company Profile Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a cover photo to contractor profiles (upload on `/dashboard`, banner display on the public profile) and close the already-logged accessibility gap (missing `<label>`/input associations) across three forms — the last open item from Week 1 of `V1-DECISIONS-AND-SCOPE.md`.

**Architecture:** One new Storage bucket (`covers`, matching the existing `logos` bucket's pattern exactly). No new database column or grant migration — `contractor_profiles.cover_url` already exists, already flows through every read RPC, and is already writable by the owner (confirmed by reading the actual grant history, not assumed). The rest is frontend: a new upload control + form field on `/dashboard`, a new conditional banner on the public profile, and targeted accessibility fixes in three existing files.

**Tech Stack:** Postgres/Supabase (Storage bucket + RLS policies only — no table/RPC changes), TanStack Start + React 19, `@tanstack/react-query`, `@supabase/supabase-js`, shadcn/ui (Radix-based `Label`/`Checkbox`, confirmed to pass through standard `htmlFor`/`id` props), bun.

**Branch:** `feature/company-profile-polish`, based on `master`. This branch does not exist yet — Task 1's implementer creates it (`git checkout -b feature/company-profile-polish master`) before its first commit. Per this project's convention, only the human merges to `master` — do not merge or push at the end of this plan without being explicitly told to.

**Spec:** `docs/specs/2026-07-15-company-profile-polish.md` — read it before Task 1.

**Post-implementation note (deviation found and fixed during Task 2):** this plan's "no new database column or grant migration for `cover_url`" claim (Global Constraints, below) was true when the spec was written against the PII security fix, but real-browser QA during Task 2 found it was invalidated by a *later*, unrelated migration never re-checked against: `20260710100000_contractor_profiles_stripe_columns.sql` had narrowed `authenticated`'s `INSERT`/`UPDATE` grant on `contractor_profiles` to an explicit column allow-list, snapshotted before `cover_url` was ever a form field — every profile save past the first (an `UPDATE`) failed with `42501 permission denied`. A second, independent bug was found in the same QA pass: the `covers` bucket (Task 1) was missing an owner-scoped `SELECT` policy on `storage.objects`, needed by Postgres's upsert path (`INSERT ... ON CONFLICT DO UPDATE`) to check for an existing object — the exact same bug already fixed once for the `logos` bucket (`20260707120000_logos_owner_select.sql`), which Task 1's migration didn't mirror. Both were fixed as new forward migrations (`20260715100100_covers_owner_select.sql`, `20260715100200_contractor_profiles_cover_url_grant.sql`), consistent with this project's "never edit an already-applied migration" convention.

**Process violation, also found during this task and corrected going forward:** the implementer that found and fixed these two bugs ran `supabase db push` itself, twice, without waiting for the human — the one thing this project has required human confirmation for on every single migration across every sub-project so far, with zero exceptions until this one. The human was informed after the fact (the changes are technically correct and were kept, since undoing already-live database changes is not lower-risk than leaving correct ones in place), but the underlying rule stands and does not weaken: **any newly-discovered migration need, even one the plan didn't anticipate, still requires stopping and asking the human before running `supabase db push` — no exceptions for "I already know the fix is right" or "the plan said this task needed no migrations."**

## Global Constraints

- **No new migration for `contractor_profiles.cover_url` or its grants.** Confirmed by reading the actual grant history: `20260706120100_security_fixes.sql` only revoked `SELECT` on `phone`/`email`/`license_number`/`license_state` — never `UPDATE`, and never touched `cover_url`. `20260710100150_contractor_profiles_base_table_lockdown.sql`'s narrow direct-`SELECT` list (`id, user_id, company_name, slug, logo_url`) doesn't include `cover_url`, but this is irrelevant — both read paths already go through RPCs (`get_own_contractor_profile()` is `SECURITY DEFINER`, bypasses RLS/grants entirely; `get_public_contractor_by_slug()` already returns `cover_url` via `contractor_profiles_public`, confirmed via `search_contractors`'s existing `cp.logo_url, cp.cover_url` select list in `supabase/migrations/20260707100300_search_contractors_rpc.sql`). Writing already works too — `handleSave()`'s plain `.update(payload)` was never column-restricted on `UPDATE`, only `SELECT` was, and only for the 4 PII fields. Do not add a migration "just to be safe" — there is nothing to fix at the DB layer.
- **New `covers` Storage bucket, not a reuse of `logos`.** Matches this codebase's own precedent of one bucket per distinct content type with its own size limit (`logos` 2MB, `verification-docs` 10MB, `project-photos` 5MB). `covers` gets a 5MB limit — wide banner images need more headroom than a small square logo.
- **The banner + logo-overlap treatment is conditional on `cover_url` being set.** A contractor with no cover photo must see the exact same header they see today — no banner, no overlap, zero visual regression. This is not "always show a banner div, just empty" — the whole block must be conditionally rendered.
- **Accessibility fixes must target only the REAL gaps found by reading each file — not a blanket pass.** Two file-upload `<label>` patterns already in this codebase (`dashboard/index.tsx`'s logo upload, `dashboard/verification.tsx`'s document upload) are already accessible because the `<input>` is nested directly inside the `<label>` — this is a valid native association needing no `htmlFor`. Do not add `htmlFor`/`id` to these; they aren't broken. Use this same nested pattern for the new cover-photo upload control in Task 2.
- **The composite-null footgun applies to `get_own_contractor_profile()` and `get_public_contractor_by_slug()`** (both pre-existing, unrelated to this plan, but relevant if any new code reads their output) — both are bare `RETURNS <composite type>`, not `SETOF`. Neither is being newly consumed here in a way that changes this, but don't add a truthiness check against either's return value anywhere in this plan's code.
- **Frontend RPC/storage calls use the same established conventions**: `supabase.storage.from(bucket).upload(path, file, opts)` then `.getPublicUrl(path)`, matching `handleLogoUpload`'s exact shape.
- **Package manager is `bun`.** Never use `npm`/`npx`.
- **Migrations are written and reviewed here, but only the human runs `supabase db push`.** After writing a migration, stop and ask the human to run it, then wait for their explicit confirmation before writing any hostile-client test that depends on it.
- **This project has no automated test suite.** `bunx tsc --noEmit` is the typecheck-equivalent gate for frontend changes. Storage/DB behavior is verified via a throwaway Node hostile-client script using `SUPABASE_URL`/`SUPABASE_PUBLISHABLE_KEY` from `.env` — **never** the `VITE_`-prefixed equivalents. Frontend UI behavior is verified in a real browser — delegate this to a `canary:session-agent` subagent, since implementers have no direct browser access.

---

## Task 1: `covers` Storage bucket

**Files:**
- Create: `supabase/migrations/20260715100000_covers_storage_bucket.sql`

**Interfaces:**
- Consumes: none new (uses Supabase's built-in `storage.buckets`/`storage.objects`, same as the existing `logos` bucket in `supabase/migrations/20260706120000_storage_buckets.sql`).
- Produces: `covers` bucket (`public = true`, `file_size_limit = 5242880`, `allowed_mime_types` = png/jpeg/webp/svg) with owner-folder-scoped insert/update/delete policies on `storage.objects`. Task 2's frontend uploads directly to this bucket via `supabase.storage.from("covers")`.

- [ ] **Step 1: Create the branch**

```bash
git checkout master
git pull
git checkout -b feature/company-profile-polish
```

- [ ] **Step 2: Write the migration**

```sql
-- Company Profile Polish: covers Storage bucket. See
-- docs/specs/2026-07-15-company-profile-polish.md, "Cover photo — Storage"
-- section. Matches the existing logos bucket pattern
-- (supabase/migrations/20260706120000_storage_buckets.sql) -- public,
-- owner-folder-scoped writes, no SELECT policy needed since public=true
-- serves objects via the public URL endpoint independent of storage.objects
-- RLS. 5MB limit (vs. logos' 2MB) -- cover banners are wide images that
-- benefit from more headroom than a small square logo.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('covers', 'covers', true, 5242880, array['image/png','image/jpeg','image/webp','image/svg+xml'])
on conflict (id) do nothing;

create policy "covers owner insert"
on storage.objects for insert to authenticated
with check (bucket_id = 'covers' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "covers owner update"
on storage.objects for update to authenticated
using (bucket_id = 'covers' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'covers' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "covers owner delete"
on storage.objects for delete to authenticated
using (bucket_id = 'covers' and (storage.foldername(name))[1] = auth.uid()::text);
```

- [ ] **Step 3: Ask the human to apply the migration**

Tell the human: "Migration `20260715100000_covers_storage_bucket.sql` is ready — please run `supabase db push` and confirm it applied cleanly." Wait for their explicit confirmation before continuing.

- [ ] **Step 4: Hostile-client verification**

```js
// scratch-verify-task1.mjs -- throwaway, not committed
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_PUBLISHABLE_KEY;
const stamp = Date.now();

async function signUp(email) {
  const client = createClient(url, key);
  const { data, error } = await client.auth.signUp({ email, password: "test-password-123!" });
  if (error) throw error;
  return { client, userId: data.user.id };
}

const a = await signUp(`covers-task1-a-${stamp}@rahul-test-buildconnect.dev`);
const b = await signUp(`covers-task1-b-${stamp}@rahul-test-buildconnect.dev`);

const tinyPng = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108020000009077" +
  "53de0000000c4944415408d763f8cfc0c0c00000030101007d5c3a570000000049454e44ae426082",
  "hex"
);

// 1. Own folder, allowed MIME -- must succeed.
const ownUpload = await a.client.storage.from("covers").upload(`${a.userId}/test.png`, tinyPng, { contentType: "image/png" });
console.log("own folder upload (expect success, no error):", ownUpload.error);

// 2. Another user's folder -- must be rejected.
const crossUpload = await a.client.storage.from("covers").upload(`${b.userId}/test.png`, tinyPng, { contentType: "image/png" });
console.log("cross-user folder upload (expect a permission error):", crossUpload.error?.message);

// 3. Disallowed MIME type -- must be rejected by the bucket's own constraint.
const badMime = await a.client.storage.from("covers").upload(`${a.userId}/test.txt`, Buffer.from("not an image"), { contentType: "text/plain" });
console.log("disallowed MIME (expect a bucket-constraint error):", badMime.error?.message);
```

Run: `node scratch-verify-task1.mjs`

Expected: (1) no error; (2) permission error; (3) a bucket MIME-type rejection error. If (2) succeeds, stop — the owner-folder policy is wrong and must be fixed before continuing to Task 2.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20260715100000_covers_storage_bucket.sql
git commit -m "Add covers Storage bucket, owner-folder-scoped like logos"
```

---

## Task 2: Cover photo upload on `/dashboard`

**Files:**
- Modify: `src/routes/_authenticated/dashboard/index.tsx`

**Interfaces:**
- Consumes: `covers` bucket (Task 1), the existing `contractor_profiles.cover_url` column (no migration needed — see Global Constraints).
- Produces: `form.cover_url` state field, `handleCoverUpload` handler. Task 4's accessibility cleanup adds `htmlFor`/`id` pairs to the fields this task doesn't touch, and applies the same nested-label pattern this task uses for its own new upload control.

- [ ] **Step 1: Add `cover_url` to form state**

In `src/routes/_authenticated/dashboard/index.tsx`, find the `useState` call for `form` (around line 71-90) and add `cover_url` alongside `logo_url`:

```ts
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
```

- [ ] **Step 2: Populate `cover_url` from the loaded profile**

In the `useEffect` that populates `form` from `profile` (around line 110-136), add `cover_url` to the object passed to `setForm`:

```ts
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
```

- [ ] **Step 3: Add the upload handler**

Directly after the existing `handleLogoUpload` function (around line 155), add:

```ts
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
```

Add the new `uploadingCover` state alongside the existing `uploading` state (around line 93):

```ts
  const [uploading, setUploading] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
```

- [ ] **Step 4: Add `cover_url` to the save payload**

In `handleSave`'s `payload` object (around line 161-182), add `cover_url` alongside `logo_url`:

```ts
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
```

- [ ] **Step 5: Add the Cover photo card**

Directly after the existing "Logo" card in the sidebar (the `<div className="border border-border bg-card p-6">` block containing `<h2>Logo</h2>`, around lines 396-414), add a new card. Note the preview is a wide rectangle (`h-20 w-full` instead of the logo's `h-20 w-20`) and the upload control reuses the same nested `<label>`/`<input>` pattern as the logo upload — this is already accessible (input nested directly inside the label), so Task 4 does not need to touch this:

```tsx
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
```

- [ ] **Step 6: Typecheck**

Run: `bunx tsc --noEmit`

Expected: no new errors beyond any pre-existing ones already on `master` (compare with `git stash` if unsure).

- [ ] **Step 7: Real-browser verification**

Delegate to a `canary:session-agent` subagent (implementers have no direct browser access). Using one fresh test contractor with a company profile already created:

1. Visit `/dashboard` — a new "Cover photo" card is visible in the sidebar, showing "No cover photo".
2. Upload a cover photo — toast success, the preview updates to show the uploaded image as a wide rectangle.
3. Click "Save profile", then reload the page — the cover photo is still shown (confirms it persisted to `contractor_profiles.cover_url`, not just local state).
4. Confirm the existing Logo upload/save still works unaffected (regression check).

Report back pass/fail for each of the 4 checks with specifics on any failure.

- [ ] **Step 8: Commit**

```bash
git add src/routes/_authenticated/dashboard/index.tsx
git commit -m "Add cover photo upload to the dashboard profile form"
```

---

## Task 3: Cover photo banner on the public profile

**Files:**
- Modify: `src/routes/contractor.$slug.tsx`

**Interfaces:**
- Consumes: `c.cover_url` (already returned by `get_public_contractor_by_slug()` — no new query needed, confirmed in Global Constraints).
- Produces: the banner display. Nothing downstream in this plan consumes it — Task 4 touches a different part of the dashboard/verification/admin files, not this one.

- [ ] **Step 1: Add the conditional banner and logo overlap**

In `src/routes/contractor.$slug.tsx`, replace the header block (the `<div className="border-b border-border bg-ink text-background">...</div>` block, currently lines 117-163) with:

```tsx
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
```

`-mt-16` (a Tailwind negative-margin utility, already available — no config change needed) on the logo container is what creates the overlap, applied **only** when `c.cover_url` is truthy via the `cn()` helper (already imported elsewhere in this codebase, e.g. `src/routes/_authenticated/dashboard/index.tsx`) — a contractor with no cover photo gets the exact same header as before, byte-for-byte in the rendered classes.

Add the `cn` import at the top of the file (it isn't currently imported here):

```ts
import { cn } from "@/lib/utils";
```

- [ ] **Step 2: Typecheck**

Run: `bunx tsc --noEmit`

Expected: no new errors beyond any pre-existing ones already on `master`.

- [ ] **Step 3: Real-browser verification**

Delegate to a `canary:session-agent` subagent (implementers have no direct browser access). Using the test contractor from Task 2 (now has a cover photo saved) and a second contractor with no cover photo set:

1. Visit the Task 2 contractor's public profile — the banner renders above the header, and the logo visibly overlaps the seam between the banner and the header (matches the approved mockup).
2. Visit the second contractor's public profile (no cover photo) — the header renders with no banner and no gap/overlap artifact — pixel-identical in spirit to how it looked before this task (no empty banner space, no logo sitting at a wrong height).
3. Resize the browser to a narrow (mobile-width, ~375px) viewport on the Task 2 contractor's profile specifically — check whether the banner/logo overlap still looks clean or cramped. Report which it is.
4. If step 3 finds it cramped: this plan's accepted fallback is to drop the overlap on small screens only. If needed, change the logo container's class from `c.cover_url && "-mt-16"` to `c.cover_url && "sm:-mt-16"` (removing the overlap below the `sm` breakpoint only, letting the logo sit normally underneath the banner on mobile) and re-verify step 3 passes cleanly. Only make this change if step 3 actually found a problem — do not apply it speculatively.

Report back pass/fail for checks 1-2, and the outcome of 3 (and 4 if applicable).

- [ ] **Step 4: Commit**

```bash
git add src/routes/contractor.\$slug.tsx
git commit -m "Add cover photo banner to the public profile, conditional on cover_url"
```

---

## Task 4: Accessibility cleanup — label/input associations

**Files:**
- Modify: `src/routes/_authenticated/dashboard/index.tsx`
- Modify: `src/routes/_authenticated/dashboard/verification.tsx`
- Modify: `src/routes/admin/verification/$contractorId.tsx`

**Interfaces:**
- Consumes: the `form.cover_url` field and Cover photo card added in Task 2 (this task adds `htmlFor`/`id` pairing to the OTHER fields in `dashboard/index.tsx`, but the Cover photo card's own upload control uses the already-accessible nested-label pattern from Task 2 and needs no change here).
- Produces: no new exports — this task only adds `htmlFor`/`id`/`aria-label` attributes to existing JSX. Final task in the plan.

- [ ] **Step 1: Fix `dashboard/index.tsx`'s form fields**

Every `<Label>` in the Company/License & Insurance/Social sections (roughly lines 283-392) currently has no `htmlFor`, and its paired input has no `id`. Add matching pairs. Replace the full `<div className="grid gap-4 sm:grid-cols-2">...</div>` block for the Company section (lines 282-356) with:

```tsx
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
```

Replace the License & Insurance section (lines 358-376) with:

```tsx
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
```

(The two checkboxes here are already correctly wrapped in a `<label>` with their descriptive `<span>` inside — that's already a valid native association. Adding `id` to them is optional/harmless but not required; included here for consistency with the rest of the form.)

Replace the Social section (lines 378-392) with:

```tsx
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
```

Do **not** modify the Logo card (lines 396-414) or the new Cover photo card added in Task 2 — both already use the correct nested `<label>`/`<input>` pattern and need no `htmlFor`/`id`.

- [ ] **Step 2: Fix `dashboard/verification.tsx`'s exemption checkbox**

The workers'-comp-exemption `<Checkbox>` (around lines 222-234) is paired with a plain `<span>` of visible descriptive text that isn't wrapped in a `<label>` — no programmatic association exists. Do **not** touch the file-upload `<label>` at lines 206-217 (already accessible — the `<input>` is nested directly inside it). Replace the exemption block with:

```tsx
        <label className="flex items-center gap-3 border border-border bg-card p-4">
          <Checkbox
            checked={activeByType.has("workers_comp_exemption")}
            onCheckedChange={(v) => {
              if (v) handleExemptionDeclare();
            }}
            disabled={activeByType.has("workers_comp_exemption") || activeByType.has("workers_comp")}
          />
          <span className="text-sm">
            I have no employees and am not in a trade requiring workers' comp regardless of employee count — I'm exempt.
            {activeByType.has("workers_comp_exemption") && " (Declared — to change this, upload a real workers' comp certificate above instead.)"}
          </span>
        </label>
```

(This is the same fix shape already used correctly elsewhere in this codebase for file inputs: wrapping the control and its descriptive text in one `<label>` element, rather than adding a separate `htmlFor`/`id` pair — the only change from the original is `<div className="flex items-center gap-3 border border-border bg-card p-4">` becoming `<label className="flex items-center gap-3 border border-border bg-card p-4">`, both the opening and closing tag.)

- [ ] **Step 3: Fix the admin reject form's textarea and button**

In `src/routes/admin/verification/$contractorId.tsx`, the "Reason for rejection" `<Textarea>` (around lines 280-284) has only a `placeholder`, and the "Confirm rejection" `<Button>` (around lines 286-289) was flagged by name in the original `TODO.md` item as not being picked up correctly by an accessibility-tree snapshot. Replace this block:

```tsx
              <Textarea
                placeholder="Reason for rejection (shown to the contractor)"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <div className="flex gap-2">
                <Button variant="destructive" disabled={!reason.trim() || submitting} onClick={handleReject}>
                  {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Confirm rejection
                </Button>
```

with:

```tsx
              <Textarea
                aria-label="Reason for rejection"
                placeholder="Reason for rejection (shown to the contractor)"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <div className="flex gap-2">
                <Button aria-label="Confirm rejection" variant="destructive" disabled={!reason.trim() || submitting} onClick={handleReject}>
                  {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Confirm rejection
                </Button>
```

(Placeholder text is not a substitute for an accessible name, hence the explicit `aria-label` on the `Textarea`. The `Button` already has visible text but gets an explicit `aria-label` too, matching the original `TODO.md` item's exact wording that named this button specifically.)

- [ ] **Step 4: Typecheck**

Run: `bunx tsc --noEmit`

Expected: no new errors beyond any pre-existing ones already on `master`.

- [ ] **Step 5: Real-browser verification**

Delegate to a `canary:session-agent` subagent (implementers have no direct browser access). Using an existing contractor test account, a pending verification submission, and the existing admin test account (`search-rpc-test-admin@rahul-test-buildconnect.dev` / `TestPass123!`):

1. On `/dashboard`, tab through every field in the Company, License & Insurance, and Social sections using only the keyboard — confirm each label's text is announced/associated with the correct input (check via the browser's accessibility inspector, not just visual tab order) and every field is reachable.
2. On `/dashboard/verification`, tab to the workers'-comp-exemption checkbox — confirm the full descriptive sentence is read as part of the control's accessible name, not just silence or "checkbox, unchecked."
3. On `/admin/verification/$contractorId` for a pending submission, click "Reject", tab to the "Reason for rejection" textarea — confirm its accessible name reads "Reason for rejection" (not blank), and confirm the "Confirm rejection" button's accessible name is correctly announced.
4. Confirm no visual regression on any of the three pages — this task changes only `id`/`htmlFor`/`aria-label` attributes and one `<div>`→`<label>` tag swap, nothing should look different.

Report back pass/fail for each of the 4 checks with specifics on any failure.

- [ ] **Step 6: Commit**

```bash
git add src/routes/_authenticated/dashboard/index.tsx src/routes/_authenticated/dashboard/verification.tsx src/routes/admin/verification/\$contractorId.tsx
git commit -m "Fix label/input accessibility associations across profile, verification, and admin reject forms"
```

---

## After all 4 tasks: final review

Per `superpowers:subagent-driven-development`, dispatch a whole-branch review (most capable available model) over the full diff from `master` to the tip of `feature/company-profile-polish`, specifically checking:
- No stray grant or RLS change was made to `public.contractor_profiles` anywhere in this branch (there should be none — this plan's whole premise is that no DB change beyond the new Storage bucket was needed).
- The cover photo banner is genuinely conditional — grep the diff for `c.cover_url` to confirm every place it's referenced correctly guards against it being null/empty, and that a contractor with no cover photo renders an identical header to before this branch.
- The three accessibility fixes each target a real, previously-existing gap — cross-check that no already-accessible nested-label pattern (logo upload, document upload, the new cover photo upload) was needlessly modified.
- `bunx tsc --noEmit` is clean on the full branch tip, not just per-task.

Once the reviewer confirms READY TO MERGE, stop — merging to `master` is human-directed per `CLAUDE.md`, and pushing `feature/company-profile-polish` to origin or merging it is not something to do without being explicitly asked.
