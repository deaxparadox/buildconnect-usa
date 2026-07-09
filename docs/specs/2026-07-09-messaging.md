# Realtime Messaging — Design Spec

**Date:** 2026-07-09
**Status:** Approved by Melvin's proxy (Rahul) after live design discussion — see conversation history for full reasoning behind each decision below.

## What this is

Week 2's core networking feature: contractors message each other directly inside the app. This is also the intended path for revealing contact info (phone/email) — the PII security fix locked those columns to owner/admin-only, and the public profile page currently shows a placeholder ("shared once you're connected — messaging is launching soon") in place of a real reveal mechanism. This spec closes that placeholder.

Sequencing note: this is being built **before** Stripe memberships (deliberately reversed from the original Week 2 order in `V1-DECISIONS-AND-SCOPE.md`), so the core product loop (find → message → connect) is real and testable before payment gating is layered on top. Directory-visibility and messaging-access gating by membership tier is explicitly deferred to the Stripe sub-project, once both things being gated actually exist.

## Scope decisions (locked in during design discussion)

1. **Open messaging — no connection-request gate.** Any signed-in contractor can message any other directly. A lightweight request/accept gate may be added later if Melvin asks for it after seeing real usage; the schema below doesn't preclude adding one.
2. **1:1 conversations only.** No group chat in V1. See "Future extension" below for the upgrade path if this changes.
3. **Contact-info reveal is explicit and owner-controlled.** Contact info never reveals automatically. Each side has their own "Share my contact info" action; sharing is one-directional per person (I share mine independently of whether they've shared theirs) and reads the *live* value from `contractor_profiles`, not a frozen snapshot — if the sharer later updates their phone/email, the other person automatically sees the current value with no re-share step needed.
4. **Read receipts and unread counts are required** — without them there's no way to know a message is pending.
5. **No admin visibility into conversations.** Unlike verification documents, there's no legitimate reason for an admin to read private messages between contractors — this table gets no admin bypass at all.

## Data model

### `conversations`

```sql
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
```

- `user_a_id`/`user_b_id` reference `profiles(id)` (which is a 1:1 mirror of `auth.users.id`), not `contractor_profiles.id` — messaging is a person-to-person concept, independent of the business/company profile. The UI joins to `contractor_profiles` (via its `user_id` column) purely to display company name/logo for each side.
- `user_a_id < user_b_id` is enforced so a pair always has exactly one row regardless of who initiated — prevents duplicate reversed-pair conversations.
- `contact_shared_by_a_at`/`_by_b_at`: null = not shared yet. Set only by the matching side's own action (enforced by a trigger, same pattern as `protect_contractor_status_columns` — a user can set their own column but never the other side's).
- `last_message_at`: denormalized for cheap inbox sorting; kept in sync by an `after insert on messages` trigger, not client discipline — matches this project's standing pattern of never trusting the client to keep derived state correct.

### `messages`

```sql
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (length(trim(body)) > 0),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.messages (conversation_id, created_at);
```

- `read_at`: null = unread. Set only by the recipient (the participant who is NOT `sender_id`), never by the sender.
- `body` non-empty check prevents whitespace-only messages at the DB level (mirrors a client-side check, but the DB is the real boundary per this project's "never trust client input" rule).

## RLS (the actual security boundary)

**Critical rule underlying everything below: RLS gates rows, not columns.** A Postgres `UPDATE` policy with no explicit `WITH CHECK` reuses its `USING` clause for both — and neither clause can express "this role may write column X but not column Y" on a row it's otherwise permitted to touch. Only a column-level `GRANT`/`REVOKE` can do that. This is the exact bug class that already bit `contractor_profiles` (the PII fix), and it recurs here: a row-level-only policy on `conversations`/`messages` would let a participant rewrite *any* column on a row they're allowed to update — including `user_a_id`/`user_b_id` (reassigning the conversation to a stranger, leaking the whole thread) or another sender's `body` (silently rewriting what they said, under cover of "marking as read"). Every `UPDATE` policy below is paired with a column-scoped grant for exactly this reason.

**`conversations`:**
- `SELECT`: `auth.uid() = user_a_id OR auth.uid() = user_b_id`. No admin policy — admins get no special access to this table at all.
- `UPDATE`: row-level policy is the same participant check, but `authenticated`'s table-level `UPDATE` grant is revoked and replaced with a column-scoped grant covering *only* `contact_shared_by_a_at, contact_shared_by_b_at`: `REVOKE UPDATE ON conversations FROM authenticated; GRANT UPDATE (contact_shared_by_a_at, contact_shared_by_b_at) ON conversations TO authenticated;`. A participant physically cannot touch `user_a_id`/`user_b_id`/`last_message_at`/`created_at` via any client-issued `UPDATE`, regardless of what the row-level policy would otherwise permit. The ownership trigger (only set your *own* side's timestamp, never the other's) still applies on top of this.
- `INSERT`: no policy, and no `INSERT` grant to `authenticated` at all — only `get_or_create_conversation()` (a `SECURITY DEFINER` RPC running as the table owner) can create rows. Spelled out explicitly in the migration's comments so a later "helpful" `INSERT` policy doesn't silently reopen direct creation and bypass the pair-ordering/dedup logic inside the RPC.

**`messages`:**
- `SELECT`: only if the caller is a participant in the parent conversation — checked via a subquery against `conversations` (one hop, not a join table, matching the "Approach B" schema shape): `EXISTS (SELECT 1 FROM conversations WHERE id = messages.conversation_id AND (user_a_id = auth.uid() OR user_b_id = auth.uid()))`.
- `INSERT`: `sender_id = auth.uid()` AND the same participant check as above.
- `UPDATE` (marking as read): row-level policy is `auth.uid() != sender_id` AND the same participant check (a sender cannot mark their own message read — that would defeat the read receipt's meaning) — but same column-grant treatment as `conversations`: `REVOKE UPDATE ON messages FROM authenticated; GRANT UPDATE (read_at) ON messages TO authenticated;`. A recipient marking a message read physically cannot touch `body` (or any other column) in that same statement.

Realtime (Postgres Changes) subscriptions on both tables inherit these same RLS policies automatically once enabled — confirmed against current Supabase docs that RLS enforcement for Postgres Changes is automatic, not a separate opt-in. There is a real, separate step required, though: each table must be explicitly added to the `supabase_realtime` publication (`alter publication supabase_realtime add table conversations, messages;`) or no realtime events fire for anyone, regardless of RLS — this is a "messaging won't feel live" functionality gap if forgotten, not a security hole, but it's an easy step to miss and must be in the migration, not left as a manual dashboard click.

## RPCs

### `get_or_create_conversation(other_user_id uuid) returns uuid`

Normalizes `(auth.uid(), other_user_id)` into ordered `(user_a_id, user_b_id)`, then performs `insert into conversations (user_a_id, user_b_id) values (...) on conflict (user_a_id, user_b_id) do nothing`, followed by a `select id from conversations where user_a_id = ... and user_b_id = ...` to fetch the row regardless of whether this call's insert succeeded or a concurrent call's did. This is genuinely race-safe — a naive "select, then insert if not found" has a TOCTOU window where two simultaneous calls can both miss the select and one throws on the unique constraint; `on conflict do nothing` + re-select closes that window. `SECURITY DEFINER` so it can perform the ordered insert without the client needing to reason about ordering itself.

Guards before attempting the upsert: reject `other_user_id = auth.uid()` with a clear "can't message yourself" error (rather than letting it fall through to the `user_a_id < user_b_id` check constraint's generic violation error), and reject a nonexistent `other_user_id` with a clear "contractor not found" error (the `profiles` foreign key would also catch this, but a clean error here beats a raw FK-violation message).

### `get_shared_contact_info(target_conversation_id uuid) returns table(phone text, email text)`

Returns the *other* participant's current `contractor_profiles.phone`/`email` — but only if (a) the caller is actually a participant in that conversation, and (b) the other side has set their `contact_shared_by_*_at`. `SECURITY DEFINER`, following this codebase's established pattern for exposing an otherwise-column-locked field under a specific controlled condition (same shape as `get_own_contractor_profile()` and `admin_get_verification_detail()`). Reads live from `contractor_profiles` each call — not a stored/frozen copy — so an update to the sharer's phone/email is immediately visible to anyone they've already shared with, no re-share action required.

If the other side hasn't shared, returns no rows (not an error) — the frontend treats an empty result as "not shared yet."

## Realtime delivery

Each open conversation view subscribes to Postgres Changes on `messages` filtered to `conversation_id = <this one>`. The inbox list subscribes to Postgres Changes on `conversations` filtered to rows where the current user is a participant, so new incoming conversations appear without a page refresh. Both rely entirely on the RLS policies above for correctness — a user physically cannot receive a realtime event for a conversation/message they're not RLS-permitted to read.

Chosen over Supabase's Broadcast mechanism because Broadcast is recommended for high-frequency ephemeral data (typing indicators, cursors) — actual persisted chat messages are exactly the case Postgres Changes is meant for, and this app's scale (a regional contractor network) is nowhere near the concurrent-subscriber count where Postgres Changes becomes the wrong choice.

## Read receipts & unread counts

- **Marking read:** when a contractor opens a conversation, the client issues `UPDATE messages SET read_at = now() WHERE conversation_id = $1 AND sender_id != auth.uid() AND read_at IS NULL`. The sender sees the update arrive live via their own subscription to the same conversation — "seen" state appears without a separate read-receipts table.
- **Unread counts:** computed on read, not stored — `COUNT(*) FROM messages WHERE sender_id != auth.uid() AND read_at IS NULL`, grouped by `conversation_id` for a per-conversation badge or summed for a total nav-bar badge. No counter column to keep in sync; always reflects ground truth.

## Frontend

**Entry point:** `/contractor/$slug`'s existing placeholder text is replaced with a real "Message" button that calls `get_or_create_conversation()` and navigates to the resulting conversation.

**New routes:**
- `/dashboard/messages` — inbox: conversations sorted by `last_message_at` descending, each row showing the other participant's company name/logo (joined via `contractor_profiles.user_id`), a last-message preview, and an unread badge.
- `/dashboard/messages/$conversationId` — the thread itself: messages in chronological order, a compose box, and a "Share my contact info" button (hidden once the current user has already shared). A pinned block at the top shows the current user's own contact info always, and the other participant's contact info only if `get_shared_contact_info()` returns a row.

**Header/nav:** the existing site header (`__root.tsx`) gets a "Messages" link with the same total-unread badge, alongside the existing Dashboard/Sign out links.

## Error handling

- **Simultaneous conversation-start race:** handled by `get_or_create_conversation()`'s `on conflict do nothing` + re-select (see RPCs above) — genuinely race-safe, not just ordering-based.
- **Empty/whitespace-only message:** rejected client-side and by the DB `check` constraint.
- **Failed send (network error):** a toast error surfaces and the draft text is preserved in the compose box for retry — never silently cleared or lost. On success the draft clears and the sent message appears once the insert round-trips (via query refetch, reinforced by the same realtime subscription). This is a simpler pattern than true per-message optimistic rendering with individual retry state, chosen deliberately for consistency with how every other form in this app already handles submission (admin approve/reject, profile save) — not an oversight.

## Testing approach

Consistent with this project's established method (no automated test suite): hostile-client scripting plus a real browser walkthrough. The hostile-client pass must specifically include, not just the obvious cross-user read/write checks:
- Attempt `UPDATE conversations SET user_b_id = <third-party-id>` as a real participant — expect a permission-denied error (column-grant rejection), not a silent success.
- Attempt `UPDATE messages SET body = '...'` as the recipient while marking a message read — expect a permission-denied error on `body` specifically, confirming the column grant, not just the row-level policy.
- Confirm a user cannot mark their own sent message as read, or set the *other* side's `contact_shared_by_*_at`.
- Confirm `get_shared_contact_info()` returns no rows until the other side has actually shared.
- Confirm `get_or_create_conversation(auth.uid())` (messaging yourself) is rejected cleanly.

Plus a real browser walkthrough: two contractors message each other, read receipts and unread badges update live, contact-info share works independently in each direction, inbox list updates live on a new incoming conversation.

## Out of scope (explicitly deferred)

- **Group conversations.** If needed later, the upgrade path is additive: introduce a `conversation_participants` join table, migrate each existing 2-column conversation into two participant rows, and swap the RLS policies to check via the join table instead of the two fixed columns. Not a rewrite.
- **Connection-request gate before messaging is allowed.** Can be added later as a pending/accepted state in front of message-sending, without changing the underlying `conversations`/`messages` shape.
- **Time-limited contact-info visibility** (e.g. "shared info expires after 30 days, must re-share"). Not needed now; the live-read design (`get_shared_contact_info()` always reflecting current data) makes this a small addition later — an expiry timestamp check in the RPC — not a redesign.
- **Membership-tier gating of who can message whom or see the directory.** Deferred to the upcoming Stripe memberships sub-project, once both directory access and messaging exist to actually gate.
- **Block/report and abuse handling.** Open messaging with no way to block or report a contractor is a real harassment vector once real users are on the platform. Acceptable to ship without for an initial V1 test, but this should go on the iteration list explicitly, not be silently absent — likely one of the first things Melvin asks for once real usage starts.
- **Rate-limiting on conversation/message creation.** No spam protection in V1 (relying on messaging likely being paywalled once Stripe lands as a natural deterrent — see the sequencing note above). Worth revisiting if abuse shows up before Stripe ships.
- **Editing or unsending a sent message.** Not built, and intentionally so for V1 (simpler moderation/audit story) — not an oversight.
