# Admin Verification Review Panel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give an admin a way to review a contractor's uploaded verification documents and approve (→ `verified`) or reject (→ `rejected`, with a required reason) them — the first admin UI in the app. This is sub-project 3 of 3 in the verification workflow (upload → AI check → admin panel); it does not depend on sub-project 2 (AI check), which hasn't started.

**Architecture:** A new role-gated route group (`src/routes/admin/`) — the first route group in this app gated by more than "signed in," it also checks the `admin` role. Four `SECURITY DEFINER` RPCs do all the real work: `admin_approve_verification`/`admin_reject_verification` (writes, both already self-check `has_role` and re-verify every required document has a real uploaded file before allowing approval) and `admin_list_verification_queue`/`admin_get_verification_detail` (reads — required because `authenticated`'s column grant on `contractor_profiles` is an explicit allowlist that doesn't include `rejection_reason`/`license_number`/`license_state`, and RLS cannot widen a column grant). A companion RLS change blocks a contractor from editing their own `verification_documents` rows while `pending`, closing a gap found during sub-project 1's testing.

**Tech Stack:** TanStack Start/Router (file-based routes), TanStack Query, Supabase (Postgres + PostgREST + Storage + RPC), shadcn/ui (`tabs`, `textarea`, `badge`, `button`, `card`), Tailwind v4.

## Global Constraints

- RLS reasoned adversarially on every new/changed policy — per `CLAUDE.md`.
- Never trust client input for `verification_status`/`rejection_reason` — both are admin-only-writable, enforced by the existing `protect_contractor_status_columns` trigger extended to cover `rejection_reason` too.
- **Column-level grants and RLS are independent privilege layers.** `authenticated`'s grant on `contractor_profiles` (from `20260706130100_fix_authenticated_column_grant.sql`) is an explicit column allowlist, not a table-level grant — `rejection_reason`, `license_number`, `license_state`, `phone`, `email` are not on it. No RLS policy (including an admin one using `has_role()`) can make a column selectable that the calling role's grant doesn't already include. This is why the two admin read RPCs exist — they're `SECURITY DEFINER`, so they execute with the function's own privileges, bypassing the caller's column grant, the same mechanism `get_own_contractor_profile()` already uses for the owner's own PII columns.
- This codebase has no automated test runner — DB/RPC correctness is verified with direct script-based calls against the live Supabase project using the anon/publishable key only, never a service-role key. Frontend correctness is verified by running `bun run dev` and checking the real browser.
- Package manager is bun (`bun install` / `bun run dev` / `bunx tsc --noEmit`) — no `npm`/`package-lock.json`.
- Supabase migrations go in `supabase/migrations/` with a `YYYYMMDDHHMMSS_description.sql` filename; once applied via `supabase db push` a migration must never be edited — a mistake gets fixed with a new migration.
- `supabase db push` needs the project's DB password, which must never be typed into the agent session — every migration task ends with "ask the user to run `supabase db push`," not running it directly.
- New/changed Supabase schema won't be in `src/integrations/supabase/types.ts` until it's regenerated — follow the existing `(supabase as any)` cast pattern already used throughout this codebase for calls touching new schema.
- Follow `src/routes/README.md`'s file-based routing conventions exactly (bare `$param`, folder-based nesting). **Do not name this route group `_admin`** — a leading underscore is TanStack Router's convention for a *pathless* layout that contributes no URL segment (that's why `_authenticated` correctly has no `/authenticated` prefix). The admin panel needs `admin` to be a real path segment, so the layout folder must be `src/routes/admin/` (no underscore) — `admin/route.tsx` still applies its `beforeLoad` guard to every child route exactly like a pathless layout would, it just also contributes `/admin` to the URL. (This was gotten wrong once already during this exact implementation — found only via real browser testing, not either task's code review — so it's called out explicitly here.)
- `rejection_reason` is cleared (`null`) on approval — a contractor who was once rejected, fixed their documents, and got approved shouldn't have a stale rejection reason lingering on their profile.

---

### Task 1: `rejection_reason` column + trigger protection + `verification_documents` RLS refinement

**Files:**
- Create: `supabase/migrations/20260707140000_admin_panel_schema.sql`

**Interfaces:**
- Produces: `public.contractor_profiles.rejection_reason` (text, nullable), protected the same way as `verification_status`/`membership_tier`/`featured` — non-admin insert/update to a non-default value raises an exception. `verification_documents` RLS: owner can always `SELECT` their own rows; owner can `INSERT`/`UPDATE`/`DELETE` their own rows only when the related `contractor_profiles.verification_status <> 'pending'`.

- [x] **Step 1: Write the migration**

```sql
-- Sub-project 3 of verification (upload -> AI check -> admin panel).
-- See docs/specs/2026-07-07-admin-verification-panel.md.

alter table public.contractor_profiles add column rejection_reason text;

-- Extend the existing status-protection trigger (from 20260706120100,
-- refined once already in 20260707130100/20260707130200) to also block
-- non-admin changes to rejection_reason -- it should only ever be set by
-- the admin_reject_verification()/admin_approve_verification() RPCs added
-- in Task 2, both SECURITY DEFINER and thus exempt from this trigger's
-- non-admin branch the same way the RPC-driven pending transition already is.
create or replace function public.protect_contractor_status_columns()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  via_submit_rpc boolean := coalesce(nullif(current_setting('app.via_submit_for_verification', true), ''), 'false')::boolean;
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
         or new.featured is distinct from false
         or new.rejection_reason is distinct from null then
        raise exception 'verification_status, membership_tier, featured, and rejection_reason can only be set by an admin or service role';
      end if;
    elsif tg_op = 'UPDATE' then
      if new.verification_status is distinct from old.verification_status
         or new.membership_tier is distinct from old.membership_tier
         or new.featured is distinct from old.featured
         or new.rejection_reason is distinct from old.rejection_reason then
        raise exception 'verification_status, membership_tier, featured, and rejection_reason can only be changed by an admin or service role';
      end if;
    end if;
  end if;
  return new;
end; $$;

-- Split the single "owner manages own" policy: SELECT always allowed for
-- the owner; INSERT/UPDATE/DELETE only when not pending (Postgres requires
-- separate policies per command here since USING/WITH CHECK differ by
-- command -- FOR INSERT only supports WITH CHECK, FOR DELETE only supports
-- USING).
drop policy "Owner manages own verification documents" on public.verification_documents;

create policy "Owner reads own verification documents"
on public.verification_documents for select
using (exists (select 1 from public.contractor_profiles cp where cp.id = contractor_id and cp.user_id = auth.uid()));

create policy "Owner writes own verification documents when not pending"
on public.verification_documents for insert
with check (exists (select 1 from public.contractor_profiles cp where cp.id = contractor_id and cp.user_id = auth.uid() and cp.verification_status <> 'pending'));

create policy "Owner updates own verification documents when not pending"
on public.verification_documents for update
using (exists (select 1 from public.contractor_profiles cp where cp.id = contractor_id and cp.user_id = auth.uid() and cp.verification_status <> 'pending'))
with check (exists (select 1 from public.contractor_profiles cp where cp.id = contractor_id and cp.user_id = auth.uid() and cp.verification_status <> 'pending'));

create policy "Owner deletes own verification documents when not pending"
on public.verification_documents for delete
using (exists (select 1 from public.contractor_profiles cp where cp.id = contractor_id and cp.user_id = auth.uid() and cp.verification_status <> 'pending'));
```

- [x] **Step 2: Ask the user to run `supabase db push`**

Tell the user: "New migration ready at `supabase/migrations/20260707140000_admin_panel_schema.sql`. Can you run `supabase db push`?" Wait for confirmation before continuing.

- [x] **Step 3: Script-verify as a hostile client**

Write and run a throwaway Node script (anon/publishable key only) that:
1. Signs up/in as a fresh test contractor, creates a `contractor_profiles` row, inserts `verification_documents` rows for `cslb_license`, `qualifying_person_id`, `contractor_bond`, `workers_comp_exemption` — expect all inserts to succeed (status is `unverified`).
2. Calls `submit_for_verification()` — expect success, status becomes `pending`.
3. As that same contractor, attempts to `insert` a new `verification_documents` row (e.g. `general_liability`) while `pending` — expect an RLS failure.
4. As that same contractor, attempts to `update` (supersede) an existing active row while `pending` — expect an RLS failure.
5. As that same contractor, attempts a direct `update contractor_profiles set rejection_reason = 'fake' where user_id = auth.uid()` — expect the trigger's exception (`rejection_reason can only be changed by an admin or service role`).
6. As the admin test account (`search-rpc-test-admin@rahul-test-buildconnect.dev` / `TestPass123!`), directly `update contractor_profiles set verification_status = 'rejected', rejection_reason = 'test' where id = <that contractor's id>` — expect success (admin bypasses the trigger entirely, as already established).
7. As the now-`rejected` contractor, retry step 3/4 (insert/update a `verification_documents` row) — expect success now that status is no longer `pending`.

Expected: all 7 checks pass exactly as described. Delete the throwaway script after (or leave untracked in scratchpad).

- [x] **Step 4: Commit**

```bash
git add supabase/migrations/20260707140000_admin_panel_schema.sql
git commit -m "Add rejection_reason column, extend trigger protection, block verification_documents edits while pending"
```

---

### Task 2: `admin_approve_verification` + `admin_reject_verification` RPCs

**Files:**
- Create: `supabase/migrations/20260707140100_admin_write_rpcs.sql`

**Interfaces:**
- Consumes: `public.verification_documents` (Task 1's RLS doesn't affect these — they're `SECURITY DEFINER`), `public.has_role()`, `storage.objects` (Supabase Storage's own metadata table).
- Produces: RPC `public.admin_approve_verification(target_contractor_id uuid) returns void`, RPC `public.admin_reject_verification(target_contractor_id uuid, reason text) returns void`. Both callable by `authenticated`, both raise a Postgres exception (surfaced as `error.message`) if the caller isn't an admin, if the target isn't currently `pending`, or (approve only) if a required document's file doesn't really exist in storage, or (reject only) if `reason` is empty/whitespace.

- [x] **Step 1: Write the migration**

```sql
create or replace function public.admin_approve_verification(target_contractor_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare
  missing text[] := array[]::text[];
  required text[] := array['cslb_license','qualifying_person_id','contractor_bond'];
  rt text;
  has_workers_comp boolean;
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'only an admin can approve a verification';
  end if;

  -- Re-assert every required doc type still has an active row backed by a
  -- real uploaded file -- defense in depth on top of submit_for_verification()'s
  -- own required-set check and the no-edit-while-pending RLS from Task 1,
  -- not a substitute for either. This is what actually closes the "empty
  -- file_path" gap: checking storage.objects (the real Postgres table
  -- Supabase Storage writes to), not just verification_documents row presence.
  foreach rt in array required loop
    if not exists (
      select 1 from public.verification_documents vd
      join storage.objects so on so.bucket_id = 'verification-docs' and so.name = vd.file_path
      where vd.contractor_id = target_contractor_id and vd.doc_type = rt and vd.superseded_at is null
    ) then
      missing := array_append(missing, rt);
    end if;
  end loop;

  select exists (
    select 1 from public.verification_documents vd
    join storage.objects so on so.bucket_id = 'verification-docs' and so.name = vd.file_path
    where vd.contractor_id = target_contractor_id
      and vd.doc_type in ('workers_comp', 'workers_comp_exemption')
      and vd.superseded_at is null
  ) into has_workers_comp;
  if not has_workers_comp then
    missing := array_append(missing, 'workers_comp (or exemption)');
  end if;

  if cardinality(missing) > 0 then
    raise exception 'cannot approve — missing or unverifiable documents: %', array_to_string(missing, ', ');
  end if;

  update public.contractor_profiles
  set verification_status = 'verified', rejection_reason = null
  where id = target_contractor_id and verification_status = 'pending';

  if not found then
    raise exception 'contractor is not currently pending review';
  end if;
end; $$;

create or replace function public.admin_reject_verification(target_contractor_id uuid, reason text)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'only an admin can reject a verification';
  end if;
  if reason is null or length(trim(reason)) = 0 then
    raise exception 'a rejection reason is required';
  end if;

  update public.contractor_profiles
  set verification_status = 'rejected', rejection_reason = reason
  where id = target_contractor_id and verification_status = 'pending';

  if not found then
    raise exception 'contractor is not currently pending review';
  end if;
end; $$;

revoke execute on function public.admin_approve_verification(uuid) from public, anon;
grant execute on function public.admin_approve_verification(uuid) to authenticated;
revoke execute on function public.admin_reject_verification(uuid, text) from public, anon;
grant execute on function public.admin_reject_verification(uuid, text) to authenticated;
```

- [x] **Step 2: Ask the user to run `supabase db push`**

Tell the user: "Next migration ready: `20260707140100_admin_write_rpcs.sql`. Run `supabase db push` again?"

- [x] **Step 3: Script-verify as a hostile client**

Write and run a throwaway Node script (anon/publishable key only) covering:
1. As a non-admin (any signed-in contractor), call `admin_approve_verification(<any contractor id>)` — expect the "only an admin" exception, no status change.
2. As a non-admin, call `admin_reject_verification(<any contractor id>, 'test')` — expect the same exception.
3. Set up a fresh contractor with all 4 required documents (real uploaded files) and call `submit_for_verification()` to reach `pending`. As the admin test account, call `admin_reject_verification(that contractor's id, '')` (empty reason) — expect the "reason is required" exception, status stays `pending`.
4. As the admin, call `admin_reject_verification(that contractor's id, 'blurry license photo')` — expect success; confirm via a read (any admin-permitted read, or wait for Task 3's RPC) that status is `rejected` and `rejection_reason` is set.
5. As the admin, call `admin_approve_verification(that same now-rejected contractor's id)` — expect the "not currently pending review" exception (status is `rejected`, not `pending`).
6. Set up a second fresh contractor, upload 3 of the 4 required docs for real, but insert the 4th (`contractor_bond`) as a `verification_documents` row with `file_path` set to a path that was never actually uploaded to storage (simulate the "garbage file_path" attack). Submit for review (this succeeds — `submit_for_verification()` only checks row existence). As the admin, call `admin_approve_verification` on this contractor — expect the "missing or unverifiable documents: contractor_bond" exception, status stays `pending`.
7. On that same contractor from step 6, now actually upload a real file for `contractor_bond` (superseding the garbage row — this works since status is still `pending`... wait, Task 1 blocks edits while pending. For this test, have the admin reject first, then the contractor fixes the document and resubmits, then admin approves) — expect `admin_approve_verification` to succeed once all 4 are real, status becomes `verified`, `rejection_reason` is `null`.

Expected: all checks pass exactly as described. Delete the throwaway script after (or leave untracked in scratchpad).

- [x] **Step 4: Commit**

```bash
git add supabase/migrations/20260707140100_admin_write_rpcs.sql
git commit -m "Add admin_approve_verification and admin_reject_verification RPCs"
```

---

### Task 3: `admin_list_verification_queue` + `admin_get_verification_detail` RPCs

**Files:**
- Create: `supabase/migrations/20260707140200_admin_read_rpcs.sql`

**Interfaces:**
- Produces: RPC `public.admin_list_verification_queue(status_filter public.verification_status[]) returns table (id uuid, slug text, company_name text, city_id uuid, state text, verification_status public.verification_status, rejection_reason text, updated_at timestamptz)`. RPC `public.admin_get_verification_detail(target_contractor_id uuid) returns table (id uuid, company_name text, license_number text, license_state text, verification_status public.verification_status, rejection_reason text)`. Both `SECURITY DEFINER`, both raise an exception for non-admins (returning zero rows would be ambiguous with "no results" — an explicit exception is clearer for the frontend to distinguish "not authorized" from "empty list").

- [x] **Step 1: Write the migration**

```sql
create or replace function public.admin_list_verification_queue(status_filter public.verification_status[])
returns table (
  id uuid, slug text, company_name text, city_id uuid, state text,
  verification_status public.verification_status, rejection_reason text, updated_at timestamptz
)
language plpgsql security definer set search_path=public stable as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'only an admin can list the verification queue';
  end if;
  return query
  select cp.id, cp.slug, cp.company_name, cp.city_id, cp.state, cp.verification_status, cp.rejection_reason, cp.updated_at
  from public.contractor_profiles cp
  where cp.verification_status = any(status_filter)
  order by cp.updated_at asc;
end; $$;

create or replace function public.admin_get_verification_detail(target_contractor_id uuid)
returns table (
  id uuid, company_name text, license_number text, license_state text,
  verification_status public.verification_status, rejection_reason text
)
language plpgsql security definer set search_path=public stable as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'only an admin can view verification review details';
  end if;
  return query
  select cp.id, cp.company_name, cp.license_number, cp.license_state, cp.verification_status, cp.rejection_reason
  from public.contractor_profiles cp
  where cp.id = target_contractor_id;
end; $$;

revoke execute on function public.admin_list_verification_queue(public.verification_status[]) from public, anon;
grant execute on function public.admin_list_verification_queue(public.verification_status[]) to authenticated;
revoke execute on function public.admin_get_verification_detail(uuid) from public, anon;
grant execute on function public.admin_get_verification_detail(uuid) to authenticated;
```

- [x] **Step 2: Ask the user to run `supabase db push`**

Tell the user: "Next migration ready: `20260707140200_admin_read_rpcs.sql`. Run `supabase db push` again?"

- [x] **Step 3: Script-verify as a hostile client**

Write and run a throwaway Node script (anon/publishable key only):
1. As a non-admin contractor, call `admin_list_verification_queue(array['pending'])` — expect the "only an admin" exception.
2. As a non-admin contractor, call `admin_get_verification_detail(<their own contractor id>)` — expect the same exception (they cannot use this RPC even on their own row — the owner path is `get_own_contractor_profile()`, not this one).
3. As the admin test account, call `admin_list_verification_queue(array['pending'])` — expect a successful result set that includes any currently-`pending` test contractors, with correct `rejection_reason` values (null for ones never rejected).
4. As the admin, call `admin_get_verification_detail()` on a contractor known to have a `rejection_reason` set (from Task 2's testing) — expect the row returned with the correct `license_number`, `license_state`, and `rejection_reason` populated.

Expected: all 4 checks pass exactly as described. Delete the throwaway script after (or leave untracked in scratchpad).

- [x] **Step 4: Commit**

```bash
git add supabase/migrations/20260707140200_admin_read_rpcs.sql
git commit -m "Add admin_list_verification_queue and admin_get_verification_detail RPCs"
```

---

### Task 4: `admin` route group — role-gated layout

**Files:**
- Create: `src/routes/admin/route.tsx`

**Interfaces:**
- Produces: layout route `/admin` — any route nested under `src/routes/admin/` (Tasks 5 and 6) inherits this guard automatically, the same way everything under `src/routes/_authenticated/` inherits that group's guard. Route context adds `user` (the `User` object from `supabase.auth.getUser()`), matching `_authenticated/route.tsx`'s existing shape.

- [x] **Step 1: Write the route**

```tsx
import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/admin")({
  ssr: false,
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/auth" });

    const { data: roles } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", data.user.id)
      .eq("role", "admin");
    if (!roles?.length) throw redirect({ to: "/" });

    return { user: data.user };
  },
  component: () => <Outlet />,
});
```

- [x] **Step 2: Typecheck**

Run: `bunx tsc --noEmit`
Expected: no errors. (This route has no children yet, so it won't be reachable in the browser until Task 5 adds `verification/index.tsx` — that's expected, don't try to test navigation yet.)

- [x] **Step 3: Commit**

```bash
git add src/routes/admin/route.tsx
git commit -m "Add role-gated admin route group layout"
```

---

### Task 5: Admin verification queue (`/admin/verification`)

**Files:**
- Create: `src/routes/admin/verification/index.tsx`

**Interfaces:**
- Consumes: `public.admin_list_verification_queue(status_filter)` RPC (Task 3), `public.cities` via the shared `useCities()` hook (`src/hooks/use-cities.ts`, existing).
- Produces: route `/admin/verification`, no exports consumed by later tasks (Task 6 is a sibling route, not a dependent).

- [x] **Step 1: Write the route**

```tsx
import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useCities } from "@/hooks/use-cities";

export const Route = createFileRoute("/admin/verification/")({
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
          to="/admin/verification/$contractorId"
          params={{ contractorId: row.id }}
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
```

- [x] **Step 2: Typecheck**

Run: `bunx tsc --noEmit`
Expected: no errors. (`(supabase as any).rpc("admin_list_verification_queue", ...)` is the deliberate cast pattern for schema not yet in generated types.)

- [x] **Step 3: Browser-verify**

With `bun run dev` running: sign in as the admin test account (`search-rpc-test-admin@rahul-test-buildconnect.dev` / `TestPass123!`), navigate to `/admin/verification`. Confirm the Pending tab loads (empty state or real rows depending on current test data), the History tab loads separately, and clicking a row attempts to navigate to `/admin/verification/$contractorId` (a 404 is expected until Task 6 lands — just confirm the link target and that the queue itself renders without errors). Also confirm that signing in as a *non-admin* test contractor and navigating directly to `/admin/verification` redirects to `/` (the Task 4 guard).

- [x] **Step 4: Commit**

```bash
git add src/routes/admin/verification/index.tsx
git commit -m "Add admin verification queue page"
```

---

### Task 6: Admin review detail (`/admin/verification/$contractorId`)

**Files:**
- Create: `src/routes/admin/verification/$contractorId.tsx`

**Interfaces:**
- Consumes: `public.admin_get_verification_detail(target_contractor_id)` RPC (Task 3), `public.admin_approve_verification(target_contractor_id)` / `public.admin_reject_verification(target_contractor_id, reason)` RPCs (Task 2), `public.verification_documents` (direct select — the existing `"Admin reads all verification documents"` policy from sub-project 1 already permits this, no column-grant restriction applies to this table), `supabase.storage.from("verification-docs").createSignedUrl()`.
- Produces: route `/admin/verification/$contractorId`, no exports consumed elsewhere.

- [x] **Step 1: Write the route**

```tsx
import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Loader2, CheckCircle2, ExternalLink } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";

export const Route = createFileRoute("/admin/verification/$contractorId")({
  head: () => ({ meta: [{ title: "Review Submission — Admin — BuildConnect USA" }] }),
  component: AdminVerificationDetail,
});

type DocType =
  | "cslb_license"
  | "qualifying_person_id"
  | "contractor_bond"
  | "workers_comp"
  | "workers_comp_exemption"
  | "general_liability"
  | "business_license";

const SLOT_LABELS: Record<DocType, string> = {
  cslb_license: "CSLB contractor's license",
  qualifying_person_id: "Qualifying person's government ID",
  contractor_bond: "Contractor's bond certificate",
  workers_comp: "Workers' compensation certificate",
  workers_comp_exemption: "Workers' comp exemption declaration",
  general_liability: "General liability certificate",
  business_license: "Local business license",
};

function docLabel(filePath: string) {
  const basename = filePath.split("/").pop() ?? filePath;
  const dashIndex = basename.indexOf("-");
  return dashIndex === -1 ? basename : basename.slice(dashIndex + 1);
}

function DocumentRow({ docType, filePath }: { docType: DocType; filePath: string }) {
  const { data: signedUrl } = useQuery({
    queryKey: ["signed_url", filePath],
    queryFn: async () => {
      const { data, error } = await supabase.storage.from("verification-docs").createSignedUrl(filePath, 300);
      if (error) throw error;
      return data.signedUrl;
    },
  });
  const isImage = /\.(png|jpe?g)$/i.test(filePath);

  return (
    <div className="border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-4">
        <p className="font-medium">{SLOT_LABELS[docType]}</p>
        <CheckCircle2 className="h-5 w-5 text-green-600" />
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{docLabel(filePath)}</p>
      {signedUrl && isImage && (
        <img src={signedUrl} alt={SLOT_LABELS[docType]} className="mt-3 max-h-64 border border-border object-contain" />
      )}
      {signedUrl && !isImage && (
        <a href={signedUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center text-sm text-foreground underline">
          View document <ExternalLink className="ml-1 h-3 w-3" />
        </a>
      )}
    </div>
  );
}

function AdminVerificationDetail() {
  const { contractorId } = Route.useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const { data: detail, isLoading: loadingDetail } = useQuery({
    queryKey: ["admin_verification_detail", contractorId],
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("admin_get_verification_detail", {
        target_contractor_id: contractorId,
      });
      if (error) throw error;
      return data?.[0] as {
        id: string;
        company_name: string;
        license_number: string | null;
        license_state: string | null;
        verification_status: "unverified" | "pending" | "verified" | "rejected";
        rejection_reason: string | null;
      } | undefined;
    },
  });

  const { data: documents, isLoading: loadingDocs } = useQuery({
    queryKey: ["admin_verification_documents", contractorId],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("verification_documents")
        .select("doc_type, file_path")
        .eq("contractor_id", contractorId)
        .is("superseded_at", null);
      if (error) throw error;
      return data as { doc_type: DocType; file_path: string }[];
    },
  });

  async function handleApprove() {
    setSubmitting(true);
    try {
      const { error } = await (supabase as any).rpc("admin_approve_verification", { target_contractor_id: contractorId });
      if (error) throw error;
      toast.success("Approved");
      qc.invalidateQueries({ queryKey: ["admin_verification_queue"] });
      navigate({ to: "/admin/verification" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Approval failed");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReject() {
    setSubmitting(true);
    try {
      const { error } = await (supabase as any).rpc("admin_reject_verification", {
        target_contractor_id: contractorId,
        reason,
      });
      if (error) throw error;
      toast.success("Rejected");
      qc.invalidateQueries({ queryKey: ["admin_verification_queue"] });
      navigate({ to: "/admin/verification" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Rejection failed");
    } finally {
      setSubmitting(false);
    }
  }

  if (loadingDetail || loadingDocs) {
    return (
      <div className="container-app flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="container-app py-12">
        <p className="text-muted-foreground">Contractor not found.</p>
      </div>
    );
  }

  return (
    <div className="container-app py-12 max-w-3xl">
      <Link to="/admin/verification" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="mr-1 h-4 w-4" /> Back to queue
      </Link>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-3xl font-bold uppercase">{detail.company_name}</h1>
        <Badge variant={detail.verification_status === "verified" ? "default" : "outline"} className="uppercase">
          {detail.verification_status}
        </Badge>
      </div>

      <div className="mt-4 border border-border bg-card p-4">
        <p className="text-sm">
          <span className="font-medium">Typed license number:</span> {detail.license_number ?? "—"} ({detail.license_state ?? "—"})
        </p>
        <p className="mt-1 text-xs text-muted-foreground">Cross-check this against the uploaded CSLB license below.</p>
      </div>

      {detail.rejection_reason && (
        <p className="mt-4 text-sm text-destructive">Previous rejection reason: {detail.rejection_reason}</p>
      )}

      <div className="mt-6 space-y-4">
        {(documents ?? []).length === 0 ? (
          <p className="text-muted-foreground">No documents uploaded.</p>
        ) : (
          (documents ?? []).map((doc) => <DocumentRow key={doc.doc_type} docType={doc.doc_type} filePath={doc.file_path} />)
        )}
      </div>

      {detail.verification_status === "pending" && (
        <div className="mt-8 space-y-4">
          {rejecting ? (
            <div className="space-y-2">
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
                <Button variant="outline" onClick={() => setRejecting(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex gap-2">
              <Button className="bg-gold text-gold-foreground hover:bg-gold/90" disabled={submitting} onClick={handleApprove}>
                {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Approve
              </Button>
              <Button variant="destructive" onClick={() => setRejecting(true)}>
                Reject
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
```

- [x] **Step 2: Typecheck**

Run: `bunx tsc --noEmit`
Expected: no errors.

- [x] **Step 3: Browser-verify end-to-end as the admin**

With `bun run dev` running:
1. As a fresh test contractor, go through the full sub-project-1 upload flow (`/dashboard` → save a company name and a real license number/state → `/dashboard/verification` → upload all 4 required docs with real small image files → Submit for review). Confirm status is `pending`.
2. Sign in as the admin test account, navigate to `/admin/verification`, confirm the Pending tab shows this contractor, click into it.
3. Confirm the typed license number/state display, and each uploaded document renders (images inline, or a "View document" link that opens a real signed URL in a new tab).
4. Click "Reject", try submitting with an empty reason — confirm the button stays disabled. Type a reason, click "Confirm rejection" — confirm a toast, redirect to the queue, and the contractor no longer appears in Pending.
5. Confirm the History tab now shows this contractor as `rejected` with the reason visible.
6. Sign back in as the contractor, confirm `/dashboard/verification` shows `rejected` status (Task 7 will make the reason itself visible there).
7. As the contractor, replace one of the required documents (now allowed again since status is no longer `pending`) and resubmit. Confirm status is `pending` again.
8. As the admin, find this contractor in the Pending tab again, open it, click "Approve". Confirm a toast, redirect to the queue, and the History tab now shows this contractor as `verified` with no rejection reason.

- [x] **Step 4: Commit**

```bash
git add src/routes/admin/verification/'$contractorId.tsx'
git commit -m "Add admin verification review detail page with approve/reject actions"
```

---

### Task 7: Show rejection reason on the contractor-facing verification page

**Files:**
- Modify: `src/routes/_authenticated/dashboard/verification.tsx`

**Interfaces:**
- Consumes: `profile.rejection_reason` — already returned by `get_own_contractor_profile()` with no query changes needed (it's a `select *` internally, so a newly-added column is included automatically once the migration from Task 1 is applied).

- [x] **Step 1: Add the rejection reason display**

In `src/routes/_authenticated/dashboard/verification.tsx`, find this block (around line 178):

```tsx
      <p className="mt-2 text-muted-foreground">
        Upload the documents below. An admin reviews every submission before granting the Verified badge.
      </p>
```

Replace it with:

```tsx
      <p className="mt-2 text-muted-foreground">
        Upload the documents below. An admin reviews every submission before granting the Verified badge.
      </p>
      {profile?.verification_status === "rejected" && profile.rejection_reason && (
        <p className="mt-2 text-sm text-destructive">
          Your last submission was rejected: {profile.rejection_reason}
        </p>
      )}
```

- [x] **Step 2: Typecheck**

Run: `bunx tsc --noEmit`
Expected: no errors.

- [x] **Step 3: Browser-verify**

Using the contractor from Task 6 Step 3 (rejected, with a reason set), sign in as them and navigate to `/dashboard/verification`. Confirm the rejection reason text now displays. (If that contractor was already re-approved by the end of Task 6's walkthrough, use a fresh contractor rejected specifically for this check instead.)

- [x] **Step 4: Commit**

```bash
git add src/routes/_authenticated/dashboard/verification.tsx
git commit -m "Show rejection reason to the contractor on the verification page"
```

---

### Task 8: Full end-to-end verification and tracking doc updates

**Files:** none (verification + docs only)

- [x] **Step 1: Full typecheck**

Run: `bunx tsc --noEmit`
Expected: zero errors.

- [x] **Step 2: Re-run the Task 1 Step 3 hostile-client regression checks**

Re-run all 7 checks from Task 1 Step 3 one more time now that the full panel exists, to confirm nothing in the frontend work reopened the pending-edit-block or the trigger's `rejection_reason` protection.

- [x] **Step 3: Full browser walk-through as a brand-new contractor + admin, back to back**

Sign up a genuinely new contractor (not a pre-seeded test account), complete their profile with a real license number, upload all 4 required verification documents, submit. Sign in as the admin, find and approve them from a cold queue load (not mid-session state from a previous step). Sign back in as the contractor and confirm `/dashboard` and `/dashboard/verification` both show `verified`.

- [x] **Step 4: Update tracking docs**

Update `TODO.md`: move "Verification sub-project 3: admin review panel" from "Todo — Week 1" to "Done", with today's date and a reference to this plan and the spec. Remove the two design-question bullets under it (file_path-existence and mid-review-swap) since both are now resolved by this implementation — replace with a one-line note confirming how each was resolved (server-side storage.objects check; RLS blocks edits while pending). Update `docs/HANDOFF.md`'s "Current state of the code" and "Current status & next tasks" sections to reflect that all 3 verification sub-projects are complete except sub-project 2 (AI first-pass check, still not started, still no spec). Update `docs/FLOWS.md` §5 (mark "Admin review panel" and "Verified badge assignment" ✅) and §11 (mark "Admin login / access" ✅, "Verification review/approval" ✅).

- [x] **Step 5: Commit**

```bash
git add TODO.md docs/HANDOFF.md docs/FLOWS.md
git commit -m "Mark admin verification panel done, update tracking docs"
```
