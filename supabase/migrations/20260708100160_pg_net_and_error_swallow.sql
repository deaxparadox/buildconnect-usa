create extension if not exists pg_net;

create or replace function public.notify_verification_ai_check()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  webhook_secret text;
begin
  begin
    select decrypted_secret into webhook_secret
    from vault.decrypted_secrets
    where name = 'ai_check_webhook_secret'
    limit 1;

    perform net.http_post(
      url := 'https://vvrctvncvwpuxvsehkqq.supabase.co/functions/v1/verify-documents-ai',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'X-Webhook-Secret', webhook_secret
      ),
      body := jsonb_build_object('contractor_id', new.id)
    );
  exception when others then
    -- This notification is a best-effort side effect for an optional AI
    -- hint -- it must NEVER be able to block or roll back the actual
    -- verification submission. Log and swallow any failure here (missing
    -- extension, network issue, anything) rather than letting it propagate.
    raise warning 'notify_verification_ai_check failed (non-fatal): %', SQLERRM;
  end;
  return new;
end; $$;
