// notify-waitlist
//
// Sends a launch-announcement email (via Resend) to a chosen subset of
// waitlist_signups rows, then marks the successfully-sent ones notified.
// See docs/specs/2026-07-21-waitlist.md.
//
// Deliberately does NOT use a service-role client anywhere in this file --
// every DB read/write goes through the calling admin's own forwarded JWT
// and the existing/new RPCs (has_role, admin_list_waitlist,
// admin_mark_waitlist_notified), which already enforce admin-only access
// themselves. This is an intentional deviation from
// create-checkout-session/verify-documents-ai's service-role-client
// pattern -- see the spec's Global Constraints.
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
const SUPABASE_ANON_KEY = requireEnv("SUPABASE_ANON_KEY");
const RESEND_API_KEY = requireEnv("RESEND_API_KEY");
const WAITLIST_FROM_EMAIL = requireEnv("WAITLIST_FROM_EMAIL");

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

interface WaitlistRow {
  id: string;
  name: string;
  email: string;
  city: string;
  state: string;
  notified_at: string | null;
}

function substitute(template: string, row: WaitlistRow): string {
  return template
    .replaceAll("{name}", row.name)
    .replaceAll("{city}", row.city)
    .replaceAll("{state}", row.state);
}

async function sendEmail(to: string, text: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: WAITLIST_FROM_EMAIL,
      to,
      subject: "BuildConnect USA has launched in your area!",
      text,
    }),
  });
  if (!res.ok) {
    const body = await res.text();
    return { ok: false, error: `Resend API error ${res.status}: ${body}` };
  }
  return { ok: true };
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return jsonResponse({ error: "unauthorized" }, 401);
  }

  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });

  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) {
    return jsonResponse({ error: "unauthorized" }, 401);
  }

  const { data: isAdmin, error: roleError } = await userClient.rpc("has_role", {
    _user_id: userData.user.id,
    _role: "admin",
  });
  if (roleError || !isAdmin) {
    return jsonResponse({ error: "only an admin can send waitlist notifications" }, 403);
  }

  let ids: string[];
  let message: string;
  try {
    const body = await req.json();
    ids = body.ids;
    message = body.message;
  } catch {
    return jsonResponse({ error: "invalid JSON body" }, 400);
  }
  if (!Array.isArray(ids) || ids.length === 0 || typeof message !== "string" || !message.trim()) {
    return jsonResponse({ error: "ids (non-empty array) and message (non-empty string) are required" }, 400);
  }

  const { data: allRows, error: listError } = await userClient.rpc("admin_list_waitlist");
  if (listError) {
    return jsonResponse({ error: listError.message }, 500);
  }

  const rows: WaitlistRow[] = (allRows ?? []).filter((r: WaitlistRow) => ids.includes(r.id));

  const results: { id: string; status: "sent" | "failed"; error?: string }[] = [];
  for (const row of rows) {
    const personalized = substitute(message, row);
    const sendResult = await sendEmail(row.email, personalized);
    if (sendResult.ok) {
      results.push({ id: row.id, status: "sent" });
    } else {
      results.push({ id: row.id, status: "failed", error: sendResult.error });
    }
  }

  const sentIds = results.filter((r) => r.status === "sent").map((r) => r.id);
  if (sentIds.length > 0) {
    const { error: markError } = await userClient.rpc("admin_mark_waitlist_notified", { p_ids: sentIds });
    if (markError) {
      return jsonResponse({ error: `emails sent but failed to update notified status: ${markError.message}`, results }, 500);
    }
  }

  return jsonResponse({ results }, 200);
});
