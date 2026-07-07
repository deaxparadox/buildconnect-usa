# Verification Document Upload Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a contractor upload their state-required verification documents (CSLB license, responsible-person ID, bond, workers' comp or exemption, plus 2 optional trust signals) and submit for admin review. This is sub-project 1 of 3 (upload → AI check → admin panel) — it does NOT grant the Verified badge itself; that's sub-project 3's admin panel.

**Architecture:** A new `verification_documents` table holds one row per uploaded document (many rows per contractor, superseded-not-deleted on replace), files land in the existing `verification-docs` private storage bucket. A `submit_for_verification()` `SECURITY DEFINER` RPC validates all required doc types are present (or the workers'-comp exemption path applies) before flipping `contractor_profiles.verification_status` to `pending` — the one narrow, sanctioned exception carved into the existing `protect_contractor_status_columns` trigger via a transaction-local session marker. `dashboard.tsx` moves to `dashboard/index.tsx` (pure file move) to make room for a sibling `dashboard/verification.tsx` page, per the decision that verification deserves its own destination rather than living inside the profile-editing form.

**Tech Stack:** TanStack Start/Router (file-based routes), TanStack Query, Supabase (Postgres + PostgREST + Storage + RPC), shadcn/ui (`card`, `badge`, `button`), Tailwind v4.

## Global Constraints

- RLS reasoned adversarially on `verification_documents` — owner can only touch their own rows, admin can read all, per `CLAUDE.md`.
- Never trust client input for `verification_status` — the only path from `unverified`/`rejected` to `pending` is the `submit_for_verification()` RPC; a raw client `UPDATE` must remain blocked for non-admins, exactly as it is today for every other transition.
- Root-cause fix, not a patch: `doc_type` is a tunable app-level constant list against a generic multi-row table, not fixed columns bolted onto `contractor_profiles` (explicit user direction during brainstorming — see `docs/specs/2026-07-07-verification-documents.md` decision 1).
- **This codebase has no automated test runner** (`package.json` has only `dev`/`build`/`lint`/`format`). Per `CLAUDE.md`'s testing convention, DB/RPC correctness is verified with direct script-based calls against the live Supabase project using the anon/publishable key (same pattern used for the original security fixes and the directory-search plan) — never a service-role key. Frontend correctness is verified by running `bun run dev` and checking the real browser. Every task's verification step says exactly which of these two applies.
- Package manager is bun (`bun install` / `bun run dev` / `bunx tsc --noEmit`) — no `npm`/`package-lock.json`.
- Supabase migrations go in `supabase/migrations/` with a `YYYYMMDDHHMMSS_description.sql` filename; once applied via `supabase db push` a migration must never be edited — a mistake gets fixed with a new migration.
- `supabase db push` needs the project's DB password, which must never be typed into the agent session — every migration task ends with "ask the user to run `supabase db push`," not running it directly.
- New/changed Supabase schema won't be in `src/integrations/supabase/types.ts` until it's regenerated — follow the existing `(supabase as any)` cast pattern already used in `dashboard.tsx` and `contractor.$slug.tsx` for calls touching new schema.
- Follow `src/routes/README.md`'s file-based routing conventions exactly (bare `$param`, folder-based nesting) — `dashboard.tsx` → `dashboard/index.tsx` is a plain file move/rename, same component, same route path (`/dashboard`), no behavior change.
- The 6 doc-type slots and their required/optional split, exactly as named in the spec: `cslb_license` (required), `qualifying_person_id` (required), `contractor_bond` (required), `workers_comp` **or** `workers_comp_exemption` (exactly one of these two satisfies the requirement), `general_liability` (optional), `business_license` (optional).

---

### Task 1: `verification_documents` table + widen `verification-docs` bucket MIME types

**Files:**
- Create: `supabase/migrations/20260707130000_verification_documents.sql`

**Interfaces:**
- Produces: table `public.verification_documents(id uuid, contractor_id uuid FK→contractor_profiles.id, doc_type text, file_path text, uploaded_at timestamptz, superseded_at timestamptz nullable)`, RLS: owner full CRUD on own rows (via `contractor_profiles.user_id = auth.uid()`), admin SELECT-only on all rows. `storage.buckets.verification-docs.allowed_mime_types` widened to include `text/plain` (needed by Task 5's workers'-comp exemption declaration upload).

- [ ] **Step 1: Write the migration**

```sql
-- Sub-project 1 of verification (upload → AI check → admin panel).
-- See docs/specs/2026-07-07-verification-documents.md.

-- The workers'-comp exemption declaration (Task 5) is a generated .txt file
-- uploaded through this same bucket/path — widen MIME types to allow it.
update storage.buckets
set allowed_mime_types = array['application/pdf','image/png','image/jpeg','text/plain']
where id = 'verification-docs';

create table public.verification_documents (
  id uuid primary key default gen_random_uuid(),
  contractor_id uuid not null references public.contractor_profiles(id) on delete cascade,
  doc_type text not null,
  file_path text not null,
  uploaded_at timestamptz not null default now(),
  superseded_at timestamptz
);
create index idx_verification_documents_contractor on public.verification_documents(contractor_id);

grant select, insert, update, delete on public.verification_documents to authenticated;
grant all on public.verification_documents to service_role;
alter table public.verification_documents enable row level security;

create policy "Owner manages own verification documents"
on public.verification_documents for all
using (exists (select 1 from public.contractor_profiles cp where cp.id = contractor_id and cp.user_id = auth.uid()))
with check (exists (select 1 from public.contractor_profiles cp where cp.id = contractor_id and cp.user_id = auth.uid()));

create policy "Admin reads all verification documents"
on public.verification_documents for select
using (public.has_role(auth.uid(), 'admin'));
```

- [ ] **Step 2: Ask the user to run `supabase db push`**

Tell the user: "New migration ready at `supabase/migrations/20260707130000_verification_documents.sql`. Can you run `supabase db push`?" Wait for confirmation before continuing.

- [ ] **Step 3: Script-verify RLS as a hostile client**

Write and run a throwaway Node script (using `@supabase/supabase-js` with the anon/publishable key from `.env`, never a service-role key) that:
1. Signs up/in as test user A, creates a minimal `contractor_profiles` row for them if one doesn't exist, inserts a `verification_documents` row for their own `contractor_id` — expect success.
2. As user A, attempts to insert a `verification_documents` row using test user B's `contractor_id` (a different, pre-existing contractor) — expect an RLS failure (no rows affected / policy violation), not a silent success.
3. Signs in as user B (non-admin), attempts to `select` user A's `verification_documents` rows directly — expect zero rows back (RLS filters them out), not an error and not real data.
4. Confirms the `admin` role (test admin account already exists from earlier sessions — see `docs/HANDOFF.md`) can `select` across both users' rows.

Expected: all four checks pass as described above. Do not commit the throwaway script — delete it after the check passes (or leave it untracked in the scratchpad dir).

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260707130000_verification_documents.sql
git commit -m "Add verification_documents table and widen verification-docs bucket MIME types"
```

---

### Task 2: Status-protection trigger refinement + `submit_for_verification()` RPC

**Files:**
- Create: `supabase/migrations/20260707130100_submit_for_verification.sql`

**Interfaces:**
- Consumes: `public.verification_documents` (Task 1), `public.contractor_profiles.verification_status` (existing enum `unverified|pending|verified|rejected`), `public.protect_contractor_status_columns()` (existing trigger function, being replaced in place by `create or replace`).
- Produces: RPC `public.submit_for_verification() returns void`, callable by `authenticated` only. Raises a Postgres exception with a human-readable message naming every missing doc type if requirements aren't met; on success, transitions the caller's own `contractor_profiles.verification_status` from `unverified`/`rejected` to `pending`.

- [ ] **Step 1: Write the migration**

```sql
-- Refines the existing status-protection trigger (from
-- 20260706120100_security_fixes.sql) to allow exactly one new owner-initiated
-- transition — unverified/rejected -> pending, via this RPC only — while
-- continuing to block verified/rejected/featured/membership_tier from the
-- owner entirely, in both directions. A raw client UPDATE to
-- verification_status remains fully blocked for non-admins; only this RPC's
-- own internal UPDATE is exempted, via a transaction-local session marker.

create or replace function public.protect_contractor_status_columns()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  via_submit_rpc boolean := coalesce(current_setting('app.via_submit_for_verification', true), 'false')::boolean;
begin
  if auth.uid() is not null and not public.has_role(auth.uid(), 'admin') then
    if via_submit_rpc and tg_op = 'UPDATE'
       and old.verification_status in ('unverified', 'rejected')
       and new.verification_status = 'pending'
       and new.featured is not distinct from old.featured
       and new.membership_tier is not distinct from old.membership_tier
    then
      return new; -- the one sanctioned owner-initiated transition
    end if;
    if tg_op = 'INSERT' then
      if new.verification_status is distinct from 'unverified'::public.verification_status
         or new.membership_tier is distinct from 'free'::public.membership_tier
         or new.featured is distinct from false then
        raise exception 'verification_status, membership_tier, and featured can only be set by an admin or service role';
      end if;
    elsif tg_op = 'UPDATE' then
      if new.verification_status is distinct from old.verification_status
         or new.membership_tier is distinct from old.membership_tier
         or new.featured is distinct from old.featured then
        raise exception 'verification_status, membership_tier, and featured can only be changed by an admin or service role';
      end if;
    end if;
  end if;
  return new;
end; $$;

create or replace function public.submit_for_verification()
returns void language plpgsql security definer set search_path=public as $$
declare
  cid uuid;
  current_status public.verification_status;
  missing text[];
  required text[] := array['cslb_license','qualifying_person_id','contractor_bond'];
  has_workers_comp boolean;
begin
  select id, verification_status into cid, current_status
  from public.contractor_profiles where user_id = auth.uid();
  if cid is null then
    raise exception 'no contractor profile exists yet';
  end if;
  if current_status not in ('unverified', 'rejected') then
    raise exception 'verification is already % — cannot resubmit', current_status;
  end if;

  select array_agg(rt) into missing
  from unnest(required) rt
  where not exists (
    select 1 from public.verification_documents vd
    where vd.contractor_id = cid and vd.doc_type = rt and vd.superseded_at is null
  );

  select exists (
    select 1 from public.verification_documents vd
    where vd.contractor_id = cid
      and vd.doc_type in ('workers_comp', 'workers_comp_exemption')
      and vd.superseded_at is null
  ) into has_workers_comp;
  if not has_workers_comp then
    missing := array_append(coalesce(missing, array[]::text[]), 'workers_comp (or exemption)');
  end if;

  if missing is not null and array_length(missing, 1) > 0 then
    raise exception 'missing required documents: %', array_to_string(missing, ', ');
  end if;

  perform set_config('app.via_submit_for_verification', 'true', true);
  update public.contractor_profiles set verification_status = 'pending' where id = cid;
  perform set_config('app.via_submit_for_verification', 'false', true);
end; $$;

revoke execute on function public.submit_for_verification() from public, anon;
grant execute on function public.submit_for_verification() to authenticated;
```

- [ ] **Step 2: Ask the user to run `supabase db push`**

Tell the user: "Next migration ready: `20260707130100_submit_for_verification.sql`. Run `supabase db push` again?"

- [ ] **Step 3: Script-verify the RPC and the trigger boundary as a hostile client**

Write and run a throwaway Node script (anon/publishable key) covering:
1. As a fresh test contractor with zero `verification_documents` rows, call `submit_for_verification()` — expect an exception naming all of `cslb_license`, `qualifying_person_id`, `contractor_bond`, and `workers_comp (or exemption)` as missing.
2. Insert rows for `cslb_license`, `qualifying_person_id`, `contractor_bond`, and `workers_comp_exemption` (the exemption path, not `workers_comp`) for that contractor, then call `submit_for_verification()` again — expect success, and confirm via `get_own_contractor_profile()` (existing RPC) that `verification_status` is now `pending`.
3. Call `submit_for_verification()` a second time immediately after — expect an exception ("verification is already pending — cannot resubmit"), confirming it isn't silently re-runnable.
4. As that same non-admin owner, attempt a **direct** `update contractor_profiles set verification_status = 'pending' where user_id = auth.uid()`** bypassing the RPC entirely (reset `verification_status` back to `unverified` via the admin test account first, then attempt the raw client update as the owner) — expect this to still fail with the trigger's exception. This is the critical regression check: the trigger refinement must not have reopened the hole the original security fix closed.
5. Confirm the admin test account can still set `verification_status` directly to `verified`/`rejected` (unaffected by this change).

Expected: all five checks pass exactly as described. Delete the throwaway script after (or leave untracked in scratchpad).

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260707130100_submit_for_verification.sql
git commit -m "Add submit_for_verification RPC with narrow trigger exception for owner self-submission"
```

---

### Task 3: Move `dashboard.tsx` → `dashboard/index.tsx`

**Files:**
- Create: `src/routes/_authenticated/dashboard/index.tsx` (identical content to the file being removed)
- Delete: `src/routes/_authenticated/dashboard.tsx`

**Interfaces:**
- Produces: same route (`/dashboard`), same component (`DashboardPage`), same route id (`Route` export) — pure relocation, zero behavior change. Frees up `src/routes/_authenticated/dashboard/` as a folder for Task 5's sibling route.

- [ ] **Step 1: Move the file**

```bash
mkdir -p src/routes/_authenticated/dashboard
git mv src/routes/_authenticated/dashboard.tsx src/routes/_authenticated/dashboard/index.tsx
```

- [ ] **Step 2: Regenerate the route tree and typecheck**

Run: `bunx tsc --noEmit`
Expected: no new errors. (`routeTree.gen.ts` regenerates automatically on next `bun run dev` / `vite build` — don't hand-edit it.)

- [ ] **Step 3: Browser-verify the route still works**

Run `bun run dev`, sign in as an existing test contractor, navigate to `/dashboard` directly. Confirm the page renders identically to before the move (profile form, logo upload, save button all present and functional) and the URL is still `/dashboard` (not `/dashboard/index` or similar).

- [ ] **Step 4: Commit**

```bash
git add -A -- src/routes/_authenticated/dashboard.tsx src/routes/_authenticated/dashboard/index.tsx
git commit -m "Move dashboard.tsx to dashboard/index.tsx to make room for the verification sub-route"
```

---

### Task 4: Verification status card on the dashboard

**Files:**
- Modify: `src/routes/_authenticated/dashboard/index.tsx`

**Interfaces:**
- Consumes: `profile.verification_status` (already fetched by the existing `get_own_contractor_profile()` query at the top of `DashboardPage` — no new query needed).
- Produces: a new card in the dashboard's `<aside>` linking to `/dashboard/verification` (the route Task 5 creates).

- [ ] **Step 1: Add the card**

In `src/routes/_authenticated/dashboard/index.tsx`, add `ArrowRight` to the existing `lucide-react` import (alongside `Loader2, LogOut, ExternalLink, Upload, BadgeCheck, Check, ChevronsUpDown`), then add this card to the `<aside>` block, immediately after the closing `</div>` of the "Logo" card and before the "Trades" card:

```tsx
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
```

(`Link` is already imported from `@tanstack/react-router` at the top of this file.)

- [ ] **Step 2: Typecheck**

Run: `bunx tsc --noEmit`
Expected: no errors.

- [ ] **Step 3: Browser-verify**

With `bun run dev` running, reload `/dashboard` as a signed-in test contractor. Confirm the new "Verification" card renders with the correct status message for that contractor's current `verification_status`, and that clicking "Manage verification" navigates to `/dashboard/verification` (a 404/blank page is expected until Task 5 lands — just confirm the link and route target are correct).

- [ ] **Step 4: Commit**

```bash
git add src/routes/_authenticated/dashboard/index.tsx
git commit -m "Add verification status card to dashboard"
```

---

### Task 5: `dashboard/verification.tsx` — upload page

**Files:**
- Create: `src/routes/_authenticated/dashboard/verification.tsx`

**Interfaces:**
- Consumes: `public.verification_documents` (Task 1), `public.submit_for_verification()` RPC (Task 2), `get_own_contractor_profile()` (existing RPC, for `contractor_id` + current `verification_status`), storage bucket `verification-docs` (existing, path pattern `${user_id}/${doc_type}/${timestamp}-${filename}`).
- Produces: route `/dashboard/verification`, no exports consumed by later tasks.

- [ ] **Step 1: Write the route**

```tsx
import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Loader2, Upload, CheckCircle2, Circle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/_authenticated/dashboard/verification")({
  head: () => ({ meta: [{ title: "Verification — BuildConnect USA" }] }),
  component: VerificationPage,
});

type DocType =
  | "cslb_license"
  | "qualifying_person_id"
  | "contractor_bond"
  | "workers_comp"
  | "workers_comp_exemption"
  | "general_liability"
  | "business_license";

const SLOTS: { docType: DocType; label: string; required: boolean; hint?: string }[] = [
  { docType: "cslb_license", label: "CSLB contractor's license", required: true },
  { docType: "qualifying_person_id", label: "Qualifying person's government ID", required: true },
  { docType: "contractor_bond", label: "Contractor's bond certificate ($25,000)", required: true },
  { docType: "workers_comp", label: "Workers' compensation certificate", required: true,
    hint: "Required if you have employees, or work in Concrete, HVAC, Asbestos, Roofing, or Tree Service. If not, check the exemption box below instead." },
  { docType: "general_liability", label: "General liability certificate", required: false },
  { docType: "business_license", label: "Local business license", required: false },
];

function docLabel(fileName: string) {
  const parts = fileName.split("-");
  return parts.slice(1).join("-") || fileName;
}

function VerificationPage() {
  const { user } = Route.useRouteContext();
  const qc = useQueryClient();
  const [uploadingSlot, setUploadingSlot] = useState<DocType | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const { data: profile, isLoading: loadingProfile } = useQuery({
    queryKey: ["contractor_profile", user.id],
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("get_own_contractor_profile");
      if (error) throw error;
      if (!data?.id) return null;
      return data;
    },
  });

  const { data: documents, isLoading: loadingDocs } = useQuery({
    queryKey: ["verification_documents", profile?.id],
    enabled: !!profile?.id,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("verification_documents")
        .select("id, doc_type, file_path, uploaded_at")
        .eq("contractor_id", profile.id)
        .is("superseded_at", null);
      if (error) throw error;
      return data as { id: string; doc_type: DocType; file_path: string; uploaded_at: string }[];
    },
  });

  const activeByType = new Map((documents ?? []).map((d) => [d.doc_type, d]));
  const hasWorkersComp = activeByType.has("workers_comp") || activeByType.has("workers_comp_exemption");

  async function uploadDoc(docType: DocType, file: File) {
    if (!profile?.id) return;
    setUploadingSlot(docType);
    try {
      const path = `${user.id}/${docType}/${Date.now()}-${file.name}`;
      const { error: uploadError } = await supabase.storage.from("verification-docs").upload(path, file);
      if (uploadError) throw uploadError;

      const existing = activeByType.get(docType);
      if (existing) {
        const { error: supersedeError } = await (supabase as any)
          .from("verification_documents")
          .update({ superseded_at: new Date().toISOString() })
          .eq("id", existing.id);
        if (supersedeError) throw supersedeError;
      }

      const { error: insertError } = await (supabase as any)
        .from("verification_documents")
        .insert({ contractor_id: profile.id, doc_type: docType, file_path: path });
      if (insertError) throw insertError;

      toast.success("Document uploaded");
      qc.invalidateQueries({ queryKey: ["verification_documents", profile.id] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploadingSlot(null);
    }
  }

  async function handleFileChange(docType: DocType, e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    await uploadDoc(docType, file);
    e.target.value = "";
  }

  async function handleExemptionDeclare() {
    if (!profile?.id) return;
    const declaration = `I declare I have no employees and am exempt from workers' compensation insurance under California law. — ${profile.company_name ?? "Unnamed company"}, ${new Date().toLocaleDateString("en-US")}`;
    const file = new File([declaration], "workers-comp-exemption-declaration.txt", { type: "text/plain" });
    await uploadDoc("workers_comp_exemption", file);
  }

  async function handleSubmitForReview() {
    setSubmitting(true);
    try {
      const { error } = await (supabase as any).rpc("submit_for_verification");
      if (error) throw error;
      toast.success("Submitted for review");
      qc.invalidateQueries({ queryKey: ["contractor_profile", user.id] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Submission failed");
    } finally {
      setSubmitting(false);
    }
  }

  if (loadingProfile || loadingDocs) {
    return (
      <div className="container-app flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const requiredSlots = SLOTS.filter((s) => s.required && s.docType !== "workers_comp");
  const requiredComplete = requiredSlots.every((s) => activeByType.has(s.docType)) && hasWorkersComp;
  const canSubmit = requiredComplete && (profile?.verification_status === "unverified" || profile?.verification_status === "rejected");

  return (
    <div className="container-app py-12 max-w-3xl">
      <Link to="/dashboard" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="mr-1 h-4 w-4" /> Back to dashboard
      </Link>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-3xl font-bold uppercase">Verification</h1>
        <Badge variant={profile?.verification_status === "verified" ? "default" : "outline"} className="uppercase">
          {profile?.verification_status}
        </Badge>
      </div>

      <p className="mt-2 text-muted-foreground">
        Upload the documents below. An admin reviews every submission before granting the Verified badge.
      </p>

      <div className="mt-8 space-y-4">
        {SLOTS.filter((s) => s.docType !== "workers_comp_exemption").map((slot) => {
          const active = activeByType.get(slot.docType);
          const done = slot.docType === "workers_comp" ? hasWorkersComp : !!active;
          return (
            <div key={slot.docType} className="flex items-center justify-between gap-4 border border-border bg-card p-4">
              <div className="flex items-center gap-3">
                {done ? <CheckCircle2 className="h-5 w-5 text-green-600" /> : <Circle className="h-5 w-5 text-muted-foreground" />}
                <div>
                  <p className="font-medium">
                    {slot.label} {slot.required && <span className="text-xs text-muted-foreground">(required)</span>}
                  </p>
                  {slot.hint && <p className="text-xs text-muted-foreground">{slot.hint}</p>}
                  {active && <p className="text-xs text-muted-foreground">Uploaded: {docLabel(active.file_path)}</p>}
                  {slot.docType === "workers_comp" && activeByType.has("workers_comp_exemption") && (
                    <p className="text-xs text-muted-foreground">Exemption declared instead.</p>
                  )}
                </div>
              </div>
              <label className="cursor-pointer shrink-0">
                <input
                  type="file"
                  accept=".pdf,image/png,image/jpeg"
                  className="hidden"
                  onChange={(e) => handleFileChange(slot.docType, e)}
                />
                <span className="inline-flex items-center border border-border bg-background px-3 py-2 text-sm font-medium hover:bg-accent">
                  {uploadingSlot === slot.docType ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
                  {active ? "Replace" : "Upload"}
                </span>
              </label>
            </div>
          );
        })}

        <div className="flex items-center gap-3 border border-border bg-card p-4">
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
        </div>
      </div>

      <Button
        className="mt-8 w-full bg-gold text-gold-foreground hover:bg-gold/90"
        disabled={!canSubmit || submitting}
        onClick={handleSubmitForReview}
      >
        {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {profile?.verification_status === "pending" ? "Under review" : "Submit for review"}
      </Button>
    </div>
  );
}
```

- [ ] **Step 2: Typecheck**

Run: `bunx tsc --noEmit`
Expected: no errors. (`(supabase as any)` casts are deliberate here — same pattern as `dashboard/index.tsx` — since `verification_documents` and `submit_for_verification` aren't in the stale generated `types.ts`.)

- [ ] **Step 3: Browser-verify end-to-end as a signed-in contractor**

With `bun run dev` running:
1. Navigate to `/dashboard/verification` for a test contractor with zero documents. Confirm all 4 required slots show as incomplete and "Submit for review" is disabled.
2. Upload a real small PDF or PNG to each of `cslb_license`, `qualifying_person_id`, `contractor_bond`. Confirm each slot updates to show "Uploaded" with a filename, and the status card on `/dashboard` (Task 4) still shows "unverified" (nothing here should change `verification_status` yet).
3. Check the "I have no employees" exemption box. Confirm it uploads a `.txt` declaration automatically and the workers'-comp slot shows "Exemption declared instead."
4. Confirm "Submit for review" is now enabled; click it. Confirm a success toast appears, the badge at the top of the page updates to "pending", and reloading `/dashboard` shows the same "pending" status in the card from Task 4.
5. Re-navigate to `/dashboard/verification` while status is "pending" — confirm "Submit for review" now reads "Under review" and is disabled (can't resubmit while pending).
6. Upload a replacement file for `cslb_license` (a different file). Confirm the old row is superseded (not deleted) — verify via a quick read-only script query: `select doc_type, file_path, superseded_at from verification_documents where contractor_id = '<id>' order by uploaded_at` should show 2 rows for `cslb_license`, one with `superseded_at` set and one without.

- [ ] **Step 4: Commit**

```bash
git add src/routes/_authenticated/dashboard/verification.tsx
git commit -m "Add verification document upload page"
```

---

### Task 6: Full end-to-end verification and cleanup

**Files:** none (verification only)

- [ ] **Step 1: Full typecheck**

Run: `bunx tsc --noEmit`
Expected: zero errors.

- [ ] **Step 2: Re-run the Task 2 Step 3 hostile-client regression check**

Re-run check #4 from Task 2 (the direct client `UPDATE contractor_profiles SET verification_status = 'pending'` bypass attempt) one more time now that the frontend exists, to confirm nothing in the UI work reopened it. Expected: still blocked.

- [ ] **Step 3: Browser walk-through as a brand-new contractor (not a pre-seeded test account)**

Sign up a fresh test account, fill in the minimum profile fields on `/dashboard` to create a `contractor_profiles` row, then go through the full verification flow from Task 5 Step 3 start to finish. This confirms the flow works for a genuinely new user, not just an account with pre-existing rows from earlier testing.

- [ ] **Step 4: Update tracking docs**

Update `TODO.md`: move "Verification document upload" from "In progress" to "Done" with today's date and a reference to this plan file and the spec. Update `docs/HANDOFF.md`'s "Current state of the code" and "Current status & next tasks" sections to reflect that sub-project 1 is complete and sub-project 2 (AI first-pass check) is next, with no spec written yet. Update `docs/FLOWS.md` §5 (Verification) to mark the upload/submit flow ✅ implemented, keeping the AI-check and admin-approval flows marked as not yet implemented.

- [ ] **Step 5: Commit**

```bash
git add TODO.md docs/HANDOFF.md docs/FLOWS.md
git commit -m "Mark verification document upload done, update tracking docs"
```
