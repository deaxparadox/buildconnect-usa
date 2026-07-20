-- Notifications feature, step 1 of 3: core table.
-- See docs/specs/2026-07-18-notifications.md.

create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  type       text not null,
  title      text not null,
  body       text,
  link       text,
  is_read    boolean not null default false,
  created_at timestamptz not null default now()
);

-- Partial index: only unread rows; keeps get_unread_notification_count() fast
-- even when the table grows large.
create index notifications_user_unread_idx
  on public.notifications (user_id, created_at desc)
  where not is_read;

alter table public.notifications enable row level security;

-- Zero direct grants -- RPC-only, same standing pattern as project_likes,
-- project_comments, project_saves.  Supabase auto-grants anon/authenticated
-- on every new public-schema table, so an explicit revoke is required.
revoke all on public.notifications from anon, authenticated;

-- Postgres Changes (Realtime) delivers nothing for a table until it is added
-- to supabase_realtime.  Same lesson already captured for messages.
alter publication supabase_realtime add table public.notifications;
