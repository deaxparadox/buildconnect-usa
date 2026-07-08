# AI First-Pass Document Check Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An admin reviewing a pending verification submission sees AI-extracted fields and a small set of automated mismatch flags for each document, generated automatically when the contractor submits — purely as a hint, never gating the existing approve/reject decision.

**Architecture:** A Postgres trigger on `contractor_profiles`, scoped to fire only on genuine entry into `pending`, calls a new Edge Function (the first in this app) via Supabase's Database Webhooks. That function authenticates its caller (a shared secret for the webhook, or an admin JWT for the manual re-run path), verifies each document's `file_path` actually belongs to the contractor, sends each file to Gemini 2.5 Flash for structured extraction, computes three normalized auto-flags, and writes results to a new table with no grant to `authenticated`/`anon` at all — service-role writes, admin reads via an extended existing RPC. The approve/reject RPCs and the required-document check are completely untouched.

**Tech Stack:** Supabase Postgres (triggers, `pg_net`/Database Webhooks), Supabase Edge Functions (Deno), Gemini 2.5 Flash REST API, TanStack Start/React frontend, TanStack Query.

## Global Constraints

- Never trust client input for anything AI-related — the results table has no grant to `authenticated`/`anon` under any circumstance; only `service_role` (the Edge Function) writes it, and reads only happen through the existing `has_role`-gated `admin_get_verification_detail()` RPC.
- The trigger fires ONLY on the actual transition into `pending` — `WHEN (old.verification_status IS DISTINCT FROM new.verification_status AND new.verification_status = 'pending')` — never on unrelated profile edits made while already pending.
- The Edge Function's auth check has no fallthrough between branches: a present-but-wrong `X-Webhook-Secret` returns 401 immediately, it does NOT fall through to checking for an admin JWT even if one is also present.
- `pg_net` has no automatic retry (verified against current docs) — a failed/dropped webhook call is a real, expected failure mode, not an edge case. Every document always ends up with either a `done` or `failed` result row after the function runs; a document with NO row at all (function killed mid-run) is handled by the frontend's "AI check in progress…" + "Re-run AI check" state, not treated as a bug to eliminate.
- License-number comparison normalizes both sides (trim, strip non-alphanumeric, uppercase) before flagging a mismatch — a raw string comparison would false-positive on cosmetic differences and train the admin to ignore the flag.
- No secret value (Gemini API key, webhook shared secret) is ever committed to a migration file or typed into the agent session — both get set via `supabase secrets set` (Edge Function secrets) and one via `ALTER DATABASE ... SET app.settings.ai_check_webhook_secret = '...'` (Postgres GUC), run by the user directly, exactly like `supabase db push` is already handled in this project.
- Supabase migrations go in `supabase/migrations/` with a `YYYYMMDDHHMMSS_description.sql` filename; once applied, never edited — fix with a new migration.
- `(supabase as any)` remains the established cast pattern for schema not yet in generated `types.ts`.
- This codebase has no automated test runner — DB/RPC correctness is verified with direct script-based calls using the anon/publishable key only; frontend correctness via `bun run dev` and a real browser.

---

### Task 1: `verification_document_ai_results` table

**Files:**
- Create: `supabase/migrations/20260708100000_verification_ai_results_table.sql`

**Interfaces:**
- Produces: table `public.verification_document_ai_results(id uuid, document_id uuid FK→verification_documents(id) ON DELETE CASCADE, status text CHECK IN ('queued','running','done','failed'), extracted jsonb, flags text[], model text, error_message text, checked_at timestamptz, created_at timestamptz)`. No grant to `anon`/`authenticated` — only `service_role` has access.

- [ ] **Step 1: Write the migration**

```sql
-- Sub-project 2 of verification (upload -> AI check -> admin panel).
-- See docs/specs/2026-07-08-verification-ai-check.md.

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

-- Deliberately NO grant to anon/authenticated at all -- verification_documents
-- has a table-level grant to authenticated (unlike contractor_profiles, which
-- was narrowed to a column allowlist for the PII fix), so AI-result columns
-- living there would be owner-readable (leaking flags to the person being
-- screened) and owner-forgeable (a contractor can insert/update their own
-- verification_documents rows while not pending). A separate table with zero
-- grant to non-service roles closes this at the root: service_role writes
-- (the Edge Function), admin reads only via admin_get_verification_detail().
grant all on public.verification_document_ai_results to service_role;
alter table public.verification_document_ai_results enable row level security;
-- No policies needed: no non-service role has any grant to evaluate policies against.
```

- [ ] **Step 2: Ask the user to run `supabase db push`**

Tell the user: "New migration ready at `supabase/migrations/20260708100000_verification_ai_results_table.sql`. Can you run `supabase db push`?" Wait for confirmation before continuing.

- [ ] **Step 3: Script-verify RLS as a hostile client**

Write and run a throwaway Node script (anon/publishable key only) that:
1. Signs up/in as a test contractor with an existing `verification_documents` row (create one if needed, following the pattern from earlier sub-projects: sign up, insert a `contractor_profiles` row, insert a `verification_documents` row).
2. Attempts `supabase.from("verification_document_ai_results").select("*")` — expect either an empty result or a permission error, never real data (there won't be any real data yet since nothing writes to this table until Task 4, but the check should still show zero access, not merely zero rows for an unrelated reason).
3. Attempts `supabase.from("verification_document_ai_results").insert({ document_id: "<a real verification_documents id>", status: "done", flags: [] })` — expect a permission-denied error, not success.
4. Signs in as the admin test account (`search-rpc-test-admin@rahul-test-buildconnect.dev` / `TestPass123!`) and repeats steps 2-3 — expect the SAME permission denial (admin doesn't get special access to this table directly either — only via the RPC built in Task 3).

Expected: all 4 checks show no access whatsoever for any non-service-role client. Delete the throwaway script after (or leave untracked in scratchpad).

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260708100000_verification_ai_results_table.sql
git commit -m "Add verification_document_ai_results table with no authenticated/anon grant"
```

---

### Task 2: Trigger + Database Webhook

**Files:**
- Create: `supabase/migrations/20260708100100_verification_ai_check_trigger.sql`

**Interfaces:**
- Consumes: `public.contractor_profiles.verification_status` (existing enum column).
- Produces: trigger `trg_verification_ai_check` on `contractor_profiles`, function `public.notify_verification_ai_check()`. Fires an HTTP POST to the (not-yet-deployed) Edge Function at `https://vvrctvncvwpuxvsehkqq.supabase.co/functions/v1/verify-documents-ai` with body `{"contractor_id": "<uuid>"}` and header `X-Webhook-Secret: <value from a Postgres setting>`, whenever `verification_status` transitions specifically into `'pending'`.

- [ ] **Step 1: Write the migration**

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

- [ ] **Step 2: Ask the user to run `supabase db push`, then set the webhook secret GUC**

Tell the user: "New migration ready: `20260708100100_verification_ai_check_trigger.sql`. Run `supabase db push`. Then, separately (not part of any migration file, so it never lands in git): pick a random secret string (e.g. generate one with `openssl rand -hex 32`), and run this against your database — via the Supabase SQL Editor or `psql` — `ALTER DATABASE postgres SET app.settings.ai_check_webhook_secret = '<your generated secret>';`. Keep that same secret value handy — Task 4 needs you to set it again as an Edge Function secret named `WEBHOOK_SHARED_SECRET`, and both values must match exactly." Wait for confirmation before continuing.

- [ ] **Step 3: Script-verify the trigger fires (indirectly) without breaking `submit_for_verification()`**

Write and run a throwaway Node script (anon/publishable key only) that signs up a fresh test contractor, creates a `contractor_profiles` row, inserts the 4 required `verification_documents` rows (matching the pattern from sub-project 1's own tests), and calls `submit_for_verification()`. Expected: the RPC still succeeds exactly as before (this migration doesn't touch it) and `verification_status` becomes `pending` — confirming the new trigger doesn't interfere with or break the existing submission flow. (The webhook call itself will fail at this point since the Edge Function doesn't exist yet until Task 4 — that's expected and fine; `pg_net`'s fire-and-forget nature means a failed webhook call has zero effect on the calling transaction, which is exactly the point of decision 2 in the spec.)

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260708100100_verification_ai_check_trigger.sql
git commit -m "Add trigger + Database Webhook call scoped to the pending transition"
```

---

### Task 3: Extend `admin_get_verification_detail()` to include AI results

**Files:**
- Create: `supabase/migrations/20260708100200_admin_detail_ai_results.sql`

**Interfaces:**
- Consumes: `public.verification_document_ai_results` (Task 1), `public.verification_documents`.
- Produces: `admin_get_verification_detail(target_contractor_id uuid)` now returns an additional `ai_results jsonb` column — a JSON object keyed by `doc_type`, each value `{status, extracted, flags, error_message, checked_at}` for that document's most recent AI result (or absent if none exists yet).

- [ ] **Step 1: Write the migration**

```sql
-- Postgres cannot CREATE OR REPLACE a function whose RETURNS TABLE shape
-- changed -- this is a known cost of this RPC pattern already hit once
-- in the admin-verification-panel work, not a surprise here.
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
    ) as ai_results
  from public.contractor_profiles cp
  where cp.id = target_contractor_id;
end; $$;

revoke execute on function public.admin_get_verification_detail(uuid) from public, anon;
grant execute on function public.admin_get_verification_detail(uuid) to authenticated;
```

- [ ] **Step 2: Ask the user to run `supabase db push`**

Tell the user: "New migration ready: `20260708100200_admin_detail_ai_results.sql`. Run `supabase db push` again?"

- [ ] **Step 3: Script-verify as a hostile client**

Write and run a throwaway Node script (anon/publishable key only):
1. As a non-admin, call `admin_get_verification_detail(<any id>)` — expect the same "only an admin" exception as before (confirm this still works after the drop+recreate).
2. As the admin, call it on a contractor with NO AI results yet (nothing has written to the new table) — expect `ai_results` to be `null` or an empty object, not an error, and every other field (`company_name`, `license_number`, etc.) still populated correctly exactly as before this migration.
3. As the admin, manually insert a fake AI result row directly into `verification_document_ai_results` using... **this step requires service-role access, which this project never uses in scripts.** Skip direct insertion; instead confirm via code review that the `jsonb_object_agg`/`left join lateral` query is syntactically correct by having it run cleanly against zero rows (step 2 already exercises this path) — full verification with real data happens in Task 6 once the Edge Function (Task 4) can actually write rows.

Expected: checks 1-2 pass as described. Delete the throwaway script after (or leave untracked in scratchpad).

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260708100200_admin_detail_ai_results.sql
git commit -m "Extend admin_get_verification_detail to include AI results per document"
```

---

### Task 4: `verify-documents-ai` Edge Function

**Files:**
- Create: `supabase/functions/verify-documents-ai/index.ts` (starts from the CLI's generated scaffold per Step 1, then filled in with the concrete logic in Steps 2-5 below — this is the first Edge Function in this app)

**Interfaces:**
- Consumes: `verification_documents`, `contractor_profiles` (via a service-role Supabase client), `verification-docs` storage bucket, the Gemini 2.5 Flash REST API.
- Produces: rows in `verification_document_ai_results` (Task 1). Two valid callers: the Database Webhook (Task 2, via `X-Webhook-Secret` header) and the admin's "Re-run AI check" button (Task 5, via a normal Supabase Auth JWT).

- [ ] **Step 1: Scaffold and inspect the current Edge Function convention**

This is the first Edge Function in this codebase, and Supabase's scaffolding conventions move faster than most of this stack — don't assume a remembered pattern. Run:

```bash
supabase functions new verify-documents-ai
```

Read the generated `supabase/functions/verify-documents-ai/index.ts` file. As of the last verification pass for this plan (2026-07-08), the current CLI scaffold uses a `withSupabase` helper from `npm:@supabase/server@^1`:

```ts
import { withSupabase } from 'npm:@supabase/server@^1'

export default {
  fetch: withSupabase({ auth: ['publishable', 'secret'] }, async (req, ctx) => {
    // ...
  }),
}
```

**This function's auth requirement (a custom shared-secret header OR an admin-role check) doesn't match any of `withSupabase`'s built-in auth modes (`user`/`publishable`/`secret` check for real Supabase API keys/JWTs, not an arbitrary custom header or a role check).** Don't force-fit into it. If the scaffold uses `withSupabase`, either omit the `auth` option (check what happens with no auth constraint configured — read the generated inline comments/types for guidance) or replace the wrapper entirely with a plain handler:

```ts
export default {
  fetch: async (req: Request): Promise<Response> => {
    // all logic below goes here
  },
}
```

Either shape is fine as long as the end result is a function whose `fetch` handler receives the raw `Request` and does 100% of its own auth logic (Step 2) before anything else — don't rely on any framework-level auth gate for this function, since none of the canned options match what's actually needed here. If the actual generated scaffold differs meaningfully from what's described above (Supabase changed something again since this plan was written), stop and report back what you find rather than guessing — this is exactly the kind of fast-moving convention this plan flagged as needing a live check.

- [ ] **Step 2: Implement auth (no fallthrough between branches)**

```ts
import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const WEBHOOK_SHARED_SECRET = Deno.env.get("WEBHOOK_SHARED_SECRET")!;
const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY")!;

async function checkAuth(req: Request): Promise<{ ok: true } | { ok: false; status: number }> {
  const webhookSecret = req.headers.get("X-Webhook-Secret");
  if (webhookSecret !== null) {
    // Present but wrong: return 401 immediately, do NOT fall through to
    // checking Authorization even if one is also present on the request.
    if (webhookSecret === WEBHOOK_SHARED_SECRET) return { ok: true };
    return { ok: false, status: 401 };
  }

  const authHeader = req.headers.get("Authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const token = authHeader.slice("Bearer ".length);
    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    const { data: userData, error: userError } = await supabase.auth.getUser(token);
    if (userError || !userData.user) return { ok: false, status: 401 };
    const { data: roleRows } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", userData.user.id)
      .eq("role", "admin");
    if (roleRows?.length) return { ok: true };
    return { ok: false, status: 401 };
  }

  return { ok: false, status: 401 };
}
```

This runs as the very first thing in the handler, before any database read or Gemini call:

```ts
const authResult = await checkAuth(req);
if (!authResult.ok) {
  return new Response(JSON.stringify({ error: "unauthorized" }), { status: authResult.status });
}
```

- [ ] **Step 3: Fetch the contractor's active documents + verify file ownership**

```ts
const { contractor_id } = await req.json();
const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

const { data: profile, error: profileError } = await supabase
  .from("contractor_profiles")
  .select("id, user_id, license_number")
  .eq("id", contractor_id)
  .single();
if (profileError || !profile) {
  return new Response(JSON.stringify({ error: "contractor not found" }), { status: 404 });
}

const { data: documents, error: docsError } = await supabase
  .from("verification_documents")
  .select("id, doc_type, file_path")
  .eq("contractor_id", contractor_id)
  .is("superseded_at", null);
if (docsError) {
  return new Response(JSON.stringify({ error: docsError.message }), { status: 500 });
}
```

For each document, before doing anything else with it, verify ownership:

```ts
function ownsFile(filePath: string, ownerUserId: string): boolean {
  return filePath.startsWith(`${ownerUserId}/`);
}
```

If `ownsFile(doc.file_path, profile.user_id)` is `false`, insert a `failed` result immediately and skip to the next document — never download or send an unowned file to Gemini:

```ts
if (!ownsFile(doc.file_path, profile.user_id)) {
  await supabase.from("verification_document_ai_results").insert({
    document_id: doc.id,
    status: "failed",
    error_message: "file_path does not match contractor's own storage folder",
    checked_at: new Date().toISOString(),
  });
  continue; // or, if processing concurrently (Step 5), resolve this one and move on
}
```

- [ ] **Step 4: Call Gemini 2.5 Flash per document**

```ts
async function extractDocumentFields(fileBytes: Uint8Array, mimeType: string): Promise<{
  doc_type_guess: string;
  extracted_fields: Record<string, unknown>;
  expiry_date: string | null;
}> {
  const base64Data = btoa(String.fromCharCode(...fileBytes));
  const response = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_API_KEY },
      body: JSON.stringify({
        contents: [{
          parts: [
            { inline_data: { mime_type: mimeType, data: base64Data } },
            { text: "Read this document. Identify what type of document it is (a CSLB contractor's license, a government-issued ID, a contractor's bond certificate, a workers' compensation certificate, a general liability certificate, or a local business license), extract any license/certificate number, the name on the document, and any expiry/expiration date you can find." },
          ],
        }],
        generationConfig: {
          response_mime_type: "application/json",
          response_schema: {
            type: "object",
            properties: {
              doc_type_guess: { type: "string" },
              extracted_fields: { type: "object" },
              expiry_date: { type: "string", nullable: true },
            },
            required: ["doc_type_guess", "extracted_fields"],
          },
        },
      }),
    }
  );
  if (!response.ok) {
    throw new Error(`Gemini API error: ${response.status} ${await response.text()}`);
  }
  const result = await response.json();
  const text = result.candidates[0].content.parts[0].text;
  return JSON.parse(text);
}
```

Download each file before calling this:

```ts
const { data: fileBlob, error: downloadError } = await supabase.storage
  .from("verification-docs")
  .download(doc.file_path);
if (downloadError || !fileBlob) throw new Error(`download failed: ${downloadError?.message}`);
const fileBytes = new Uint8Array(await fileBlob.arrayBuffer());
const mimeType = fileBlob.type || (doc.file_path.endsWith(".pdf") ? "application/pdf" : doc.file_path.endsWith(".txt") ? "text/plain" : "image/png");
```

- [ ] **Step 5: Process all documents concurrently, compute flags, write results**

```ts
const DOC_TYPE_TO_LABEL: Record<string, string> = {
  cslb_license: "cslb license",
  qualifying_person_id: "government id",
  contractor_bond: "contractor bond certificate",
  workers_comp: "workers compensation certificate",
  workers_comp_exemption: "workers compensation exemption declaration",
  general_liability: "general liability certificate",
  business_license: "business license",
};

function normalizeLicenseNumber(value: string): string {
  return value.trim().replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
}

async function processDocument(doc: { id: string; doc_type: string; file_path: string }, profile: { user_id: string; license_number: string | null }) {
  if (!ownsFile(doc.file_path, profile.user_id)) {
    await supabase.from("verification_document_ai_results").insert({
      document_id: doc.id,
      status: "failed",
      error_message: "file_path does not match contractor's own storage folder",
      checked_at: new Date().toISOString(),
    });
    return;
  }

  try {
    const { data: fileBlob, error: downloadError } = await supabase.storage.from("verification-docs").download(doc.file_path);
    if (downloadError || !fileBlob) throw new Error(`download failed: ${downloadError?.message}`);
    const fileBytes = new Uint8Array(await fileBlob.arrayBuffer());
    const mimeType = fileBlob.type || (doc.file_path.endsWith(".pdf") ? "application/pdf" : doc.file_path.endsWith(".txt") ? "text/plain" : "image/png");

    const extraction = await extractDocumentFields(fileBytes, mimeType);

    const flags: string[] = [];
    const expectedLabel = DOC_TYPE_TO_LABEL[doc.doc_type];
    if (expectedLabel && !extraction.doc_type_guess.toLowerCase().includes(expectedLabel.split(" ")[0])) {
      flags.push("doc_type_mismatch");
    }
    if (extraction.expiry_date) {
      const expiry = new Date(extraction.expiry_date);
      if (!isNaN(expiry.getTime()) && expiry.getTime() < Date.now()) {
        flags.push("expired");
      }
    }
    if (doc.doc_type === "cslb_license" && profile.license_number && profile.license_number.trim() !== "") {
      const extractedLicenseNumber = extraction.extracted_fields["license_number"];
      if (typeof extractedLicenseNumber === "string") {
        if (normalizeLicenseNumber(extractedLicenseNumber) !== normalizeLicenseNumber(profile.license_number)) {
          flags.push("license_number_mismatch");
        }
      }
    }

    await supabase.from("verification_document_ai_results").insert({
      document_id: doc.id,
      status: "done",
      extracted: extraction.extracted_fields,
      flags,
      model: "gemini-2.5-flash",
      checked_at: new Date().toISOString(),
    });
  } catch (err) {
    await supabase.from("verification_document_ai_results").insert({
      document_id: doc.id,
      status: "failed",
      error_message: err instanceof Error ? err.message : String(err),
      checked_at: new Date().toISOString(),
    });
  }
}
```

Run all documents concurrently and return once all settle:

```ts
await Promise.all((documents ?? []).map((doc) => processDocument(doc, profile)));
return new Response(JSON.stringify({ ok: true, processed: documents?.length ?? 0 }), { status: 200 });
```

- [ ] **Step 6: Ask the user to set secrets and deploy**

Tell the user: "The Edge Function is written. Please run these (never typed into this session):
1. `supabase secrets set GEMINI_API_KEY=<your Gemini API key>`
2. `supabase secrets set WEBHOOK_SHARED_SECRET=<the exact same value you set as app.settings.ai_check_webhook_secret in Task 2>`
3. `supabase functions deploy verify-documents-ai --no-verify-jwt`

Let me know once all three are done." Wait for confirmation before continuing. If the CLI rejects `--no-verify-jwt` as an unrecognized flag (conventions may have moved to a `config.toml` `[functions.verify-documents-ai]\nverify_jwt = false` section instead — check the actual CLI's `--help` output or error message), add that section to `supabase/config.toml` instead and redeploy without the flag; report back which one was actually needed.

- [ ] **Step 7: Script-verify as a hostile client**

Write and run a throwaway Node script (anon/publishable key only) that makes raw `fetch()` calls directly to the deployed function URL:
1. POST with no `X-Webhook-Secret` and no `Authorization` header — expect 401.
2. POST with `X-Webhook-Secret: wrong-value` — expect 401.
3. POST with `X-Webhook-Secret: wrong-value` AND a valid admin `Authorization` bearer token attached — expect 401 (confirms no fallthrough: a present-but-wrong secret must not let the request succeed via the other branch).
4. POST with the correct `X-Webhook-Secret` (the same value set in Task 2/Step 6) and a real `contractor_id` for a contractor with active `verification_documents` rows — expect 200, and confirm (via a follow-up admin-authenticated query, or by having the admin test account call `admin_get_verification_detail`) that real `verification_document_ai_results` rows were written with `status = 'done'` or `'failed'` and real extracted data.
5. Set up a contractor with a `verification_documents` row whose `file_path` does NOT start with their own `user_id` (insert it directly as that owner — their own RLS permits this) and confirm the webhook call still returns 200 overall, but that specific document's result row has `status = 'failed'` with the ownership error message.

Expected: all 5 checks pass exactly as described. This requires the Gemini API key to actually be set and working — if check 4 fails specifically due to a Gemini API error (not an auth/logic error), note that as an environment issue to resolve with the user, not a code bug.

- [ ] **Step 8: Commit**

```bash
git add supabase/functions/verify-documents-ai/
git commit -m "Add verify-documents-ai Edge Function"
```

---

### Task 5: Admin UI — AI results panel + Re-run button

**Files:**
- Modify: `src/routes/admin/verification/$contractorId.tsx`

**Interfaces:**
- Consumes: `admin_get_verification_detail()`'s new `ai_results` field (Task 3). Calls the deployed `verify-documents-ai` Edge Function directly for the re-run action (Task 4).

- [ ] **Step 1: Update the detail query's type and add the AI panel**

In `src/routes/_authenticated` — wait, this file is `src/routes/admin/verification/$contractorId.tsx`. Update the `detail` query's return type to include `ai_results`:

```tsx
return data?.[0] as {
  id: string;
  company_name: string;
  license_number: string | null;
  license_state: string | null;
  verification_status: "unverified" | "pending" | "verified" | "rejected";
  rejection_reason: string | null;
  ai_results: Record<string, {
    status: "queued" | "running" | "done" | "failed";
    extracted: Record<string, unknown> | null;
    flags: string[];
    error_message: string | null;
    checked_at: string | null;
  }> | null;
} | undefined;
```

Add a re-run mutation and helper near the top of `AdminVerificationDetail`:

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

(The 3-second delay before invalidating is a pragmatic wait for the async Gemini calls to likely finish — the admin can always manually reload if it's not done yet; this is not a correctness mechanism, just a UX nicety.)

Update `DocumentRow` to accept and render the AI result for its `doc_type`:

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
      <div className="mt-3 border-t border-border pt-3 text-xs">
        {/* admin_get_verification_detail's ai_results aggregation can surface "no
            result yet" as either SQL null (zero verification_documents rows) or a
            non-null stub object with every field null (documents exist, left join
            lateral produced a row, but no verification_document_ai_results row
            exists yet) -- checking !aiResult alone only catches the first shape.
            Checking !aiResult?.status catches both, since status is null in the
            stub case and a real value ("done"/"failed") once the Edge Function
            has actually written a result. Found during Task 3's review. */}
        {!aiResult?.status && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">AI check in progress…</span>
            <Button size="sm" variant="outline" disabled={reRunning} onClick={onReRun}>
              {reRunning && <Loader2 className="mr-1 h-3 w-3 animate-spin" />} Re-run AI check
            </Button>
          </div>
        )}
        {aiResult?.status === "failed" && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-destructive">AI check failed: {aiResult.error_message}</span>
            <Button size="sm" variant="outline" disabled={reRunning} onClick={onReRun}>
              {reRunning && <Loader2 className="mr-1 h-3 w-3 animate-spin" />} Re-run AI check
            </Button>
          </div>
        )}
        {aiResult?.status === "done" && (
          <div>
            {aiResult.flags.length > 0 && (
              <p className="font-medium text-destructive">
                Flags: {aiResult.flags.join(", ")}
              </p>
            )}
            {aiResult.extracted && (
              <p className="mt-1 text-muted-foreground">
                Extracted: {JSON.stringify(aiResult.extracted)}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
```

Update the call site in `AdminVerificationDetail`'s render to pass the AI result and re-run handler:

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

(Note: the re-run button re-triggers the check for ALL of the contractor's documents at once, since that's what the Edge Function does per invocation — not per-document. This matches the spec's design; a per-document re-run isn't part of this scope.)

- [ ] **Step 2: Typecheck**

Run: `bunx tsc --noEmit`
Expected: no errors.

- [ ] **Step 3: Browser-verify**

With `bun run dev` running, sign in as the admin, open a pending contractor's detail page. Confirm each document shows either "AI check in progress…", extracted fields, or flags depending on real backend state. Click "Re-run AI check", confirm a toast and (after a few seconds + reload if needed) updated results. Confirm the Approve/Reject buttons and their behavior are completely unaffected by any of this.

- [ ] **Step 4: Commit**

```bash
git add src/routes/admin/verification/'$contractorId.tsx'
git commit -m "Add AI results panel and re-run action to admin review detail page"
```

---

### Task 6: Full end-to-end verification and tracking doc updates

**Files:** none (verification + docs only)

- [ ] **Step 1: Full typecheck**

Run: `bunx tsc --noEmit`
Expected: zero errors.

- [ ] **Step 2: Full end-to-end browser walkthrough with a real mismatch and a clean case**

1. Sign up a fresh contractor, complete their profile with a specific license number (e.g. `CSLB-7777777`), go through the upload flow with a CSLB license document that — since we're using a placeholder test image, not a real license — won't have a real extractable number; instead, for this test, upload a document to the `cslb_license` slot that's actually a photo/scan of a license clearly showing a DIFFERENT number than what was typed, to deliberately trigger `license_number_mismatch`. Submit.
2. Sign in as admin, open this contractor, confirm the CSLB license slot shows the `license_number_mismatch` flag once the AI check completes (wait or use "Re-run AI check" if needed).
3. Sign up a second fresh contractor, this time uploading a document to the `cslb_license` slot with a number that genuinely matches what's typed (even if typed with different formatting, e.g. typed `"CSLB 8888888"` vs. document showing `"8888888"`) — confirm NO `license_number_mismatch` flag fires, proving the normalization works for a real case, not just the unit-level description in the spec.
4. Confirm approving/rejecting both contractors still works exactly as before, regardless of AI results.
5. Confirm signed in as either contractor, at no point does any AI-related content (extracted fields, flags, status) appear anywhere in their own account.

- [ ] **Step 3: Update tracking docs**

Update `TODO.md`: move "Verification sub-project 2: AI first-pass document check" (currently phrased as not-started in the Week 1 todo list) to "Done", with today's date and references to this plan and spec. Update `docs/HANDOFF.md`'s "Current state of the code" and "Current status & next tasks" sections to reflect that all 3 verification sub-projects are now complete — verification is a fully closed feature (upload → AI check → admin panel). Update `docs/FLOWS.md` §5 to mark "AI first-pass document check" ✅ with a note on where/how to test it (sign in as admin, view a pending contractor's detail page).

- [ ] **Step 4: Commit**

```bash
git add TODO.md docs/HANDOFF.md docs/FLOWS.md
git commit -m "Mark AI first-pass document check done, update tracking docs"
```
