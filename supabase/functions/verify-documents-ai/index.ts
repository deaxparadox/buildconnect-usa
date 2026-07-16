// verify-documents-ai
//
// AI first-pass check on a contractor's verification documents (sub-project 2
// of 3 in the verification workflow: upload -> AI check [this] -> admin panel).
// See docs/specs/2026-07-08-verification-ai-check.md.
//
// Two legitimate callers, with different auth, and NO fallthrough between them:
//   1. The Database Webhook (Task 2) -- shared secret in `X-Webhook-Secret`,
//      fired when a contractor's verification_status transitions to `pending`.
//   2. The admin's "Re-run AI check" button (Task 5) -- a normal Supabase Auth
//      JWT for a user with the `admin` role, in `Authorization: Bearer <jwt>`.
//
// This function does 100% of its own auth inside the handler below -- there is
// no framework-level auth gate in front of it (see supabase/config.toml,
// verify_jwt = false for this function).
//
// Setup type definitions for built-in Supabase Runtime APIs
import "@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

function requireEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) {
    throw new Error(`${name} is not set -- this function cannot start without it`);
  }
  return value;
}

const SUPABASE_URL = requireEnv("SUPABASE_URL");
const SERVICE_ROLE_KEY = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
const WEBHOOK_SHARED_SECRET = requireEnv("WEBHOOK_SHARED_SECRET");
const GEMINI_API_KEY = requireEnv("GEMINI_API_KEY");

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

// Edge Functions run on a separate Deno runtime that does not add CORS
// headers automatically -- every response (including the OPTIONS preflight)
// must set these explicitly, or the browser-invoked "Re-run AI check" caller
// (Task 5) gets blocked client-side before the request is even sent.
// https://supabase.com/docs/guides/functions/cors
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-webhook-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// --- Step 2: auth, no fallthrough between branches -------------------------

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

// --- Step 3: file ownership --------------------------------------------

function ownsFile(filePath: string, ownerUserId: string): boolean {
  return filePath.startsWith(`${ownerUserId}/`);
}

// --- Step 4: Gemini 2.5 Flash extraction ------------------------------------

// Spreading a Uint8Array into String.fromCharCode(...bytes) as individual
// arguments hits V8's function-argument-count limit (~65-128K args) for any
// file beyond that many bytes -- real license PDFs/ID photos routinely
// exceed it, throwing RangeError: Maximum call stack size exceeded. Convert
// in fixed-size chunks instead so arbitrarily large files work.
function toBase64(bytes: Uint8Array): string {
  const CHUNK_SIZE = 8192;
  let binary = "";
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK_SIZE));
  }
  return btoa(binary);
}

async function extractDocumentFields(fileBytes: Uint8Array, mimeType: string): Promise<{
  doc_type_guess: string;
  extracted_fields: Record<string, unknown>;
  expiry_date: string | null;
}> {
  const base64Data = toBase64(fileBytes);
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
              extracted_fields: {
                type: "object",
                properties: {
                  license_number: { type: "string", nullable: true },
                  name: { type: "string", nullable: true },
                },
                required: ["license_number", "name"],
              },
              expiry_date: { type: "string", nullable: true },
            },
            required: ["doc_type_guess", "extracted_fields"],
          },
        },
      }),
    },
  );
  if (!response.ok) {
    throw new Error(`Gemini API error: ${response.status} ${await response.text()}`);
  }
  const result = await response.json();
  const text = result?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof text !== "string") {
    // A blocked/empty response (e.g. safety filtering, no candidates) has a
    // different shape than a normal completion -- surface that clearly
    // instead of letting "Cannot read properties of undefined" reach the
    // stored error_message.
    const finishReason = result?.candidates?.[0]?.finishReason;
    const blockReason = result?.promptFeedback?.blockReason;
    throw new Error(
      `Gemini returned no usable text (finishReason=${finishReason ?? "unknown"}, blockReason=${blockReason ?? "none"})`,
    );
  }
  return JSON.parse(text);
}

// --- Step 5: per-document processing, flags, result write ------------------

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
  const stripped = value.trim().replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  return stripped.replace(/^CSLB/, "");
}

async function processDocument(
  doc: { id: string; doc_type: string; file_path: string },
  profile: { user_id: string; license_number: string | null },
) {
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
    const { data: fileBlob, error: downloadError } = await supabase.storage
      .from("verification-docs")
      .download(doc.file_path);
    if (downloadError || !fileBlob) throw new Error(`download failed: ${downloadError?.message}`);
    const fileBytes = new Uint8Array(await fileBlob.arrayBuffer());
    const mimeType = fileBlob.type ||
      (doc.file_path.endsWith(".pdf") ? "application/pdf" : doc.file_path.endsWith(".txt") ? "text/plain" : "image/png");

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

  let contractor_id: string | undefined;
  try {
    ({ contractor_id } = await req.json());
  } catch {
    return new Response(JSON.stringify({ error: "invalid JSON body" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  if (!contractor_id) {
    return new Response(JSON.stringify({ error: "contractor_id is required" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const { data: profile, error: profileError } = await supabase
    .from("contractor_profiles")
    .select("id, user_id, license_number")
    .eq("id", contractor_id)
    .single();
  if (profileError || !profile) {
    return new Response(JSON.stringify({ error: "contractor not found" }), {
      status: 404,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const { data: documents, error: docsError } = await supabase
    .from("verification_documents")
    .select("id, doc_type, file_path")
    .eq("contractor_id", contractor_id)
    .is("superseded_at", null);
  if (docsError) {
    return new Response(JSON.stringify({ error: docsError.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // Sequential, not Promise.all: each document holds its full file bytes,
  // a base64 copy, and a JSON request body in memory at once -- processing
  // all of them concurrently exceeded the Edge Function isolate's memory
  // limit on a real 6-document submission.
  for (const doc of documents ?? []) {
    await processDocument(doc, profile);
  }

  return new Response(JSON.stringify({ ok: true, processed: documents?.length ?? 0 }), {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
