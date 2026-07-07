# Spec — Admin verification review panel (sub-project 3 of 3)

**Branch:** `feature/admin-verification-panel` (base: `master`)
**Date:** 2026-07-07
**Refs:** `docs/V1-DECISIONS-AND-SCOPE.md` (Week 1: verification), `docs/TODO.md`, `docs/FLOWS.md` §5/§11, `docs/specs/2026-07-07-verification-documents.md` (sub-project 1, already shipped), `CLAUDE.md` non-negotiable rule 7.

## Context

Verification is BuildConnect's core trust mechanism: contractors upload state-required license documents + ID (sub-project 1, shipped), an AI does a first-pass check (sub-project 2, not started), and an admin confirms — this spec. Today, nothing in the app can move a contractor from `pending` to `verified`/`rejected`; the only path is a manual SQL statement. This is the first admin UI of any kind in the app.

Two gaps were found during sub-project 1's testing that this panel must close (see `docs/TODO.md`'s "Verification sub-project 3" entry):
1. `submit_for_verification()` only checks that a `verification_documents` row exists per required `doc_type` — it never confirms a real file was actually uploaded. A row with an empty/garbage `file_path` satisfies it.
2. A contractor can silently replace any document (including required ones) while their submission is `pending`, with no signal for an admin to detect a mid-review swap.

## Decisions confirmed during brainstorming

1. **Rejection requires a reason**, stored on the contractor's profile and visible to them, so a rejected contractor knows what to fix before resubmitting (resubmission via the existing `submit_for_verification()` RPC already supports `rejected` → `pending`, no change needed there).
2. **Mid-review document replacement is blocked outright.** Once a submission is `pending`, the contractor cannot insert/update/delete their `verification_documents` rows until an admin decides (approves → `verified`, or rejects → `rejected`, which reopens editing). This fully closes gap #2 above, rather than just flagging it.
3. **Document existence is verified server-side, not trusted from row presence.** The approval RPC cross-checks every required document's `file_path` against `storage.objects` (the real Postgres table Supabase Storage writes to) and refuses to approve if any file doesn't actually exist there. This closes gap #1 above at the root — a client can no longer satisfy verification with a garbage `file_path`.
4. **Approve/reject go through two `SECURITY DEFINER` RPCs** (`admin_approve_verification`, `admin_reject_verification`), not raw client `UPDATE`s — mirroring the `submit_for_verification()` pattern already shipped in sub-project 1. Both self-check `has_role(auth.uid(), 'admin')` internally rather than relying on the caller being trustworthy, and both only act on a contractor currently `pending` (an admin double-clicking, or two admins racing on the same contractor, fails cleanly instead of double-processing).
5. **New route group `src/routes/_admin/`**, gated by a layout route (`_admin/route.tsx`) whose `beforeLoad` checks the signed-in user actually has the `admin` role via `user_roles` — not just that they're signed in. This is the first role-gated (as opposed to merely auth-gated) route group in the app. Non-admins are redirected to `/` (not `/auth` — they may already be signed in, just not authorized; no reason to hint that `/admin` exists via an auth-wall pattern).
6. **No nav link for V1** — reaching `/admin/verification` requires knowing the URL. There's no reason to advertise it to non-admins, and the admin set today is tiny and known. Purely a discoverability decision, not a security one — the route guard fully protects it either way.
7. **Documents are viewed inline where practical.** Images render directly via a signed URL (`createSignedUrl` against the private `verification-docs` bucket); PDFs and the text-based workers'-comp exemption declaration open in a new tab via the same signed-URL mechanism when clicked.
8. **Queue shows pending by default, with a history tab.** A "Pending" tab (sorted oldest-first, by `updated_at` — reusing the existing `trg_contractor_updated`-maintained column rather than adding a redundant `submitted_at`) and a "History" tab (verified + rejected, filterable, showing `rejection_reason` for rejected ones) for audit purposes.
9. **Admin reads (queue list + review detail) go through `SECURITY DEFINER` RPCs too, not raw client selects — found during external review, verified against the actual migration before accepting.** `authenticated` (which admins also are, at the grant layer) has an explicit column *allowlist* on `contractor_profiles` (`20260706130100_fix_authenticated_column_grant.sql` — `REVOKE SELECT ON ... FROM authenticated` followed by `GRANT SELECT (id, company_name, ...)`, not a table-level grant), and `rejection_reason`/`license_number`/`license_state`/`phone`/`email` are either absent from that list or were explicitly revoked in the original security fix. Column-level grants and RLS are independent privilege layers — `has_role()` in an RLS policy controls row visibility, not column visibility, so no RLS policy can make a column readable that the role's grant doesn't already include. Two consequences this spec must get right: (a) a raw select on `rejection_reason` errors outright for everyone, including admins, since it's not in the allowlist; (b) simply adding it to the allowlist would work for admins but would *also* let every other signed-in user read every contractor's rejection reason, because the existing `"Contractor public read" USING (true)` policy makes every row visible to `authenticated` regardless of role — same bug class as the original PII leak this codebase already fixed once. The fix mirrors `get_own_contractor_profile()`'s own pattern (a `SECURITY DEFINER` function bypasses the caller's column grants entirely, since it executes with the function's own privileges) — just admin-scoped instead of owner-scoped, and internally `has_role`-checked so it isn't itself a new leak.
10. **The review-detail RPC also exposes `license_number`/`license_state`** (not just `rejection_reason`) — also found during external review: an admin reviewing an uploaded CSLB license certificate needs to see what the contractor *typed* as their license number to cross-check against it, and no admin read path for those columns existed at all (they were revoked from `authenticated` entirely in the original security fix). Scoped narrowly to what the review process needs — `phone`/`email` are deliberately left out; admin contact-info access isn't something this sub-project needs and can be a separate, explicit decision later if it comes up.

## Scope

**In scope:**
- Migration: `contractor_profiles.rejection_reason` column (admin-only-writable — added to `protect_contractor_status_columns`'s protected-column set alongside `verification_status`/`membership_tier`/`featured`).
- Migration: `verification_documents` RLS refinement — split the existing single "owner manages own" policy into a SELECT policy (always allowed for the owner, any status) and a separate INSERT/UPDATE/DELETE policy (owner, only when `contractor_profiles.verification_status <> 'pending'`).
- Migration: `admin_approve_verification(target_contractor_id uuid)` and `admin_reject_verification(target_contractor_id uuid, reason text)` RPCs, both `SECURITY DEFINER`, both self-checking `has_role`, both requiring the target to currently be `pending`.
- Migration: `admin_list_verification_queue(status_filter public.verification_status[])` and `admin_get_verification_detail(target_contractor_id uuid)` RPCs, both `SECURITY DEFINER` and `has_role`-checked, giving admins the column access (`rejection_reason`, `license_number`, `license_state`) their own `authenticated` grant doesn't include (decisions 9–10).
- `src/routes/_admin/route.tsx`: role-gated layout.
- `src/routes/_admin/verification/index.tsx`: queue (Pending / History tabs).
- `src/routes/_admin/verification/$contractorId.tsx`: review detail page — documents (inline preview / signed-URL open), Approve button, Reject button + required-reason textarea.
- Contractor-facing: show `rejection_reason` somewhere on `dashboard/verification.tsx` when `verification_status = 'rejected'` (a one-line addition to the existing status messaging — the page already branches on `verification_status`).

**Out of scope (explicit):**
- The AI first-pass check itself (sub-project 2) — this panel is pure manual review; no AI-extracted fields, no auto-flagging. If sub-project 2 lands later, it's additive (e.g. surfacing extracted license data as a hint on the review page), not a redesign of this panel.
- A nav link to `/admin` (see decision 6) — can be added later as a small follow-up if the admin set grows.
- Content moderation (reviews, profiles) — `docs/FLOWS.md` §11 lists this separately and it's not part of verification.
- Bulk actions (approve/reject multiple at once) — not requested, not needed at current volume.
- Notifying the contractor (email) when their status changes — no email infrastructure decision has been made yet for this project beyond the Day-1 Resend setup, which itself is still a `TODO.md` open item; the contractor sees their new status by visiting `/dashboard`/`/dashboard/verification`, same as today.

## Technical plan

### Migration — schema + RLS refinement + RPCs

```sql
alter table public.contractor_profiles add column rejection_reason text;
```

Extend `protect_contractor_status_columns()` (the existing trigger from `20260706120100_security_fixes.sql`, already refined once in sub-project 1) to also block non-admin changes to `rejection_reason`, on both INSERT and UPDATE, using the same `IS DISTINCT FROM` pattern already used for the other three protected columns. The existing `via_submit_rpc` exception is unaffected — it only ever sets `verification_status`, never `rejection_reason`.

```sql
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

(Postgres RLS requires separate policies per command when the `USING`/`WITH CHECK` predicates differ by command in this way — `FOR INSERT` only supports `WITH CHECK`, `FOR DELETE` only supports `USING`, so this can't stay one `FOR INSERT, UPDATE, DELETE` policy the way the brainstorming summary sketched it; three focused policies is the correct implementation.)

The admin policy on `verification_documents` (`"Admin reads all verification documents"`, SELECT-only, from sub-project 1) is untouched — admins already have the read access this panel needs.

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
  -- real uploaded file — defense in depth on top of submit_for_verification()'s
  -- own required-set check and the no-edit-while-pending RLS (decision 2),
  -- not a substitute for either. Mirrors submit_for_verification()'s exact
  -- required-set logic, but additionally requires a real storage.objects
  -- match (via join, not a bare existence check) — this is what actually
  -- closes gap #1 (garbage/empty file_path), combined in one pass rather
  -- than checking "type present" and "file real" separately.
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

Both RPCs are granted to `authenticated` (not just admins) because Postgres/PostgREST grants can't be conditioned on row data — the internal `has_role` check is what actually restricts them, exactly like `submit_for_verification()`.

**Admin read RPCs** (decisions 9–10 — required because `authenticated`'s column grant on `contractor_profiles` is an explicit allowlist that doesn't include `rejection_reason`/`license_number`/`license_state`, and RLS can't widen a column grant):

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

`admin_list_verification_queue` returns `city_id`, not a resolved city name — the frontend resolves it via the existing shared `useCities()` hook (`src/hooks/use-cities.ts`), the same pattern already used in `contractors.tsx`, `dashboard/index.tsx`, and `contractor.$slug.tsx`, rather than duplicating city-name resolution in SQL. Both tabs call this same function with a different `status_filter` (`['pending']` vs `['verified','rejected']`) — the function always orders oldest-first; the History tab reverses the array client-side for newest-first display rather than needing a second SQL variant.

### Frontend

**`src/routes/_admin/route.tsx`:**
```tsx
export const Route = createFileRoute("/_admin")({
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

**`src/routes/_admin/verification/index.tsx`:** two tabs (shadcn `Tabs`). Pending tab calls `.rpc("admin_list_verification_queue", { status_filter: ["pending"] })`. History tab calls the same RPC with `status_filter: ["verified", "rejected"]` and reverses the returned array client-side for newest-first display, showing `rejection_reason` inline for rejected rows. City names resolved via the shared `useCities()` hook against each row's `city_id`. Each row links to `/admin/verification/$contractorId`.

**`src/routes/_admin/verification/$contractorId.tsx`:** fetches the contractor's review detail via `.rpc("admin_get_verification_detail", { target_contractor_id })` (returns `company_name`, `license_number`, `license_state`, `verification_status`, `rejection_reason` — the columns admins can't reach via a raw select, per decisions 9–10) plus the contractor's active `verification_documents` rows (a plain `.from("verification_documents").select(...)` works here — the existing `"Admin reads all verification documents"` policy from sub-project 1 already permits it, and that table has no column-grant restriction the way `contractor_profiles` does). Displays the typed `license_number`/`license_state` alongside the uploaded CSLB license document for the admin to cross-check. For each of the 6 doc types, if an active row exists: call `supabase.storage.from("verification-docs").createSignedUrl(file_path, 300)` and render an `<img>` for png/jpeg, or a "View document" link (opens the signed URL in a new tab) for pdf/txt. Approve button calls `.rpc("admin_approve_verification", { target_contractor_id })`; on the file-existence exception, surface `error.message` verbatim via toast (it already names the specific missing doc types). Reject button reveals a `Textarea` for the reason, calls `.rpc("admin_reject_verification", { target_contractor_id, reason })`, disabled until the textarea is non-empty (client-side convenience; the RPC enforces it regardless). Both redirect to `/admin/verification` on success.

**`src/routes/_authenticated/dashboard/verification.tsx`:** one addition — when `profile.verification_status === "rejected"`, show `profile.rejection_reason` alongside the existing "resubmit with updated documents" message (the page already fetches the full profile via `get_own_contractor_profile()`, which will include the new column with no query changes needed once regenerated types/casts pick it up — same `(supabase as any)` pattern already in use).

## Testing

- Script-based (anon key only, mirroring sub-project 1's approach):
  - A non-admin cannot call `admin_approve_verification`/`admin_reject_verification` on any contractor (exception raised, no status change) — including on their own profile.
  - A contractor cannot insert/update/delete their own `verification_documents` rows while `verification_status = 'pending'` (RLS blocks it) — this is the direct regression check for gap #2. Confirm they still CAN while `unverified`/`rejected`.
  - `admin_approve_verification`/`admin_reject_verification` both fail cleanly (exception, no-op) when called against a contractor who isn't currently `pending` (e.g. already `verified`, or `unverified`).
  - `admin_reject_verification` fails when `reason` is empty/whitespace-only.
  - `admin_approve_verification`'s hardened check: approve fails naming the specific missing type when a required `doc_type`'s only active row has a `file_path` with no matching `storage.objects` row (the direct regression test for gap #1), AND separately when a required `doc_type` has no active row at all (simulate by deleting/never-inserting one — this is the part the original single-query version couldn't catch, per finding 3a).
  - A non-admin cannot call `admin_list_verification_queue` or `admin_get_verification_detail` (exception raised, no rows returned) — including a contractor trying to read their own `rejection_reason` or another contractor's detail through it.
  - As the admin test account, `admin_list_verification_queue(['pending'])` and `admin_get_verification_detail()` return the expected rows/columns, including `rejection_reason` and `license_number`/`license_state` — confirming the column-grant workaround actually works, not just that it doesn't error.
- Browser: sign in as the existing admin test account (`search-rpc-test-admin@rahul-test-buildconnect.dev`), walk through approving one real pending submission (built by taking a fresh contractor through sub-project 1's full upload flow first) and rejecting another with a reason. Confirm the contractor-facing `/dashboard` and `/dashboard/verification` reflect the new status immediately, and that the rejected contractor sees their reason.
