# Spec — Verification document upload (sub-project 1 of 3: upload → AI check → admin panel)

**Branch:** `feature/verification-documents` (base: `master`).
**Date:** 2026-07-07
**Refs:** `docs/V1-DECISIONS-AND-SCOPE.md` (Week 1: verification), `docs/TODO.md`, `docs/FLOWS.md` §5/§11 (nothing in verification exists yet), `CLAUDE.md` non-negotiable rule 7.

## Context

Verification is the platform's core trust mechanism: contractors upload state-required license documents + ID, an AI does a first-pass check, an admin confirms, and only then is the Verified badge granted. Per `docs/FLOWS.md`, none of this exists — no table, no upload UI, no admin UI of any kind. This is too large for one spec; it decomposes into three sequential sub-projects (confirmed with the user):

1. **This spec — document upload** (contractor-facing): schema + storage + upload UI + submit-for-review action.
2. AI first-pass check (a future spec): Edge Function reading uploaded docs, extracting license #/name/expiry, optional California CSLB cross-check (unconfirmed feasibility — flagged in `V1-DECISIONS-AND-SCOPE.md` as a "look into" item, not a settled requirement).
3. Admin panel (a future spec): the first admin UI in the app — review queue, approve/reject, which is what actually sets `verification_status` to `verified`/`rejected`.

## Decisions confirmed during brainstorming

1. **Structured, tunable document list — not 2 fixed fields, not free-form.** `verification_documents` is `doc_type` + many rows per contractor (one row per uploaded document), so adding/removing/optional-ing a document type later is a config change, not a migration or backfill. `doc_type` is a `text` column validated at the app level against a small constant list — not a Postgres enum (enum values are easy to add but awkward to rename/remove; text avoids that friction entirely) and not hardcoded columns on `contractor_profiles` (the mistake that would make a 2-doc → fuller-set change painful later).
2. **Initial CA document list** (tunable — flag the final list to Atul/Melvin for confirmation, don't block on it):
   - Required: CSLB license, qualifying-person government ID, contractor's bond certificate, workers' comp certificate.
   - **Workers' comp has an exemption path**, not a flat requirement — verified against current CSLB rules (not assumed): universal workers' comp for all CA contractors was pushed to 2028 (SB 1455); today it's required only for contractors with employees, or for specific high-risk trades (C-8 Concrete, C-20 HVAC, C-22 Asbestos, C-39 Roofing, C-61/D-49 Tree Service) regardless of employee count. A contractor with no employees and no high-risk trade legitimately has nothing to upload here — the UI must accept a "no employees" declaration instead of forcing a document that may not exist.
   - Optional: general liability certificate, local business license (neither is a CSLB state requirement — supplementary trust signals only).
3. **Resubmission keeps history.** Each upload is a new row; replacing a document sets the previous row's `superseded_at` rather than deleting it — audit trail survives disputes, costs nothing extra.
4. **Dedicated page, not a dashboard subsection.** Reversed from an earlier answer after reconsidering as product owner + engineer: verification has its own state machine, will show admin feedback/resubmission history later, and deserves visibility as its own destination — not buried at the bottom of an already-long profile-editing form. Also keeps `dashboard.tsx`'s file size and concerns (profile editing) separate from this workflow's.
5. **Route structure follows this repo's documented convention** (`src/routes/README.md`: folder-based nesting, e.g. `users/$id.tsx`) — `dashboard.tsx` moves to `dashboard/index.tsx` (same component, relocated, no behavior change), new `dashboard/verification.tsx` added alongside it.
6. **Owner self-transition to `pending` is a narrow, deliberate exception to the existing status-protection trigger.** `protect_contractor_status_columns` (from the earlier security fix) currently blocks an owner from changing `verification_status` under any circumstance. Requesting review is a legitimate, safe self-service action — fundamentally different from claiming `verified` — so the trigger is refined to allow exactly one owner-initiated transition (`unverified`/`rejected` → `pending`, via a dedicated RPC, never a raw client update), while continuing to block `verified`, `rejected`, `featured`, and `membership_tier` from the owner entirely, in both directions.

## Scope

**In scope:**
- `verification_documents` table (RLS: owner CRUD on their own rows, admin all — mirrors the existing `verification-docs` storage bucket's policy shape, which already exists and needs no changes).
- `submit_for_verification()` `SECURITY DEFINER` RPC: checks all required doc types have an active (non-superseded) row (or a valid workers'-comp exemption), then transitions `contractor_profiles.verification_status` from `unverified`/`rejected` to `pending`. Raises a clear error naming missing doc types if the check fails — no silent no-op.
- Refinement to `protect_contractor_status_columns` to permit exactly that one owner-initiated transition path (see decision 6), via a session-local marker the RPC sets before performing the update, so the trigger can distinguish "the sanctioned RPC did this" from "the owner tried to UPDATE the column directly" (raw client updates to `verification_status` remain fully blocked for owners, including to `pending` — only the RPC's internal update is exempted).
- `dashboard.tsx` → `dashboard/index.tsx` move (no behavior change) + new verification status card linking to the new page.
- `dashboard/verification.tsx`: 6 upload slots (4 required incl. the workers'-comp exemption toggle, 2 optional), per-slot status, "Submit for Review" button.
- Storage: uploads to the existing `verification-docs` bucket at `${user_id}/${doc_type}/${timestamp}-${filename}` — no bucket/policy changes needed, already correctly scoped from the earlier eject/security work.

**Out of scope (explicit):**
- The AI first-pass check itself (sub-project 2) — no AI-result columns added to `verification_documents` in this spec; they get added when that sub-project actually needs them, not speculatively now.
- The admin review panel (sub-project 3) — nothing in this spec can actually move a contractor to `verified`/`rejected`; that requires the admin UI/action, built next.
- California CSLB API cross-check — unconfirmed feasibility, not part of this or the immediately-following AI sub-project's committed scope.
- Changing the final required-document list — the list above is a sensible, verified-against-real-CSLB-rules default, explicitly flagged for Atul/Melvin to refine after seeing it; the schema is built so that refinement is cheap.

## Technical plan

### Migration 1 — `verification_documents` table + bucket MIME type

The `verification-docs` bucket's `allowed_mime_types` (from `20260706120000_storage_buckets.sql`) is `['application/pdf','image/png','image/jpeg']` — no `text/plain`, so the generated workers'-comp exemption declaration (see Frontend section below) would be rejected on upload. Widen it:
```sql
update storage.buckets
set allowed_mime_types = array['application/pdf','image/png','image/jpeg','text/plain']
where id = 'verification-docs';
```

```sql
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
`doc_type` validated at the app level against a constant list (not a DB enum/lookup table, per decision 1) — implementation detail for the app code: `['cslb_license', 'qualifying_person_id', 'contractor_bond', 'workers_comp', 'workers_comp_exemption', 'general_liability', 'business_license']`.

### Migration 2 — status-protection trigger refinement + submission RPC
```sql
-- Session-local marker so the trigger can tell "the sanctioned RPC did this
-- transition" apart from "the owner tried to UPDATE verification_status
-- directly." Set and cleared entirely within the RPC's own transaction.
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

### Frontend
- Move `src/routes/_authenticated/dashboard.tsx` → `src/routes/_authenticated/dashboard/index.tsx` (file move, no logic change), add a verification status card reading `contractor_profiles.verification_status` (already fetched by the existing `get_own_contractor_profile()` RPC) with a link to `/dashboard/verification`.
- New `src/routes/_authenticated/dashboard/verification.tsx`: fetches the contractor's `verification_documents` rows (`select("*").eq("contractor_id", ...).is("superseded_at", null)`), renders the 6 slots, handles upload (storage + insert row, marking any prior active row for that `doc_type` as superseded in the same action), and the "Submit for Review" button calling `submit_for_verification()`.
- **Workers'-comp exemption, resolved during spec self-review:** the schema only has `file_path` (no separate text/declaration column, kept uniform deliberately rather than branching the table's shape for one edge case). The "I have no employees" toggle generates a small text declaration client-side ("I declare I have no employees and am exempt from workers' compensation insurance under California law. — {company_name}, {date}"), uploads it as a `.txt` file through the exact same storage path as any other document, and inserts a `verification_documents` row with `doc_type = 'workers_comp_exemption'` — no schema branching, no nullable columns.

## Testing
- Script-based: owner can upload/replace their own documents; cannot read/write another user's `verification_documents` rows; admin can read all; `submit_for_verification()` correctly blocks with a named list of missing docs, correctly transitions when complete (including via the workers'-comp exemption path), and a direct client `UPDATE contractor_profiles SET verification_status = 'pending'` (bypassing the RPC) is still blocked for a non-admin owner — the trigger refinement must not have accidentally widened the hole back open.
- Browser: sign in as a test contractor, upload each doc type (including the exemption toggle), confirm the dashboard status card and the verification page's per-slot status update correctly, confirm Submit is disabled until required slots are filled and succeeds once they are.
