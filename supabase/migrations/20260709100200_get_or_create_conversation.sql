create or replace function public.get_or_create_conversation(other_user_id uuid)
returns uuid
language plpgsql security definer set search_path=public as $$
declare
  me uuid := auth.uid();
  a uuid;
  b uuid;
  conv_id uuid;
begin
  if me is null then
    raise exception 'must be signed in to start a conversation';
  end if;

  if other_user_id = me then
    raise exception 'cannot start a conversation with yourself';
  end if;

  if not exists (select 1 from public.profiles where id = other_user_id) then
    raise exception 'contractor not found';
  end if;

  if me < other_user_id then
    a := me;
    b := other_user_id;
  else
    a := other_user_id;
    b := me;
  end if;

  -- Genuinely race-safe: two simultaneous calls for the same pair both
  -- attempt this insert, the second hits ON CONFLICT DO NOTHING instead of
  -- throwing a unique-constraint error, and the re-select below finds the
  -- row regardless of which call actually created it.
  insert into public.conversations (user_a_id, user_b_id)
  values (a, b)
  on conflict (user_a_id, user_b_id) do nothing;

  select id into conv_id from public.conversations
  where user_a_id = a and user_b_id = b;

  return conv_id;
end; $$;

revoke execute on function public.get_or_create_conversation(uuid) from public, anon;
grant execute on function public.get_or_create_conversation(uuid) to authenticated;
