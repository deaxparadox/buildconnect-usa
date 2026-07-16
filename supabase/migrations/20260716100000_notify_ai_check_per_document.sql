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
