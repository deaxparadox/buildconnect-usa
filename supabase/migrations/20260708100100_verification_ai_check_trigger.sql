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
