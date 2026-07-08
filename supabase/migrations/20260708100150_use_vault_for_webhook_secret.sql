create or replace function public.notify_verification_ai_check()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  webhook_secret text;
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
  return new;
end; $$;
