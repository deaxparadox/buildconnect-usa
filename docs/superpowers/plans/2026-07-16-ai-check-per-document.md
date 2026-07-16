# AI Check Per-Document Invocation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split `verify-documents-ai` so each verification document gets its own independent Edge Function invocation, fixing a real resource-limit crash (`546 WORKER_RESOURCE_LIMIT`, CPU-time cap) hit when all of a contractor's documents were processed inside one invocation.

**Architecture:** The Postgres trigger that currently fires once per contractor (passing `contractor_id`) changes to loop over that contractor's documents and fire once per document (passing `document_id`). The Edge Function's contract changes to match: one document in, one result out. The admin panel's existing per-row "Re-run AI check" buttons (currently all wired to re-run everything) now correctly re-run just their own row's document.

**Tech Stack:** PostgreSQL (`pg_net`, Supabase Vault), Deno Edge Functions, TanStack Start/React 19, Supabase JS client.

## Global Constraints

- Dual-auth model on `verify-documents-ai` (webhook secret in `X-Webhook-Secret`, OR admin JWT via `Authorization: Bearer`, **no fallthrough between them**) is unchanged — do not weaken it.
- Secrets (`WEBHOOK_SHARED_SECRET`, `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) remain Edge-Function-only, never in client code or `VITE_` vars.
- **All database migrations are human-run** (`supabase db push`) — no subagent or implementer may run this themselves, no exceptions, ever.
- **Edge Function deploy is human-run** (`supabase functions deploy verify-documents-ai --no-verify-jwt`) — no subagent or implementer may run this themselves.
- `docs/FLOWS.md` does not need updating for this fix — it's an internal reliability fix to an already-documented flow, not a change to what's user-visible or its ✅/⚠️/🚧/❌ status.

---

### Task 1: Trigger — fire once per document instead of once per contractor

**Files:**
- Create: `supabase/migrations/20260716100000_notify_ai_check_per_document.sql`

**Interfaces:**
- Produces: `public.notify_verification_ai_check()` (trigger function, `returns trigger`, signature unchanged) now sends `net.http_post` with `body := jsonb_build_object('document_id', doc.id)` — one call per non-superseded `verification_documents` row belonging to the contractor — instead of a single call with `contractor_id`. Task 2's Edge Function must accept `{document_id}` in its request body to match.
- Consumes: `public.verification_documents(id, contractor_id, superseded_at)` (existing table, unchanged), `vault.decrypted_secrets` (existing, unchanged lookup), the existing trigger definition `trg_verification_ai_check` (unchanged — only the function body this task edits).

- [ ] **Step 1: Write the migration**

Create `supabase/migrations/20260716100000_notify_ai_check_per_document.sql` with this exact content:

```sql
-- Sub-project: AI check per-document invocation (2026-07-16). Previously
-- this trigger fired once per contractor submission and the Edge Function
-- looped over every document inside one HTTP invocation -- Supabase Edge
-- Functions cap CPU time (2s) and memory (256MB) PER INVOCATION, and that
-- budget was shared across however many documents a contractor submitted.
-- A real submission with 6 documents hit both caps in turn (an OOM first,
-- then a 546 WORKER_RESOURCE_LIMIT / CPU-time crash after the OOM fix).
-- Fix: one invocation per document, so the budget never depends on how
-- many documents exist. See docs/specs/2026-07-16-ai-check-per-document.md.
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
    -- This notification is a best-effort side effect for an optional AI
    -- hint -- it must NEVER be able to block or roll back the actual
    -- verification submission. Log and swallow any failure here (missing
    -- extension, network issue, one bad iteration, anything) rather than
    -- letting it propagate.
    raise warning 'notify_verification_ai_check failed (non-fatal): %', SQLERRM;
  end;
  return new;
end; $$;
```

- [ ] **Step 2: Review the SQL against the precedent it replaces**

There is no local Supabase database running in this environment (`supabase status` fails with "no such container" — this project only targets the hosted project directly), so this migration cannot be executed here. Instead, verify correctness by direct comparison:

Run: `diff <(sed -n '/^create or replace function public.notify_verification_ai_check/,/^end; \$\$;/p' supabase/migrations/20260708100160_pg_net_and_error_swallow.sql) <(sed -n '/^create or replace function public.notify_verification_ai_check/,/^end; \$\$;/p' supabase/migrations/20260716100000_notify_ai_check_per_document.sql)`

(Both files use the identical `create or replace function public.notify_verification_ai_check` opening line, so this range-match works symmetrically on both sides — do not anchor on `create extension`, which only exists in the original file.)

Expected: the diff shows only the intended changes — a `doc record` declaration added, the single `perform net.http_post(...)` replaced by a `for doc in ... loop ... end loop;` wrapping the same `net.http_post(...)` call with `'contractor_id', new.id` replaced by `'document_id', doc.id`. No other lines should differ (the webhook-secret lookup, the `exception when others` block, and its comment must be byte-identical to the original).

- [ ] **Step 3: Commit**

```bash
git add supabase/migrations/20260716100000_notify_ai_check_per_document.sql
git commit -m "Fire AI-check webhook once per document instead of once per contractor"
```

- [ ] **Step 4: STOP for human migration push**

This task ends here. Report status as DONE and tell the human: "Migration written and committed. This needs `supabase db push` run by you before Task 4's live verification can work — Task 2 and 3 do not depend on this being pushed yet, so implementation can continue." Do not run `supabase db push` yourself under any circumstance.

---

### Task 2: Edge Function — accept `document_id`, process exactly one document

**Files:**
- Modify: `supabase/functions/verify-documents-ai/index.ts`

**Interfaces:**
- Consumes: `{document_id: string}` in the request body (replaces `{contractor_id: string}`).
- Produces: `{ok: true, document_id: string}` on success (replaces `{ok: true, processed: number}}`). `processDocument(doc, profile)` (existing function, unchanged signature and body) is now called exactly once per invocation instead of via `Promise.all`/a loop. Task 3 (frontend) sends `document_id` matching this new contract.

The current file (`supabase/functions/verify-documents-ai/index.ts`, 297 lines) has three parts: (1) imports + `requireEnv`/env constants + `corsHeaders` (lines 1-45, **unchanged**), (2) `checkAuth`, `ownsFile`, `toBase64`, `extractDocumentFields`, `DOC_TYPE_TO_LABEL`, `normalizeLicenseNumber`, `processDocument` (lines 47-234, **unchanged, preserve verbatim**), (3) the `Deno.serve` handler (lines 236-297, **this is what changes**).

- [ ] **Step 1: Replace the `Deno.serve` handler**

Everything from the `// --- Handler ---` comment (line 236) to the end of the file (line 297) is replaced with:

```ts
// --- Handler -----------------------------------------------------------

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const authResult = await checkAuth(req);
  if (!authResult.ok) {
    return new Response(JSON.stringify({ error: "unauthorized" }), {
      status: authResult.status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  let document_id: string | undefined;
  try {
    ({ document_id } = await req.json());
  } catch {
    return new Response(JSON.stringify({ error: "invalid JSON body" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  if (!document_id) {
    return new Response(JSON.stringify({ error: "document_id is required" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const { data: doc, error: docError } = await supabase
    .from("verification_documents")
    .select("id, doc_type, file_path, contractor_id")
    .eq("id", document_id)
    .single();
  if (docError || !doc) {
    return new Response(JSON.stringify({ error: "document not found" }), {
      status: 404,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const { data: profile, error: profileError } = await supabase
    .from("contractor_profiles")
    .select("user_id, license_number")
    .eq("id", doc.contractor_id)
    .single();
  if (profileError || !profile) {
    return new Response(JSON.stringify({ error: "contractor not found" }), {
      status: 404,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  await processDocument(doc, profile);

  return new Response(JSON.stringify({ ok: true, document_id: doc.id }), {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
```

Also update the file's top doc-comment (lines 1-16) — the line `// Two legitimate callers, with different auth, and NO fallthrough between them:` and its two bullets are unchanged (auth model didn't change), but the first bullet currently reads:

```
//   1. The Database Webhook (Task 2) -- shared secret in `X-Webhook-Secret`,
//      fired when a contractor's verification_status transitions to `pending`.
```

Change it to:

```
//   1. The Database Webhook -- shared secret in `X-Webhook-Secret`, fired
//      once per document when a contractor's verification_status
//      transitions to `pending` (one invocation per document_id, not one
//      invocation for the whole contractor -- see
//      docs/specs/2026-07-16-ai-check-per-document.md).
```

- [ ] **Step 2: Type-check the function**

Run: `deno check supabase/functions/verify-documents-ai/index.ts`
Expected: no output, exit code 0 (no type errors). If it reports missing remote imports, re-run with `deno check --no-lock supabase/functions/verify-documents-ai/index.ts` — this project has hit this before with `npm:` specifiers in Edge Functions.

- [ ] **Step 3: Commit**

```bash
git add supabase/functions/verify-documents-ai/index.ts
git commit -m "verify-documents-ai: process one document per invocation, not per contractor"
```

- [ ] **Step 4: STOP for human deploy**

This task ends here. Report status as DONE and tell the human: "Edge Function rewritten and committed. This needs `supabase functions deploy verify-documents-ai --no-verify-jwt` run by you before Task 4's live verification can work." Do not deploy yourself under any circumstance.

---

### Task 3: Frontend — re-run button targets one document, not the whole contractor

**Files:**
- Modify: `src/routes/admin/verification/$contractorId.tsx`

**Interfaces:**
- Consumes: `verify-documents-ai`'s new `{document_id}` contract from Task 2.
- Produces: no downstream consumers — this is the top of the call chain for this feature.

The current file has `DocumentRow` (lines 41-121), `AdminVerificationDetail`'s state (lines 123-130), `handleReRunAiCheck` (lines 132-146), the `documents` query (lines 173-184), and the render call site (lines 259-274, specifically the `.map` at 263-272).

- [ ] **Step 1: Add `id` to the documents query**

In `AdminVerificationDetail`, change:

```tsx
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
```

to:

```tsx
  const { data: documents, isLoading: loadingDocs } = useQuery({
    queryKey: ["admin_verification_documents", contractorId],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("verification_documents")
        .select("id, doc_type, file_path")
        .eq("contractor_id", contractorId)
        .is("superseded_at", null);
      if (error) throw error;
      return data as { id: string; doc_type: DocType; file_path: string }[];
    },
  });
```

- [ ] **Step 2: Change `DocumentRow`'s props and re-run call sites**

Change the `DocumentRow` function signature from:

```tsx
function DocumentRow({
  docType,
  filePath,
  aiResult,
  onReRun,
  reRunning,
}: {
  docType: DocType;
  filePath: string;
  aiResult: { status: string; extracted: Record<string, unknown> | null; flags: string[]; error_message: string | null } | undefined;
  onReRun: () => void;
  reRunning: boolean;
}) {
```

to:

```tsx
function DocumentRow({
  documentId,
  docType,
  filePath,
  aiResult,
  onReRun,
  reRunning,
}: {
  documentId: string;
  docType: DocType;
  filePath: string;
  aiResult: { status: string; extracted: Record<string, unknown> | null; flags: string[]; error_message: string | null } | undefined;
  onReRun: (documentId: string) => void;
  reRunning: boolean;
}) {
```

Then change both `<Button ... onClick={onReRun}>` occurrences (the "in progress" branch and the "failed" branch) from `onClick={onReRun}` to `onClick={() => onReRun(documentId)}`.

- [ ] **Step 3: Change re-run state tracking and the handler**

Change:

```tsx
  const [reRunningDocType, setReRunningDocType] = useState<string | null>(null);

  async function handleReRunAiCheck() {
    setReRunningDocType("all");
    try {
      const { error } = await supabase.functions.invoke("verify-documents-ai", {
        body: { contractor_id: contractorId },
      });
      if (error) throw error;
      toast.success("AI check re-run started");
      setTimeout(() => qc.invalidateQueries({ queryKey: ["admin_verification_detail", contractorId] }), 3000);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Re-run failed");
    } finally {
      setReRunningDocType(null);
    }
  }
```

to:

```tsx
  const [reRunningIds, setReRunningIds] = useState<Set<string>>(new Set());

  async function handleReRunAiCheck(documentId: string) {
    setReRunningIds((prev) => new Set(prev).add(documentId));
    try {
      const { error } = await supabase.functions.invoke("verify-documents-ai", {
        body: { document_id: documentId },
      });
      if (error) throw error;
      toast.success("AI check re-run started");
      setTimeout(() => qc.invalidateQueries({ queryKey: ["admin_verification_detail", contractorId] }), 3000);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Re-run failed");
    } finally {
      setReRunningIds((prev) => {
        const next = new Set(prev);
        next.delete(documentId);
        return next;
      });
    }
  }
```

- [ ] **Step 4: Update the render call site**

Change:

```tsx
          (documents ?? []).map((doc) => (
            <DocumentRow
              key={doc.doc_type}
              docType={doc.doc_type}
              filePath={doc.file_path}
              aiResult={detail.ai_results?.[doc.doc_type]}
              onReRun={handleReRunAiCheck}
              reRunning={reRunningDocType === "all"}
            />
          ))
```

to:

```tsx
          (documents ?? []).map((doc) => (
            <DocumentRow
              key={doc.doc_type}
              documentId={doc.id}
              docType={doc.doc_type}
              filePath={doc.file_path}
              aiResult={detail.ai_results?.[doc.doc_type]}
              onReRun={handleReRunAiCheck}
              reRunning={reRunningIds.has(doc.id)}
            />
          ))
```

- [ ] **Step 5: Type-check**

Run: `bunx tsc --noEmit`
Expected: no errors referencing `$contractorId.tsx`. (Pre-existing unrelated errors elsewhere in the codebase, if any, are not this task's concern — only confirm nothing new appears in this file.)

- [ ] **Step 6: Commit**

```bash
git add src/routes/admin/verification/\$contractorId.tsx
git commit -m "Admin verification panel: re-run AI check per document, not per contractor"
```

---

### Task 4: Human-run live verification (not a subagent task)

This task cannot be executed by a subagent — it requires the human's own Supabase dashboard access and the live admin panel in a real browser. Whoever is directing this session should prompt the human to:

- [ ] Confirm Task 1's migration has been pushed: `supabase db push` (if not already done after Task 1's stop).
- [ ] Confirm Task 2's Edge Function has been deployed: `supabase functions deploy verify-documents-ai --no-verify-jwt` (if not already done after Task 2's stop).
- [ ] On the live admin panel, open Mel's real stuck verification submission ("Mel's Builders and Design inc.") at `/admin/verification/$contractorId`.
- [ ] Click "Re-run AI check" on each of the 6 document rows **individually, one at a time**. For each one, confirm it resolves to either "done" (with extracted fields shown) or "failed" (with a real error message) — never stuck at "AI check in progress…" indefinitely.
- [ ] Check the `verify-documents-ai` Edge Function's logs (Supabase Dashboard → Edge Functions → Logs) around the time of these clicks — confirm no `546` / `Memory limit exceeded` errors appear for any of the 6 re-runs.
- [ ] Regression check: confirm the "Approve" / "Reject" flow, and a document already showing "done" (not re-run), still render exactly as before — this task never touched `admin_get_verification_detail` or the approve/reject handlers.

Once all of the above passes, this plan is complete.
