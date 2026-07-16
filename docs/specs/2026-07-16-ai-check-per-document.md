# AI Check Per-Document Invocation — Design Spec

**Branch:** `feature/ai-check-per-document` (base: `master`)

## Problem

`verify-documents-ai` (the Edge Function that runs Gemini's first-pass check on a contractor's uploaded verification documents) processes **all** of a contractor's documents inside a single HTTP invocation. Supabase Edge Functions cap every invocation at:

- **256MB memory**
- **2 seconds of CPU time** (synchronous computation only — `await`/network wait time is excluded)

Both budgets are shared across however many documents happen to be in that one request. This has now failed in two distinct ways against a real contractor's real submission ("Mel's Builders and Design inc.", 6 documents):

1. **Memory (already fixed, `ea53bdd`, 2026-07-16):** the original code processed all 6 documents concurrently (`Promise.all`), each holding the full file bytes + a base64 copy + a JSON request body in memory at once. Confirmed via live Edge Function logs: `Memory limit exceeded` at ~270MB. Fixed by switching to sequential processing.
2. **CPU time (this spec):** sequential processing fixed peak memory, but total *synchronous* CPU work (base64-encoding each file, `JSON.stringify`-ing each Gemini request body) is unchanged regardless of concurrency — it still sums across all 6 documents inside one invocation. On a real re-run against Mel's submission this hit Supabase's 2-second CPU cap and the function was killed mid-request (`546 WORKER_RESOURCE_LIMIT`), confirmed against [Supabase's own troubleshooting docs](https://supabase.com/docs/guides/troubleshooting/edge-function-546-error-response) and [resource limits docs](https://supabase.com/docs/guides/functions/limits) fetched live during this investigation.

Neither budget can be raised (they're fixed platform limits, confirmed live, not something Supabase's dashboard lets you configure per-function). Any fix that keeps N documents inside one invocation just moves the ceiling to a slightly higher document count or file size — it doesn't remove the structural mismatch.

## Root Cause

The unit of work Supabase actually bounds (one Edge Function invocation) does not match the unit of work this feature processes (all of a contractor's documents at once). Every document submitted adds to the same shared, fixed budget.

## Goal

Make each document's AI check its own independent Edge Function invocation, so CPU/memory usage per invocation stays constant regardless of how many documents a contractor submits or how large any single file is.

## Non-Goals

- No change to the dual-auth model (webhook secret / admin JWT) — unchanged.
- No change to `verification_document_ai_results`' schema or `admin_get_verification_detail` — both already key everything off `document_id`, not `contractor_id`, so nothing there needs to change.
- No data migration or backfill of existing (partial/failed) result rows — the redesign is self-healing: an admin re-running AI check on whichever specific documents still show "in progress" will pick up correctly under the new per-document contract.
- No new "re-run all documents at once" UI — the current UI already renders one "Re-run AI check" button per document row; this spec makes that button do what it already visually implies (rerun *that* document), not new functionality.

## Design

### 1. Trigger: `notify_verification_ai_check()`

Currently fires once per contractor-verification-submission with `{contractor_id}` in the webhook body. Changes to loop over that contractor's non-superseded documents and fire one `net.http_post` per document with `{document_id}` instead.

```sql
create or replace function public.notify_verification_ai_check()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  webhook_secret text;
  doc record;
begin
  begin
    select decrypted_secret into webhook_secret
    from vault.decrypted_secrets
    where name = 'ai_check_webhook_secret'
    limit 1;

    for doc in
      select id from public.verification_documents
      where contractor_id = new.id and superseded_at is null
    loop
      perform net.http_post(
        url := 'https://vvrctvncvwpuxvsehkqq.supabase.co/functions/v1/verify-documents-ai',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'X-Webhook-Secret', webhook_secret
        ),
        body := jsonb_build_object('document_id', doc.id)
      );
    end loop;
  exception when others then
    -- Unchanged from the existing convention: this notification is a
    -- best-effort side effect for an optional AI hint -- it must NEVER be
    -- able to block or roll back the actual verification submission. One
    -- bad iteration must not be able to throw and skip the rest, and a
    -- total failure (missing extension, network issue, anything) is
    -- logged and swallowed, never propagated.
    raise warning 'notify_verification_ai_check failed (non-fatal): %', SQLERRM;
  end;
  return new;
end; $$;
```

The trigger definition itself (fires `after update of verification_status ... when (... new.verification_status = 'pending')`) is unchanged — only the function body changes. `CREATE OR REPLACE FUNCTION` is sufficient here (unlike the RPC below) because a trigger function's signature (`returns trigger`) never changes.

### 2. Edge Function: `verify-documents-ai/index.ts`

Contract changes from `{contractor_id}` to `{document_id}`. The handler:

1. Auth check — **unchanged** (`checkAuth()`, webhook secret or admin JWT, no fallthrough).
2. Parse `document_id` from the request body (400 if missing, same pattern as the current `contractor_id` check).
3. Fetch the document: `select id, doc_type, file_path, contractor_id from verification_documents where id = document_id` (404 if not found).
4. Fetch the owning profile: `select user_id, license_number from contractor_profiles where id = <document's contractor_id>` (404 if not found).
5. Run the existing per-document logic (ownership check → download → base64 → Gemini → flags → result write) exactly as today's `processDocument()` does — this function body is reused essentially unchanged, just called once instead of via `Promise.all`/a loop.
6. Response: `{ ok: true, document_id }` (200) instead of today's `{ ok: true, processed: N }`.

There is no longer a `documents` array or a loop inside the handler — one request, one document, one result row written (success or `failed`), matching the "failure is always visible, never silent" principle from the original spec.

### 3. Frontend: `src/routes/admin/verification/$contractorId.tsx`

- The `documents` query's `.select(...)` adds `id` alongside the existing `doc_type, file_path`.
- `DocumentRow`'s props change: `onReRun: () => void` → `onReRun: (documentId: string) => void`. Each row calls `onReRun(doc.id)` (via a closure at the call site, e.g. `onReRun={() => handleReRunAiCheck(doc.id)}`).
- `handleReRunAiCheck` takes a `documentId: string` parameter and calls `supabase.functions.invoke("verify-documents-ai", { body: { document_id: documentId } })`.
- Loading state changes from a single `reRunningDocType: string | null` (`"all"` sentinel) to `reRunningIds: Set<string>`, so clicking one row's button only disables/spins that row, not every row. `DocumentRow`'s `reRunning` prop becomes `reRunningIds.has(doc.id)`.
- Toast/query-invalidation behavior (`toast.success(...)`, the 3-second delayed `invalidateQueries`) is unchanged, just scoped to the one document's re-run.

## Testing

Real end-to-end verification (no mocking of Gemini or Supabase):

1. Deploy the updated `verify-documents-ai` function and push the trigger migration to the live project (both human-run, per this project's convention).
2. On Mel's real stuck submission (`admin/verification/$contractorId`), click "Re-run AI check" on each of the 6 document rows individually. Confirm each produces a real `done` or `failed` result (never stays stuck at "in progress" / stays queued indefinitely) and that a genuinely new submission (fresh contractor account, real signup → upload → submit) triggers all 6 automatically via the webhook, with each document's result appearing independently as its own Gemini call completes (not all-or-nothing).
3. Confirm no `546`/memory error in Edge Function logs for either path, across the full document set.
4. Regression: confirm `admin_get_verification_detail`'s existing per-document result rendering, the approve/reject flow, and the "AI check in progress…" vs "failed" vs "done" states in `DocumentRow` all still work unchanged (they were never touched).

## Global Constraints

- Dual-auth model on `verify-documents-ai` (webhook secret / admin JWT, no fallthrough) is unchanged — do not weaken it while touching this file.
- Secrets (`WEBHOOK_SHARED_SECRET`, `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) remain Edge-Function-only, never in client code.
- All database migrations are human-run (`supabase db push`) — never self-applied by an agent, no exceptions.
- Edge Function deploy (`supabase functions deploy verify-documents-ai --no-verify-jwt`) is human-run.
- `docs/FLOWS.md` does not need an update — this is an internal reliability fix to an already-documented flow (AI first-pass check), not a change to what's user-visible or its ✅/⚠️/🚧/❌ status.
