-- Realtime messaging, sub-project "messaging" of Week 2.
-- See docs/specs/2026-07-09-messaging.md.

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (length(trim(body)) > 0),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.messages (conversation_id, created_at);

alter table public.messages enable row level security;
revoke all on public.messages from anon, authenticated;

grant select, insert on public.messages to authenticated;

-- Same column-scoped-grant reasoning as Task 1: without this, a recipient
-- marking a message read (an UPDATE they ARE allowed to perform on that row)
-- could rewrite `body` in the same statement -- silently altering what the
-- sender appeared to have said.
grant update (read_at) on public.messages to authenticated;

create policy "Participants can view messages in their conversations"
on public.messages for select
using (
  exists (
    select 1 from public.conversations
    where id = messages.conversation_id
      and (user_a_id = auth.uid() or user_b_id = auth.uid())
  )
);

create policy "Participants can send messages in their conversations"
on public.messages for insert
with check (
  sender_id = auth.uid()
  and exists (
    select 1 from public.conversations
    where id = messages.conversation_id
      and (user_a_id = auth.uid() or user_b_id = auth.uid())
  )
);

create policy "Recipients can mark messages read"
on public.messages for update
using (
  sender_id <> auth.uid()
  and exists (
    select 1 from public.conversations
    where id = messages.conversation_id
      and (user_a_id = auth.uid() or user_b_id = auth.uid())
  )
);

-- last_message_at is denormalized on conversations for cheap inbox sorting.
-- Kept in sync by a trigger, not client discipline -- matches this
-- project's standing pattern of never trusting the client to keep derived
-- state correct. SECURITY DEFINER so the UPDATE it performs isn't blocked
-- by conversations' own column-scoped grant (which doesn't include
-- last_message_at for authenticated) -- functions run as their owner's
-- privileges, not the caller's.
create or replace function public.update_conversation_last_message_at()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  update public.conversations
  set last_message_at = new.created_at
  where id = new.conversation_id;
  return new;
end; $$;

create trigger trg_update_conversation_last_message_at
after insert on public.messages
for each row execute function public.update_conversation_last_message_at();

-- Postgres Changes delivers nothing for a table until it's added to this
-- publication -- a separate step from RLS/grants, easy to forget, and
-- must be in a migration rather than a manual dashboard toggle.
alter publication supabase_realtime add table public.conversations;
alter publication supabase_realtime add table public.messages;
