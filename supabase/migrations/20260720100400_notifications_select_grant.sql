-- Notifications feature: grant SELECT to authenticated for Realtime delivery.
--
-- Root cause: `revoke all` (migration 1) removed SELECT privilege. Supabase
-- Realtime's postgres_changes checks BOTH the privilege layer AND the RLS
-- policy before delivering an INSERT event to a subscriber. With no SELECT
-- privilege, the privilege check fails first and the event is never delivered
-- -- the RLS SELECT policy added in migration 4 alone is not enough.
--
-- Fix: grant SELECT back to authenticated. Security is maintained by the
-- existing RLS policy ("Users can view own notifications", migration 4) --
-- a direct `select * from notifications` still returns only the caller's
-- own rows. INSERT / UPDATE / DELETE remain blocked (no grant added for those).
--
-- This matches the pattern already established by the messages table
-- (grant select, insert on public.messages to authenticated + RLS policies)
-- which is the table whose Realtime subscription works correctly today.

grant select on public.notifications to authenticated;
