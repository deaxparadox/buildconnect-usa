-- Notifications feature: Realtime delivery fix.
--
-- The notifications table was created with `revoke all` (zero direct grants)
-- so that every read goes through the SECURITY DEFINER RPCs.  However,
-- Supabase Realtime (postgres_changes) checks RLS policies at the
-- Realtime server level -- without a SELECT policy the server has no row
-- to deliver, so INSERT events never reach the frontend even though the
-- channel is subscribed.
--
-- Lesson already documented for messages/conversations: the grant alone is
-- not enough; the publication must also be present (done in migration 1).
-- Here the inverse: the publication is present but the RLS policy is missing.
--
-- Adding a SELECT policy enables Realtime delivery while keeping the
-- `revoke all` grant intact -- direct `select * from notifications` still
-- returns zero rows (no column-level SELECT grant to the client), but the
-- Realtime server (which runs with elevated privileges and evaluates RLS)
-- can now deliver the filtered INSERT event to the correct user.

create policy "Users can view own notifications"
on public.notifications
for select
using (user_id = auth.uid());
