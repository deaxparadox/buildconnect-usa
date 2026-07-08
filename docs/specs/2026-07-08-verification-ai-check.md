# Spec — AI first-pass document check (sub-project 2 of 3)

**Branch:** `feature/verification-ai-check` (base: `master`)
**Date:** 2026-07-08
**Refs:** `docs/V1-DECISIONS-AND-SCOPE.md` (Melvin: "AI to do the checking, or AI + team ('both')"), `docs/TODO.md`, `docs/FLOWS.md` §5, `docs/specs/2026-07-07-verification-documents.md` (sub-project 1), `docs/specs/2026-07-07-admin-verification-panel.md` (sub-project 3, already shipped), `CLAUDE.md` non-negotiable rule 7.

## Context

Melvin's original ask was "AI first-pass check + admin confirm — both." Sub-project 1 (document upload) and sub-project 3 (admin review panel) are both shipped — a contractor can upload documents, submit, and an admin can manually approve/reject. This spec is the missing piece: an automated first-pass that reads each uploaded document and surfaces extracted fields + a small set of automatable mismatch flags to the admin, before they decide. Per `docs/specs/2026-07-07-admin-verification-panel.md`'s own out-of-scope section, this is explicitly additive — it does not change the approve/reject RPCs, the required-document check, or the admin's authority to decide. **Correctness never depends on the AI; it is a hint, never an auto-approver or auto-blocker.**

## Decisions confirmed during brainstorming

1. **Vision-capable LLM, not a local OCR pipeline.** Gemini 2.5 Flash (verified current model id, supports native PDF + image input, structured JSON output via `response_schema`) reads each document directly and returns structured fields in one API call. Verified against official Google AI docs, not assumed from memory — pricing (~$0.30/M input, $2.50/M output as of this writing) and Deno-compatibility (raw REST via `fetch`, no official Deno SDK) confirmed. `gemini-2.5-flash-lite` exists as a cheaper fallback if accuracy holds up at volume, not the V1 choice.
2. **Server-triggered via a Database Webhook, not client-orchestrated.** A Postgres trigger on `contractor_profiles`, scoped narrowly (see decision 3), calls a new Edge Function through Supabase's Database Webhooks feature (a documented `pg_net`-based wrapper) when a submission enters `pending`. This fires regardless of whether the contractor's browser stays open, and touches zero already-shipped code (`submit_for_verification()` is completely untouched). Client-orchestration (calling the Edge Function from the browser right after submit) was rejected — a closed tab would silently mean the AI check never runs.
3. **Trigger condition is scoped to the actual transition, not merely "is pending."** `AFTER UPDATE OF verification_status ... FOR EACH ROW WHEN (old.verification_status IS DISTINCT FROM new.verification_status AND new.verification_status = 'pending')`. A looser condition (just checking the new value) would re-fire — and re-spend on Gemini — on every unrelated profile edit a contractor makes while still `pending` (e.g. editing `company_name`, which the existing trigger still permits).
4. **The Edge Function authenticates its caller with a shared secret, not default JWT verification.** Supabase Edge Functions' default `verify_jwt` only checks that a request carries *some* valid Supabase-issued JWT — the public anon/publishable key satisfies this trivially, so default verification alone would let any client directly invoke a function that reads private documents and spends on a paid API. The Database Webhook sends a custom header (`X-Webhook-Secret` — not `Authorization`, which has a known Supabase dashboard bug where that specific header name fails to persist) carrying a secret set via `supabase secrets set`; the function rejects any request missing or mismatching it, before doing any work.
5. **`pg_net` has no automatic retry — designed for accordingly, not treated as fully reliable.** Verified against current `pg_net` docs/changelog (no retry feature in any release through the latest). A cold Edge Function start, a Gemini timeout, or a 5xx means the webhook call is dropped silently with no automatic recovery. Mitigation: an explicit `status` column (`queued`/`running`/`done`/`failed`) on the results, and a **manual "Re-run AI check" button** on the admin review page that re-invokes the same Edge Function directly. This is the cheap middle ground — full `pg_cron` polling (considered and rejected as Approach C during brainstorming) is unjustified complexity at V1's expected volume.
6. **AI results live in a separate table with no grant to `authenticated`/`anon` at all — not as columns on `verification_documents`.** This was the single most important correction from external review, independently verified against the actual migrations before accepting: `verification_documents` has a **table-level** `GRANT SELECT, INSERT, UPDATE, DELETE ... TO authenticated` (from its original migration) — unlike `contractor_profiles`, which was narrowed to a column allowlist specifically for the PII fix. Adding AI-result columns directly to `verification_documents` would make them owner-readable (the RLS "owner reads own rows" policy plus the table-level grant means a contractor could read the exact fraud-detection flags about their own submission — leaking the check's internals to the person being screened) and, combined with decision 5's silent-failure risk, owner-*forgeable*: a contractor can legitimately `INSERT`/`UPDATE` their own `verification_documents` rows while `unverified`/`rejected` (that's the upload flow), so if AI columns lived there, they could pre-write fake "AI passed, no flags" data before ever submitting — and if the real check then silently fails to run (decision 5), the forged data is what the admin sees. A separate `verification_document_ai_results` table with **no grant to `authenticated`/`anon` whatsoever** (service-role writes only, admin reads only via a `SECURITY DEFINER` RPC) closes this at the same root as every other admin-only surface already built in this feature — the contractor cannot read or write it under any circumstance, not merely "shouldn't."
7. **File ownership is verified before the AI ever reads a file.** Carried over from the admin-panel final review: `verification_documents.file_path` is free text with no DB-level constraint tying it to the uploading contractor's own storage folder. The Edge Function checks that each `file_path` starts with `${contractor's own user_id}/` before downloading/sending it to Gemini — skipping (and flagging, not silently ignoring) any row that fails this check, rather than trusting "a row exists" as proof of ownership.
8. **Only automatable, genuinely comparable signals get auto-flagged — everything else is informational.** There is no stored "qualifying person's name" field to compare an extracted ID name against, so extracted names are displayed for the admin's own visual comparison, not auto-flagged. Three things ARE auto-flaggable because a real comparison exists: (a) **document-type mismatch** — Gemini's own classification of what it's looking at vs. the `doc_type` slot the contractor uploaded it into; (b) **license-number mismatch** — extracted license # on the `cslb_license` doc vs. the contractor's typed `license_number`; (c) **expired** — extracted expiry date is in the past, for any document that has one.
9. **Failure is always visible, never silent.** Every document gets a result row with an explicit `status`. A Gemini API error, a download failure, or a failed ownership check all produce `status = 'failed'` with a stored error message — never a row that's silently missing or stuck showing as if nothing happened. One residual failure mode: if the Edge Function itself is killed or the connection drops mid-run (rare, but possible), a document can be left with no result row at all rather than an explicit `failed` one — the admin page's "AI check in progress…" state (with its "Re-run AI check" button) is the intended recovery for exactly this case, not a gap to close separately.
10. **The license-number comparison normalizes both sides before flagging a mismatch.** Raw string comparison would false-positive constantly on cosmetically-different-but-identical inputs (`"CSLB #1234567"` vs `"1234567"`), training the admin to ignore the flag entirely — trim, strip non-alphanumeric characters, and uppercase both the extracted and typed values first. If the contractor never typed a `license_number`, don't flag — there's nothing to compare.

## Scope

**In scope:**
- Migration: `verification_document_ai_results` table (FK to `verification_documents(id)` on delete cascade; `status`, `extracted` jsonb, `flags` text[], `model`, `error_message`, `checked_at`) — RLS enabled, no grant to `authenticated`/`anon`, service-role has full access.
- Migration: `admin_get_verification_detail()` extended to also return each document's latest AI result (still one RPC call, still `has_role`-gated — no new read surface added).
- Migration: trigger on `contractor_profiles` (scoped per decision 3) + Database Webhook configuration calling the new Edge Function, with the shared-secret header.
- New Edge Function `supabase/functions/verify-documents-ai/` (Deno) — this is the first Edge Function in the app. Validates the shared secret, fetches active `verification_documents` for the triggering contractor, verifies file ownership (decision 7), downloads each file, calls Gemini 2.5 Flash per document, computes the three auto-flags (decision 8), writes results.
- Frontend: `src/routes/admin/verification/$contractorId.tsx` gets a small AI-results panel per document (extracted fields, flags in red, loading/failed/re-run states) and a "Re-run AI check" action that re-invokes the Edge Function directly (authenticated as the admin, not via the webhook secret path — a second, admin-authenticated invocation path into the same function).
- Secrets: `GEMINI_API_KEY` and `WEBHOOK_SHARED_SECRET`, set via `supabase secrets set` by the user, never typed into an agent session.

**Out of scope (explicit):**
- Any change to `submit_for_verification()`, `admin_approve_verification()`, or `admin_reject_verification()` — this sub-project adds a hint, it does not gate any existing decision.
- California CSLB public-data cross-check (verifying the license number is real/active against the state's own records) — flagged in `V1-DECISIONS-AND-SCOPE.md` as unconfirmed feasibility, a real "is this a genuine license" authority signal beyond what a vision-LLM read alone can provide, and a natural fast-follow once this ships, not part of this spec.
- Cross-checking extracted ID-document names against anything — no stored field exists to compare against (decision 8).
- `pg_cron`-based polling/reconciliation — the manual re-run button (decision 5) is the chosen mitigation for now.
- Any UI change for the contractor — they never see AI results, by design (decision 6).

## Technical plan

### Migration 1 — `verification_document_ai_results` table

```sql
create table public.verification_document_ai_results (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.verification_documents(id) on delete cascade,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  extracted jsonb,
  flags text[] not null default array[]::text[],
  model text,
  error_message text,
  checked_at timestamptz,
  created_at timestamptz not null default now()
);
create index idx_ai_results_document on public.verification_document_ai_results(document_id);

-- Deliberately NO grant to anon/authenticated at all -- service_role
-- writes it (the Edge Function), admin reads it only via
-- admin_get_verification_detail (SECURITY DEFINER, has_role-gated).
grant all on public.verification_document_ai_results to service_role;
alter table public.verification_document_ai_results enable row level security;
-- No policies needed: no non-service role has any grant to evaluate policies against.
```

### Migration 2 — Trigger + Database Webhook

```sql
create or replace function public.notify_verification_ai_check()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  perform net.http_post(
    -- The URL itself isn't sensitive (derivable from the public project ref) --
    -- fine to commit. Only the secret is pulled dynamically, never committed.
    url := 'https://vvrctvncvwpuxvsehkqq.supabase.co/functions/v1/verify-documents-ai',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Webhook-Secret', current_setting('app.settings.ai_check_webhook_secret', true)
    ),
    body := jsonb_build_object('contractor_id', new.id)
  );
  return new;
end; $$;

drop trigger if exists trg_verification_ai_check on public.contractor_profiles;
create trigger trg_verification_ai_check
after update of verification_status on public.contractor_profiles
for each row
when (old.verification_status is distinct from new.verification_status
      and new.verification_status = 'pending')
execute function public.notify_verification_ai_check();
```

`app.settings.ai_check_webhook_secret` is set once via a project-level Postgres setting (`ALTER DATABASE postgres SET app.settings.ai_check_webhook_secret = '...'`, run by the user directly against the database, alongside the Edge Function secrets in the next step) — never committed into this migration file, avoiding the plaintext-secret-in-migration pitfall flagged during verification. The value must match the `WEBHOOK_SHARED_SECRET` Edge Function secret exactly. **This setting must never be echoed back through any RPC, view, or debug endpoint** — `current_setting()` is readable by any role capable of evaluating it, so nothing in this or any future migration should ever `select current_setting('app.settings.ai_check_webhook_secret')` and return it to a caller. No such exposure exists today; this is a standing constraint on everything built after this point, not a fix to something currently broken.

### Migration 3 — Extend `admin_get_verification_detail()`

Since this changes the function's return signature, it requires `drop function` + `create` (Postgres does not allow `create or replace` to change a `returns table` shape) — confirmed during the whole-branch review of the prior sub-project as a known cost of this RPC pattern, not a surprise.

```sql
drop function if exists public.admin_get_verification_detail(uuid);

create function public.admin_get_verification_detail(target_contractor_id uuid)
returns table (
  id uuid, company_name text, license_number text, license_state text,
  verification_status public.verification_status, rejection_reason text,
  ai_results jsonb
)
language plpgsql security definer set search_path=public stable as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'only an admin can view verification review details';
  end if;
  return query
  select
    cp.id, cp.company_name, cp.license_number, cp.license_state,
    cp.verification_status, cp.rejection_reason,
    (
      select jsonb_object_agg(vd.doc_type, jsonb_build_object(
        'status', ar.status, 'extracted', ar.extracted, 'flags', ar.flags,
        'error_message', ar.error_message, 'checked_at', ar.checked_at
      ))
      from public.verification_documents vd
      left join lateral (
        select * from public.verification_document_ai_results
        where document_id = vd.id order by created_at desc limit 1
      ) ar on true
      where vd.contractor_id = cp.id and vd.superseded_at is null
      -- Assumes at most one active (superseded_at is null) row per doc_type,
      -- per the upload flow's supersede-then-insert sequence. That sequence
      -- has a known, already-accepted non-atomic race from sub-project 1's
      -- review (two rapid replace-uploads to the same slot before the first
      -- one's cache invalidation lands can leave two active rows briefly,
      -- self-healing on next fetch) -- jsonb_object_agg would silently keep
      -- only one of the two colliding doc_type keys in that narrow window.
      -- Not a new bug this sub-project introduces; inherited and accepted.
    ) as ai_results
  from public.contractor_profiles cp
  where cp.id = target_contractor_id;
end; $$;

revoke execute on function public.admin_get_verification_detail(uuid) from public, anon;
grant execute on function public.admin_get_verification_detail(uuid) to authenticated;
```

### Edge Function — `supabase/functions/verify-documents-ai/index.ts`

Deployed with `--no-verify-jwt` — the webhook trigger's `pg_net` call carries no Supabase user JWT at all (only the custom secret header), so Supabase's platform-level default JWT check would reject it outright before the function's own code ever ran. Auth is instead handled explicitly as step 1:

1. **Auth check — unambiguous, no fallthrough between branches.** If `X-Webhook-Secret` header is present: compare against `Deno.env.get("WEBHOOK_SHARED_SECRET")`. A match proceeds; **a present-but-wrong secret returns 401 immediately — it does NOT fall through to checking `Authorization`, even if one is also present.** Only when `X-Webhook-Secret` is entirely absent does the function check for `Authorization: Bearer <token>` (the admin's "Re-run AI check" path — `supabase.functions.invoke()` attaches the signed-in admin's session token automatically): validate the token via a Supabase client's `auth.getUser(token)`, then check `has_role(user.id, 'admin')` — proceed only if both succeed. Any other combination returns 401 before touching the database or Gemini.
2. Read `contractor_id` from the request body.
3. Using a service-role Supabase client, fetch active (`superseded_at is null`) `verification_documents` rows for that contractor.
4. For each document: verify `file_path` starts with `${contractor's user_id}/` (fetched from `contractor_profiles.user_id` for that contractor) — on failure, insert a `failed` result row with `error_message = 'file_path does not match contractor's own storage folder'` and skip to the next document, don't attempt to read the file.
5. Download the file from the `verification-docs` bucket (service-role bypasses RLS).
6. Call Gemini 2.5 Flash (`POST https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent`, `x-goog-api-key` header from `Deno.env.get("GEMINI_API_KEY")`) with the file content (base64 inline or File API per size) and a `response_schema` requesting `{ doc_type_guess: string, extracted_fields: object, expiry_date: string | null }`. Run steps 4-8 concurrently across documents (`Promise.all`), each document's success/failure independent of the others — verified this isn't needed for Edge Function timeout safety (Supabase's current limits are 150s wall-clock / 2s CPU-time on the free tier, and network-wait time doesn't count against the CPU budget, so even 6 fully sequential ~2-8s calls fit comfortably), but concurrency still gives lower latency and means one slow/failing document doesn't delay the others' results.
7. Compute flags: `doc_type_mismatch` if `doc_type_guess` doesn't match the row's actual `doc_type`; `expired` if `expiry_date` is in the past; `license_number_mismatch` if this is the `cslb_license` doc **and** `contractor_profiles.license_number` is non-null/non-empty — **both sides normalized before comparing** (trim whitespace, strip all non-alphanumeric characters, uppercase) so cosmetic differences like `"CSLB #1234567"` vs `"1234567"` vs `" 1234567 "` don't produce false-positive mismatches on a real match. If the contractor never typed a `license_number` at all, don't flag anything — there's nothing to compare against — and surface the extracted number as informational only (same treatment as the name-extraction case in decision 8).
8. Insert a result row with `status = 'done'`, the extracted data, flags, `model = 'gemini-2.5-flash'`, `checked_at = now()`. On any exception in steps 5-7, insert `status = 'failed'` with the caught error message instead — never leave a row at `queued`/`running` past the function's own execution. A re-run (via the admin's button, or a webhook retry in the future) always **inserts a new row** rather than updating one in place — matching `verification_documents`' own supersede-not-delete pattern, this keeps a full audit trail of every check attempt. Migration 3's query already selects only the most recent row per document, so the admin only ever sees the latest result without needing any cleanup of older ones.

### Frontend — `src/routes/admin/verification/$contractorId.tsx`

`admin_get_verification_detail()`'s response now includes `ai_results` (keyed by `doc_type`). For each `DocumentRow`, render a small panel below the existing document preview:
- `status: 'done'` — extracted fields in a compact list, any flags rendered in red with a warning icon, nothing else.
- `status: 'failed'` — "AI check failed: {error_message}" plus a "Re-run AI check" button.
- No result row exists yet (webhook hasn't fired/completed) — "AI check in progress…" plus the same "Re-run AI check" button, so an impatient admin isn't stuck waiting.
- The Approve/Reject buttons and their existing behavior are completely unchanged — an admin can approve or reject regardless of AI status, exactly as today.

## Testing

- Script-based (anon key only): a non-admin cannot read `verification_document_ai_results` under any circumstance (no grant exists — confirm the query itself is rejected, not merely empty). A contractor cannot see AI results through `get_own_contractor_profile()` or any other existing owner-facing call (confirm the column/table truly never appears in any owner-accessible response). The webhook Edge Function rejects a request with a missing or wrong `X-Webhook-Secret` with 401, before any DB read occurs (verify via a direct `fetch` to the function URL). The Edge Function correctly skips (and flags as failed) a `verification_documents` row whose `file_path` doesn't start with the contractor's own `user_id` — simulate by inserting such a row directly (as that owner, which their own RLS permits) and confirming the function marks it `failed` rather than reading it.
- Manual/environment-dependent (requires a real Gemini key, run once the user confirms secrets are set): submit a real contractor through the full upload flow with a clearly-mismatched license number on purpose, confirm the trigger fires, the Edge Function runs, and the admin review page shows the `license_number_mismatch` flag. Submit a second contractor whose typed `license_number` matches the document but differs only cosmetically (e.g. typed `"CSLB 1234567"`, document reads `"1234567"`) — confirm this does NOT flag, proving the normalization actually works rather than just being described. Submit a third contractor with fully matching data and no cosmetic differences, confirm a clean "no flags" result. Submit a fourth with no `license_number` typed at all, confirm no flag fires and the extracted number shows as informational only. Test the "Re-run AI check" button after temporarily breaking the Gemini key (confirm a visible `failed` status, not a silent hang), then restoring it and confirming re-run succeeds.
- Browser: full admin walkthrough — a submission with flags shows them clearly, a clean submission shows extracted-but-unflagged data, approving/rejecting both work identically regardless of AI status, and the contractor never sees any AI-related content anywhere in their own account.
