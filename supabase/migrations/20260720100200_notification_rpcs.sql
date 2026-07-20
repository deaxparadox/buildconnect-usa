-- Notifications feature, step 3 of 3: read/write RPCs for the frontend.
-- See docs/specs/2026-07-18-notifications.md.
--
-- All RPCs are SECURITY DEFINER + zero direct grants, consistent with
-- every other RPC in this codebase.

-- ── get_my_notifications ───────────────────────────────────────────────────
-- Returns the 50 most recent notifications for the calling user.
-- Used by the NotificationBell dropdown on open.

create or replace function public.get_my_notifications()
returns table (
  id         uuid,
  type       text,
  title      text,
  body       text,
  link       text,
  is_read    boolean,
  created_at timestamptz
)
language sql security definer set search_path=public stable as $$
  select id, type, title, body, link, is_read, created_at
  from public.notifications
  where user_id = auth.uid()
  order by created_at desc
  limit 50;
$$;

revoke execute on function public.get_my_notifications() from public, anon, authenticated;
grant execute on function public.get_my_notifications() to authenticated;

-- ── get_unread_notification_count ─────────────────────────────────────────
-- Returns the unread notification count for the bell badge.
-- Uses the partial index notifications_user_unread_idx for speed.

create or replace function public.get_unread_notification_count()
returns bigint
language sql security definer set search_path=public stable as $$
  select count(*)
  from public.notifications
  where user_id = auth.uid()
    and not is_read;
$$;

revoke execute on function public.get_unread_notification_count() from public, anon, authenticated;
grant execute on function public.get_unread_notification_count() to authenticated;

-- ── mark_all_notifications_read ───────────────────────────────────────────
-- Marks every unread notification for the calling user as read.
-- Called automatically when the dropdown is opened.

create or replace function public.mark_all_notifications_read()
returns void
language sql security definer set search_path=public as $$
  update public.notifications
  set is_read = true
  where user_id = auth.uid()
    and not is_read;
$$;

revoke execute on function public.mark_all_notifications_read() from public, anon, authenticated;
grant execute on function public.mark_all_notifications_read() to authenticated;

-- ── mark_notification_read ────────────────────────────────────────────────
-- Marks a single notification as read.
-- The WHERE user_id = auth.uid() guard means a user can only mark their
-- own notifications -- attempting to mark someone else's is a silent no-op
-- rather than an error (matches the pattern used by other write RPCs here).

create or replace function public.mark_notification_read(p_notification_id uuid)
returns void
language sql security definer set search_path=public as $$
  update public.notifications
  set is_read = true
  where id = p_notification_id
    and user_id = auth.uid();
$$;

revoke execute on function public.mark_notification_read(uuid) from public, anon, authenticated;
grant execute on function public.mark_notification_read(uuid) to authenticated;
