-- Realtime messaging, sub-project "messaging" of Week 2.
-- See docs/specs/2026-07-09-messaging.md.

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_a_id uuid not null references public.profiles(id) on delete cascade,
  user_b_id uuid not null references public.profiles(id) on delete cascade,
  contact_shared_by_a_at timestamptz,
  contact_shared_by_b_at timestamptz,
  last_message_at timestamptz,
  created_at timestamptz not null default now(),
  constraint conversations_ordered_pair check (user_a_id < user_b_id),
  constraint conversations_unique_pair unique (user_a_id, user_b_id)
);

alter table public.conversations enable row level security;

-- This project's Supabase instance auto-exposes new public-schema tables to
-- anon/authenticated regardless of a migration's own GRANT statements
-- (confirmed independently during the AI-check sub-project) -- omitting a
-- grant is NOT the same as denying it. Revoke everything first, then grant
-- back exactly what's needed.
revoke all on public.conversations from anon, authenticated;

grant select on public.conversations to authenticated;

-- Column-scoped, not table-scoped: RLS policies below gate WHICH ROWS an
-- authenticated user can target, but RLS cannot restrict which COLUMNS a
-- permitted UPDATE touches -- with no WITH CHECK, Postgres reuses USING for
-- both, and neither can express "write column X but not column Y." Without
-- this column grant, a participant could UPDATE user_a_id/user_b_id on their
-- own conversation row to point at a third party, leaking the whole thread
-- to a stranger. This is the exact bug class that already hit
-- contractor_profiles (the PII fix) -- same fix here.
grant update (contact_shared_by_a_at, contact_shared_by_b_at)
  on public.conversations to authenticated;

-- No INSERT grant to authenticated at all -- Task 3's get_or_create_conversation()
-- RPC (SECURITY DEFINER, running as the table owner) is the only way a row
-- can be created. Do not add an INSERT policy or grant here "for convenience"
-- in a future migration -- it would bypass the RPC's pair-ordering/dedup logic.

create policy "Participants can view their conversations"
on public.conversations for select
using (auth.uid() = user_a_id or auth.uid() = user_b_id);

create policy "Participants can update their conversations"
on public.conversations for update
using (auth.uid() = user_a_id or auth.uid() = user_b_id);

-- Even within the granted columns, a participant must only be able to set
-- THEIR OWN contact_shared_by_*_at, never the other side's -- same pattern
-- as protect_contractor_status_columns.
create or replace function public.protect_conversation_contact_share_columns()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.contact_shared_by_a_at is distinct from old.contact_shared_by_a_at
     and auth.uid() is distinct from old.user_a_id then
    raise exception 'only user_a can set contact_shared_by_a_at';
  end if;
  if new.contact_shared_by_b_at is distinct from old.contact_shared_by_b_at
     and auth.uid() is distinct from old.user_b_id then
    raise exception 'only user_b can set contact_shared_by_b_at';
  end if;
  return new;
end; $$;

create trigger trg_protect_conversation_contact_share
before update on public.conversations
for each row execute function public.protect_conversation_contact_share_columns();
