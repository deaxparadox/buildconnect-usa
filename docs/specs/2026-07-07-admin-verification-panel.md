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

## Scope

**In scope:**
- Migration: `contractor_profiles.rejection_reason` column (admin-only-writable — added to `protect_contractor_status_columns`'s protected-column set alongside `verification_status`/`membership_tier`/`featured`).
- Migration: `verification_documents` RLS refinement — split the existing single "owner manages own" policy into a SELECT policy (always allowed for the owner, any status) and a separate INSERT/UPDATE/DELETE policy (owner, only when `contractor_profiles.verification_status <> 'pending'`).
- Migration: `admin_approve_verification(target_contractor_id uuid)` and `admin_reject_verification(target_contractor_id uuid, reason text)` RPCs, both `SECURITY DEFINER`, both self-checking `has_role`, both requiring the target to currently be `pending`.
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
  missing text[];
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'only an admin can approve a verification';
  end if;

  select array_agg(vd.doc_type) into missing
  from public.verification_documents vd
  where vd.contractor_id = target_contractor_id
    and vd.superseded_at is null
    and vd.doc_type in ('cslb_license','qualifying_person_id','contractor_bond','workers_comp','workers_comp_exemption')
    and not exists (
      select 1 from storage.objects so
      where so.bucket_id = 'verification-docs' and so.name = vd.file_path
    );

  if missing is not null and array_length(missing, 1) > 0 then
    raise exception 'cannot approve — missing storage object for: %', array_to_string(missing, ', ');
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

**`src/routes/_admin/verification/index.tsx`:** two tabs (shadcn `Tabs`). Pending tab queries `contractor_profiles` where `verification_status = 'pending'` ordered by `updated_at asc` (admin RLS policy already permits this read — no RPC needed). History tab queries `verification_status in ('verified','rejected')` ordered by `updated_at desc`, showing `rejection_reason` inline for rejected rows. Each row links to `/admin/verification/$contractorId`.

**`src/routes/_admin/verification/$contractorId.tsx`:** fetches the contractor's profile + active `verification_documents` rows (admin RLS already permits both). For each of the 6 doc types, if an active row exists: call `supabase.storage.from("verification-docs").createSignedUrl(file_path, 300)` and render an `<img>` for png/jpeg, or a "View document" link (opens the signed URL in a new tab) for pdf/txt. Approve button calls `.rpc("admin_approve_verification", { target_contractor_id })`; on the file-existence exception, surface `error.message` verbatim via toast (it already names the specific missing doc types). Reject button reveals a `Textarea` for the reason, calls `.rpc("admin_reject_verification", { target_contractor_id, reason })`, disabled until the textarea is non-empty (client-side convenience; the RPC enforces it regardless). Both redirect to `/admin/verification` on success.

**`src/routes/_authenticated/dashboard/verification.tsx`:** one addition — when `profile.verification_status === "rejected"`, show `profile.rejection_reason` alongside the existing "resubmit with updated documents" message (the page already fetches the full profile via `get_own_contractor_profile()`, which will include the new column with no query changes needed once regenerated types/casts pick it up — same `(supabase as any)` pattern already in use).

## Testing

- Script-based (anon key only, mirroring sub-project 1's approach):
  - A non-admin cannot call `admin_approve_verification`/`admin_reject_verification` on any contractor (exception raised, no status change) — including on their own profile.
  - A contractor cannot insert/update/delete their own `verification_documents` rows while `verification_status = 'pending'` (RLS blocks it) — this is the direct regression check for gap #2. Confirm they still CAN while `unverified`/`rejected`.
  - `admin_approve_verification` raises a clear exception naming the doc type when a required `verification_documents` row's `file_path` has no matching `storage.objects` row (simulate by inserting a row with a `file_path` that was never actually uploaded) — this is the direct regression check for gap #1.
  - `admin_approve_verification`/`admin_reject_verification` both fail cleanly (exception, no-op) when called against a contractor who isn't currently `pending` (e.g. already `verified`, or `unverified`).
  - `admin_reject_verification` fails when `reason` is empty/whitespace-only.
- Browser: sign in as the existing admin test account (`search-rpc-test-admin@rahul-test-buildconnect.dev`), walk through approving one real pending submission (built by taking a fresh contractor through sub-project 1's full upload flow first) and rejecting another with a reason. Confirm the contractor-facing `/dashboard` and `/dashboard/verification` reflect the new status immediately, and that the rejected contractor sees their reason.
