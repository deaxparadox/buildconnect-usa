-- Realtime messaging, sub-project "messaging" of Week 2.
-- See docs/specs/2026-07-09-messaging.md, Task 4.
--
-- The ONLY path by which one contractor can ever see another's phone/email.
-- contractor_profiles.phone/email have had SELECT revoked from `authenticated`
-- entirely since the earlier PII-scraping fix (20260706120100_security_fixes.sql,
-- FIX 3) -- this RPC punches one narrow, controlled hole in that lockdown:
-- reveal the OTHER participant's contact info in a conversation, but only
-- once THAT participant has explicitly shared (their own
-- contact_shared_by_*_at is set), never on the caller's own share, and never
-- to a non-participant.

create or replace function public.get_shared_contact_info(target_conversation_id uuid)
returns table (phone text, email text)
language plpgsql security definer set search_path=public stable as $$
declare
  me uuid := auth.uid();
  conv record;
begin
  select * into conv from public.conversations where id = target_conversation_id;

  if conv is null then
    return; -- no such conversation -- zero rows, not an error
  end if;

  if me is distinct from conv.user_a_id and me is distinct from conv.user_b_id then
    raise exception 'not a participant in this conversation';
  end if;

  if me = conv.user_a_id then
    if conv.contact_shared_by_b_at is null then
      return; -- the other side hasn't shared yet -- zero rows, not an error
    end if;
    return query
      select cp.phone, cp.email from public.contractor_profiles cp
      where cp.user_id = conv.user_b_id;
  else
    if conv.contact_shared_by_a_at is null then
      return;
    end if;
    return query
      select cp.phone, cp.email from public.contractor_profiles cp
      where cp.user_id = conv.user_a_id;
  end if;
end; $$;

revoke execute on function public.get_shared_contact_info(uuid) from public, anon;
grant execute on function public.get_shared_contact_info(uuid) to authenticated;
