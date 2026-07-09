# Realtime Messaging Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build 1:1 realtime messaging between contractors, including read receipts, unread counts, and an explicit owner-controlled contact-info reveal — closing the "messaging is launching soon" placeholder on the public profile page.

**Architecture:** Two new Postgres tables (`conversations`, `messages`) with RLS as the security boundary, two `SECURITY DEFINER` RPCs (create-or-fetch a conversation, read shared contact info), Supabase Postgres Changes for live delivery, and three new/modified frontend surfaces (inbox route, thread route, entry point + nav badge).

**Tech Stack:** Supabase Postgres + RLS + Realtime (Postgres Changes), `@supabase/supabase-js@^2.108.2`, TanStack Start/Router `^1.167`/`^1.168`, `@tanstack/react-query@^5.83`, bun.

## Global Constraints

- **RLS gates rows, not columns.** Every `UPDATE` policy in this plan is paired with a column-scoped `GRANT`/`REVOKE` — never rely on a row-level policy alone to restrict which columns a permitted `UPDATE` can touch. This is the exact bug class that already bit `contractor_profiles`.
- **This Supabase project auto-exposes new `public`-schema tables to `anon`/`authenticated`** regardless of what a migration's own `GRANT` statements say (a pre-cutover platform default, independently confirmed earlier in this project). Every new table's migration must start with an explicit `revoke all on <table> from anon, authenticated;` before granting back exactly what's needed — never rely on omitting a grant.
- **No admin bypass on `conversations`/`messages`.** Unlike verification documents, there is no legitimate reason for an admin to read private messages — no admin policy, no admin-checking RPC path, anywhere in this feature.
- **`conversations` has no `INSERT` policy or grant for `authenticated` at all.** Only `get_or_create_conversation()` (running `SECURITY DEFINER` as the table owner) may create a row. This must stay true after every migration in this plan — don't add a permissive `INSERT` policy "for convenience."
- **`get_or_create_conversation()` must be genuinely race-safe**: `insert ... on conflict (user_a_id, user_b_id) do nothing` followed by a re-`select`, not a naive look-up-then-insert.
- **`get_shared_contact_info()` reads live from `contractor_profiles.phone`/`email`** on every call — never store or cache a copy of the shared value.
- **Both tables must be added to the `supabase_realtime` publication inside a migration** (`alter publication supabase_realtime add table ...`) — this is a separate step from RLS/grants and Postgres Changes delivers nothing without it, regardless of how correct the RLS is.
- **`(supabase as any)` is the established cast pattern** for any table/RPC not yet in generated `src/integrations/supabase/types.ts` — used throughout this codebase, not a workaround to "fix."
- **This codebase has no automated test runner.** DB/RPC correctness is verified with direct hostile-client script calls using the anon/publishable key only; frontend correctness via `bun run dev` and a real browser.
- **Every migration goes in `supabase/migrations/` with a `YYYYMMDDHHMMSS_description.sql` filename; once applied via `supabase db push`, never edited — fix with a new migration.** The user runs `supabase db push` themselves, never the agent — pause with status `NEEDS_CONTEXT` after writing a migration and ask the user to run it.

---

### Task 1: `conversations` table

**Files:**
- Create: `supabase/migrations/20260709100000_conversations_table.sql`

**Interfaces:**
- Produces: table `public.conversations(id uuid, user_a_id uuid, user_b_id uuid, contact_shared_by_a_at timestamptz, contact_shared_by_b_at timestamptz, last_message_at timestamptz, created_at timestamptz)`. `authenticated` gets `SELECT` (RLS-gated to participants) and column-scoped `UPDATE` on `contact_shared_by_a_at`/`contact_shared_by_b_at` only. No `INSERT` grant to `authenticated` — only a later `SECURITY DEFINER` RPC (Task 3) can create rows.

- [ ] **Step 1: Write the migration**

```sql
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
```

- [ ] **Step 2: Ask the user to apply the migration**

Tell the user: "Migration written. Please run `supabase db push` and let me know once it's applied." Wait for confirmation before continuing. Report status `NEEDS_CONTEXT` if you reach this point without confirmation yet.

- [ ] **Step 3: Verify as a hostile client**

Write a throwaway Node script (run from repo root for `node_modules` resolution, delete after use, anon/publishable key only — no service-role key) that:

1. Signs up two fresh test contractors (`messaging-task1-a-<timestamp>@rahul-test-buildconnect.dev`, `messaging-task1-b-<timestamp>@rahul-test-buildconnect.dev`, password `TestPass123!`), each with a minimal `contractor_profiles` row (owner-authenticated insert, using existing owner RLS).
2. As contractor A, attempt a direct `INSERT` into `conversations` (`user_a_id`/`user_b_id` set to A and B's ids, ordered correctly) — expect a permission error (no `INSERT` grant exists for `authenticated`).
3. As the `service_role`-equivalent path is unavailable to you, instead directly insert a `conversations` row using contractor A's own session by temporarily granting `INSERT` is not possible from a hostile client — skip to step 4 by having contractor A call `get_or_create_conversation` — **wait, that RPC doesn't exist until Task 3.** For this task's verification, create the test row using the **anon key signed in as contractor A**, but since `INSERT` is correctly blocked, there is no way to create a row without the RPC. **Instead**: verify the negative case only in this task (INSERT blocked for both A and a fully unauthenticated anon-role client), and defer the "read/update your own real conversation" checks to Task 3's verification, once a conversation can actually exist. Confirm:
   - Contractor A: `INSERT` blocked (permission error, not an RLS-violation error — confirming it's a grant-level block, not merely an RLS block).
   - Anon (no session): `INSERT` blocked the same way.
   - Contractor A: `SELECT * FROM conversations` returns an empty array (no rows exist yet, and even if one did, RLS would restrict it) — confirm no error, just empty.

Expected: all 3 checks pass exactly as described above. Leave the test contractor rows in the DB as inert artifacts (established convention).

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260709100000_conversations_table.sql
git commit -m "Add conversations table with column-scoped contact-share grants"
```

---

### Task 2: `messages` table + realtime publication

**Files:**
- Create: `supabase/migrations/20260709100100_messages_table.sql`

**Interfaces:**
- Consumes: table `public.conversations` (Task 1).
- Produces: table `public.messages(id uuid, conversation_id uuid, sender_id uuid, body text, read_at timestamptz, created_at timestamptz)`. `authenticated` gets `SELECT`/`INSERT` (RLS-gated) and column-scoped `UPDATE` on `read_at` only. Both `conversations` and `messages` are added to the `supabase_realtime` publication.

- [ ] **Step 1: Write the migration**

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
```

- [ ] **Step 2: Ask the user to apply the migration**

Tell the user: "Migration written. Please run `supabase db push` and let me know once it's applied." Wait for confirmation. Report `NEEDS_CONTEXT` if you reach this point without it.

- [ ] **Step 3: Verify as a hostile client**

Extend the Task 1 throwaway script (or write a new one) using the same two test contractors (A, B):

1. As contractor A, `INSERT INTO messages (conversation_id, sender_id, body) VALUES ('<any-random-uuid>', A.id, 'hello')` — expect a permission or constraint error (no real conversation exists yet, and even a fabricated `conversation_id` should fail the `EXISTS` check in the `INSERT` policy).
2. As anon (no session), attempt any `SELECT`/`INSERT`/`UPDATE` on `messages` — expect permission-denied for all three (table-level grant was fully revoked from `anon`).
3. Confirm (via the Supabase dashboard's Database → Replication page, or `select * from pg_publication_tables where pubname = 'supabase_realtime'` run through the SQL editor by the user, since this session has no direct DB access beyond the anon key) that both `conversations` and `messages` appear in the `supabase_realtime` publication. If you cannot run this query yourself, ask the user to confirm and report back.

Expected: all 3 checks pass. This task cannot yet verify realtime delivery end-to-end or `read_at` column-grant enforcement — those require a real conversation and a real message, both of which need Task 3's RPC. Defer those specific checks to Task 3 and Task 6's verification.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260709100100_messages_table.sql
git commit -m "Add messages table, last_message_at sync trigger, and realtime publication"
```

---

### Task 3: `get_or_create_conversation` RPC

**Files:**
- Create: `supabase/migrations/20260709100200_get_or_create_conversation.sql`

**Interfaces:**
- Consumes: tables `public.conversations`, `public.profiles` (Task 1, pre-existing).
- Produces: `public.get_or_create_conversation(other_user_id uuid) returns uuid` — `SECURITY DEFINER`, callable by `authenticated` only. Later tasks (frontend Task 5/6) call this by name with exactly this one named parameter.

- [ ] **Step 1: Write the migration**

```sql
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
```

- [ ] **Step 2: Ask the user to apply the migration**

Tell the user: "Migration written. Please run `supabase db push` and let me know once it's applied." Wait for confirmation.

- [ ] **Step 3: Verify as a hostile client**

Using the Task 1/2 test contractors (A, B), write/extend a throwaway script that, still using only the anon/publishable key:

1. As contractor A, call `get_or_create_conversation(B.id)` — expect a returned `uuid`, no error.
2. As contractor A, call `get_or_create_conversation(B.id)` again — expect the **same** `uuid` returned (idempotent, not a duplicate row).
3. As contractor B, call `get_or_create_conversation(A.id)` — expect the **same** `uuid` as steps 1/2 (order-independent).
4. As contractor A, call `get_or_create_conversation(A.id)` (messaging themselves) — expect a clean error containing "cannot start a conversation with yourself", not a raw constraint-violation message.
5. As contractor A, call `get_or_create_conversation('00000000-0000-0000-0000-000000000000')` (a syntactically valid but nonexistent UUID) — expect a clean "contractor not found" error.
6. **Race check:** fire two concurrent calls to `get_or_create_conversation(B.id)` from contractor A (e.g. via `Promise.all`) — expect both to resolve successfully with the same `uuid`, no unhandled exception from either.
7. Now that a real conversation exists (from step 1), re-run the deferred Task 1/2 checks: as contractor A, `SELECT * FROM conversations WHERE id = '<conv_id>'` — expect the row visible. As a third, unrelated signed-in contractor C (sign up a fresh one), `SELECT * FROM conversations WHERE id = '<conv_id>'` — expect an empty result (RLS blocks non-participants). As contractor A, attempt `UPDATE conversations SET user_b_id = '<C.id>' WHERE id = '<conv_id>'` — expect a permission error naming the column (confirming the column-scoped grant blocks this, not just an RLS row check).

Expected: all 7 checks pass exactly as described. Leave test data in place.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260709100200_get_or_create_conversation.sql
git commit -m "Add get_or_create_conversation RPC with race-safe upsert"
```

---

### Task 4: `get_shared_contact_info` RPC

**Files:**
- Create: `supabase/migrations/20260709100300_get_shared_contact_info.sql`

**Interfaces:**
- Consumes: tables `public.conversations` (Task 1), `public.contractor_profiles` (pre-existing).
- Produces: `public.get_shared_contact_info(target_conversation_id uuid) returns table(phone text, email text)` — `SECURITY DEFINER`, callable by `authenticated` only. Frontend Task 6 calls this by name.

- [ ] **Step 1: Write the migration**

```sql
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
```

- [ ] **Step 2: Ask the user to apply the migration**

Tell the user: "Migration written. Please run `supabase db push` and let me know once it's applied." Wait for confirmation.

- [ ] **Step 3: Verify as a hostile client**

Using contractors A and B and the conversation created in Task 3's verification:

1. As contractor A, call `get_shared_contact_info('<conv_id>')` — expect **zero rows** (B hasn't shared yet), no error.
2. As contractor A, attempt to directly set the *other* side's share column: `UPDATE conversations SET contact_shared_by_b_at = now() WHERE id = '<conv_id>'` — expect a permission or trigger-raised error (the contact-share trigger from Task 1 must block this even though A now has the column grant, since A is not `user_b_id`).
3. As contractor B, set their own share column: `UPDATE conversations SET contact_shared_by_b_at = now() WHERE id = '<conv_id>'` — expect success.
4. As contractor A, call `get_shared_contact_info('<conv_id>')` again — expect **one row** now, containing B's real `phone`/`email` (whatever was set on B's `contractor_profiles` — use a known test value when creating B's profile so this is verifiable).
5. As a fresh, unrelated contractor C (not a participant), call `get_shared_contact_info('<conv_id>')` — expect an exception ("not a participant"), not zero rows and not data.
6. Update contractor B's `contractor_profiles.phone` to a new value (as B, via the owner's existing update path), then as contractor A call `get_shared_contact_info('<conv_id>')` again — expect the **new** phone value, confirming this reads live, not a frozen snapshot.

Expected: all 6 checks pass exactly as described. Leave test data in place.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260709100300_get_shared_contact_info.sql
git commit -m "Add get_shared_contact_info RPC with live-read contact reveal"
```

---

### Task 5: Inbox route (`/dashboard/messages`)

**Files:**
- Create: `src/routes/_authenticated/dashboard/messages/index.tsx`

**Interfaces:**
- Consumes: tables `public.conversations`, `public.messages` (Tasks 1-2), and `public.contractor_profiles` (pre-existing, joined via `user_id`). `useAuth()` from `src/hooks/use-auth.ts` for the current user's id.
- Produces: the `/dashboard/messages` route. Task 6 links into `/dashboard/messages/$conversationId` from here; Task 7's nav badge and this route's badges share the same unread-count query shape (`sender_id != auth.uid() AND read_at IS NULL`, RLS-scoped).

- [ ] **Step 1: Write the route**

```tsx
import { useEffect, useMemo } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, MessageSquare } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";

export const Route = createFileRoute("/_authenticated/dashboard/messages/")({
  head: () => ({ meta: [{ title: "Messages — BuildConnect USA" }] }),
  component: MessagesInbox,
});

type ConversationRow = {
  id: string;
  user_a_id: string;
  user_b_id: string;
  last_message_at: string | null;
};

type ContractorSummary = {
  user_id: string;
  company_name: string;
  logo_url: string | null;
  slug: string;
};

type MessageRow = {
  conversation_id: string;
  sender_id: string;
  body: string;
  read_at: string | null;
  created_at: string;
};

function MessagesInbox() {
  const { user } = useAuth();
  const myId = user?.id;
  const qc = useQueryClient();

  const { data: conversations, isLoading: loadingConversations } = useQuery({
    queryKey: ["messages_inbox_conversations", myId],
    enabled: !!myId,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("conversations")
        .select("id, user_a_id, user_b_id, last_message_at")
        .order("last_message_at", { ascending: false, nullsFirst: false });
      if (error) throw error;
      return data as ConversationRow[];
    },
  });

  // No client-side filter here (unlike the thread route's per-conversation
  // subscription) -- a participant-OR condition can't be expressed as a
  // single equality filter, so this relies entirely on RLS to only deliver
  // events for conversations this user is actually part of. Covers both a
  // brand-new incoming conversation and any conversation's last_message_at
  // changing.
  useEffect(() => {
    if (!myId) return;
    const channel = supabase
      .channel("messages-inbox-conversations")
      .on("postgres_changes", { event: "*", schema: "public", table: "conversations" }, () => {
        qc.invalidateQueries({ queryKey: ["messages_inbox_conversations", myId] });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, () => {
        qc.invalidateQueries({ queryKey: ["messages_inbox_messages"] });
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [myId, qc]);

  const conversationIds = useMemo(() => (conversations ?? []).map((c) => c.id), [conversations]);
  const otherUserIds = useMemo(
    () => (conversations ?? []).map((c) => (c.user_a_id === myId ? c.user_b_id : c.user_a_id)),
    [conversations, myId],
  );

  const { data: contractors } = useQuery({
    queryKey: ["messages_inbox_contractors", otherUserIds],
    enabled: otherUserIds.length > 0,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("contractor_profiles")
        .select("user_id, company_name, logo_url, slug")
        .in("user_id", otherUserIds);
      if (error) throw error;
      return data as ContractorSummary[];
    },
  });

  const { data: allMessages } = useQuery({
    queryKey: ["messages_inbox_messages", conversationIds],
    enabled: conversationIds.length > 0,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("messages")
        .select("conversation_id, sender_id, body, read_at, created_at")
        .in("conversation_id", conversationIds)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return data as MessageRow[];
    },
  });

  const contractorByUserId = useMemo(() => {
    const map = new Map<string, ContractorSummary>();
    (contractors ?? []).forEach((c) => map.set(c.user_id, c));
    return map;
  }, [contractors]);

  const lastMessageByConversation = useMemo(() => {
    const map = new Map<string, MessageRow>();
    (allMessages ?? []).forEach((m) => map.set(m.conversation_id, m));
    return map;
  }, [allMessages]);

  const unreadCountByConversation = useMemo(() => {
    const map = new Map<string, number>();
    (allMessages ?? []).forEach((m) => {
      if (m.sender_id !== myId && m.read_at === null) {
        map.set(m.conversation_id, (map.get(m.conversation_id) ?? 0) + 1);
      }
    });
    return map;
  }, [allMessages, myId]);

  if (loadingConversations) {
    return (
      <div className="container-app flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="container-app py-12 max-w-2xl">
      <h1 className="font-display text-3xl font-bold uppercase">Messages</h1>

      <div className="mt-6 space-y-3">
        {(conversations ?? []).length === 0 ? (
          <p className="text-muted-foreground">No conversations yet. Message a contractor from their profile to start one.</p>
        ) : (
          (conversations ?? []).map((conv) => {
            const otherUserId = conv.user_a_id === myId ? conv.user_b_id : conv.user_a_id;
            const other = contractorByUserId.get(otherUserId);
            const last = lastMessageByConversation.get(conv.id);
            const unread = unreadCountByConversation.get(conv.id) ?? 0;
            return (
              <Link
                key={conv.id}
                to="/dashboard/messages/$conversationId"
                params={{ conversationId: conv.id }}
                className="flex items-center gap-4 border border-border bg-card p-4 hover:bg-accent"
              >
                {other?.logo_url ? (
                  <img src={other.logo_url} alt={other.company_name} className="h-10 w-10 shrink-0 rounded-full object-cover" />
                ) : (
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted">
                    <MessageSquare className="h-5 w-5 text-muted-foreground" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{other?.company_name ?? "Unknown contractor"}</p>
                  <p className="truncate text-sm text-muted-foreground">{last?.body ?? "No messages yet"}</p>
                </div>
                {unread > 0 && (
                  <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-gold px-1.5 text-xs font-bold text-gold-foreground">
                    {unread}
                  </span>
                )}
              </Link>
            );
          })
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Typecheck**

Run: `bunx tsc --noEmit`
Expected: no errors.

- [ ] **Step 3: Verify in the browser**

With `bun run dev` running, sign in as contractor A (from earlier tasks' hostile-client verification, or a fresh contractor). Navigate to `/dashboard/messages`. Confirm: the conversation with B appears (created in Task 3's verification), showing B's company name and the last message if one exists (there may be none yet — that's expected, Task 6 adds sending). Confirm an empty state renders correctly for a contractor with zero conversations.

Then confirm the live-update subscription actually works, since Task 6 hasn't been built yet to test this any other way: with A's inbox open, call `get_or_create_conversation` for a brand-new third contractor C (via the browser console or a quick script, signed in as C, targeting A) — confirm A's inbox shows the new conversation appearing without a page reload.

- [ ] **Step 4: Commit**

```bash
git add src/routes/_authenticated/dashboard/messages/index.tsx
git commit -m "Add messages inbox route"
```

---

### Task 6: Thread route (`/dashboard/messages/$conversationId`)

**Files:**
- Create: `src/routes/_authenticated/dashboard/messages/$conversationId.tsx`

**Interfaces:**
- Consumes: `get_shared_contact_info(target_conversation_id)` (Task 4), tables `public.conversations`/`public.messages` (Tasks 1-2).
- Produces: the thread view. Nothing later depends on this file's internals beyond the route existing at this path (already referenced by Task 5's `Link`).

- [ ] **Step 1: Write the route**

```tsx
import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Loader2, Send } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export const Route = createFileRoute("/_authenticated/dashboard/messages/$conversationId")({
  head: () => ({ meta: [{ title: "Conversation — BuildConnect USA" }] }),
  component: ConversationThread,
});

type ConversationRow = {
  id: string;
  user_a_id: string;
  user_b_id: string;
  contact_shared_by_a_at: string | null;
  contact_shared_by_b_at: string | null;
};

type MessageRow = {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  read_at: string | null;
  created_at: string;
};

type SharedContact = { phone: string | null; email: string | null };

function ConversationThread() {
  const { conversationId } = Route.useParams();
  const { user } = useAuth();
  const myId = user?.id;
  const qc = useQueryClient();
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const { data: conversation } = useQuery({
    queryKey: ["conversation", conversationId],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("conversations")
        .select("id, user_a_id, user_b_id, contact_shared_by_a_at, contact_shared_by_b_at")
        .eq("id", conversationId)
        .single();
      if (error) throw error;
      return data as ConversationRow;
    },
  });

  const { data: messages } = useQuery({
    queryKey: ["conversation_messages", conversationId],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("messages")
        .select("id, conversation_id, sender_id, body, read_at, created_at")
        .eq("conversation_id", conversationId)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return data as MessageRow[];
    },
  });

  const { data: sharedContact, refetch: refetchSharedContact } = useQuery({
    queryKey: ["shared_contact_info", conversationId],
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("get_shared_contact_info", {
        target_conversation_id: conversationId,
      });
      if (error) throw error;
      return (data?.[0] ?? null) as SharedContact | null;
    },
  });

  const myOwnContactShared =
    conversation && myId === conversation.user_a_id
      ? !!conversation.contact_shared_by_a_at
      : !!conversation?.contact_shared_by_b_at;

  // Live message delivery: this conversation's own channel, filtered to its
  // conversation_id (a plain equality filter, unlike the inbox's
  // participant-OR case which relies on RLS with no client-side filter).
  useEffect(() => {
    const channel = supabase
      .channel(`conversation-${conversationId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "messages", filter: `conversation_id=eq.${conversationId}` },
        () => {
          qc.invalidateQueries({ queryKey: ["conversation_messages", conversationId] });
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "conversations", filter: `id=eq.${conversationId}` },
        () => {
          qc.invalidateQueries({ queryKey: ["conversation", conversationId] });
          refetchSharedContact();
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [conversationId, qc, refetchSharedContact]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // Mark the other side's messages as read whenever this thread is open and
  // has unread messages from them -- the column-scoped grant (Task 2) means
  // this can only ever touch read_at, never body.
  useEffect(() => {
    if (!messages || !myId) return;
    const hasUnread = messages.some((m) => m.sender_id !== myId && m.read_at === null);
    if (!hasUnread) return;
    (supabase as any)
      .from("messages")
      .update({ read_at: new Date().toISOString() })
      .eq("conversation_id", conversationId)
      .neq("sender_id", myId)
      .is("read_at", null)
      .then(() => qc.invalidateQueries({ queryKey: ["messages_inbox_messages"] }));
  }, [messages, myId, conversationId, qc]);

  async function handleSend() {
    if (!draft.trim() || !myId) return;
    setSending(true);
    try {
      const { error } = await (supabase as any)
        .from("messages")
        .insert({ conversation_id: conversationId, sender_id: myId, body: draft.trim() });
      if (error) throw error;
      setDraft("");
      qc.invalidateQueries({ queryKey: ["conversation_messages", conversationId] });
      qc.invalidateQueries({ queryKey: ["messages_inbox_conversations"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to send");
    } finally {
      setSending(false);
    }
  }

  async function handleShareContactInfo() {
    if (!conversation || !myId) return;
    const column = myId === conversation.user_a_id ? "contact_shared_by_a_at" : "contact_shared_by_b_at";
    try {
      const { error } = await (supabase as any)
        .from("conversations")
        .update({ [column]: new Date().toISOString() })
        .eq("id", conversationId);
      if (error) throw error;
      toast.success("Contact info shared");
      qc.invalidateQueries({ queryKey: ["conversation", conversationId] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to share contact info");
    }
  }

  if (!conversation || !messages) {
    return (
      <div className="container-app flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="container-app flex h-[80vh] max-w-2xl flex-col py-8">
      <Link to="/dashboard/messages" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="mr-1 h-4 w-4" /> Back to messages
      </Link>

      <div className="mt-4 border border-border bg-card p-4 text-sm">
        {sharedContact?.phone || sharedContact?.email ? (
          <p>
            Their contact info: {sharedContact.phone ?? "—"} · {sharedContact.email ?? "—"}
          </p>
        ) : (
          <p className="text-muted-foreground">They haven't shared their contact info yet.</p>
        )}
        {!myOwnContactShared && (
          <Button size="sm" variant="outline" className="mt-2" onClick={handleShareContactInfo}>
            Share my contact info
          </Button>
        )}
      </div>

      <div className="mt-4 flex-1 space-y-3 overflow-y-auto">
        {messages.map((m) => (
          <div key={m.id} className={`max-w-[75%] rounded-lg p-3 text-sm ${m.sender_id === myId ? "ml-auto bg-gold text-gold-foreground" : "bg-muted"}`}>
            <p>{m.body}</p>
            {m.sender_id === myId && (
              <p className="mt-1 text-xs opacity-70">{m.read_at ? "Seen" : "Sent"}</p>
            )}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      <div className="mt-4 flex gap-2">
        <Textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Type a message…"
          className="min-h-0"
          rows={2}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleSend();
            }
          }}
        />
        <Button disabled={sending || !draft.trim()} onClick={handleSend}>
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        </Button>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Typecheck**

Run: `bunx tsc --noEmit`
Expected: no errors.

- [ ] **Step 3: Verify as a hostile client**

Extend the hostile-client script (contractors A, B, and unrelated C from earlier tasks):

1. As the recipient (whichever of A/B did not send the last message), attempt `UPDATE messages SET body = 'forged' WHERE id = '<some message id>'` in the same statement as setting `read_at` — expect a permission error naming `body` specifically (confirming the column-scoped grant, not just the row policy).
2. As the sender of a message, attempt to mark their own message read: `UPDATE messages SET read_at = now() WHERE id = '<own message id>'` — expect this to be blocked (the row-level policy requires `sender_id <> auth.uid()`).
3. As unrelated contractor C, attempt to `INSERT` a message into A/B's conversation — expect a permission error (fails the `EXISTS` participant check in the `INSERT` policy).

Expected: all 3 checks pass exactly as described.

- [ ] **Step 4: Verify in the browser**

With `bun run dev` running and two browser sessions (or one regular + one incognito) signed in as contractors A and B respectively:

1. Open the same conversation as both A and B.
2. Send a message as A. Confirm it appears live in B's open thread without B reloading.
3. Confirm B's view marks it "Seen" from A's perspective shortly after B's thread is open (the read-receipt effect firing).
4. Confirm the inbox (Task 5) unread badge for B clears once B opens the thread, and updates live for A once B reads it.
5. As A, click "Share my contact info." Confirm A's own action succeeds and, on B's side (reload or live update), B's thread now shows A's real contact info. Confirm A's thread still shows "They haven't shared their contact info yet" for B specifically (one-directional).
6. As B, click "Share my contact info" too. Confirm A's thread now also shows B's contact info.

- [ ] **Step 5: Commit**

```bash
git add src/routes/_authenticated/dashboard/messages/\$conversationId.tsx
git commit -m "Add conversation thread route with live messages, read receipts, and contact-info reveal"
```

---

### Task 7: Entry point + nav badge

**Files:**
- Create: `src/hooks/use-unread-count.ts`
- Modify: `src/routes/contractor.$slug.tsx` (replace the placeholder contact-reveal text with a real "Message" button)
- Modify: `src/routes/__root.tsx` (add a "Messages" nav link with the unread badge)

**Interfaces:**
- Consumes: `get_or_create_conversation(other_user_id)` (Task 3), table `public.messages` (Task 2).
- Produces: `useTotalUnreadCount()` hook, returning `{ count: number }`, usable anywhere in the app.

- [ ] **Step 1: Write the shared unread-count hook**

```ts
import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";

export function useTotalUnreadCount() {
  const { user } = useAuth();
  const myId = user?.id;
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: ["total_unread_count", myId],
    enabled: !!myId,
    queryFn: async () => {
      // RLS on messages already restricts this to conversations the caller
      // is a participant in -- no need to join conversation ids explicitly.
      const { count, error } = await (supabase as any)
        .from("messages")
        .select("id", { count: "exact", head: true })
        .neq("sender_id", myId)
        .is("read_at", null);
      if (error) throw error;
      return count ?? 0;
    },
  });

  useEffect(() => {
    if (!myId) return;
    const channel = supabase
      .channel("total-unread-count")
      .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, () => {
        qc.invalidateQueries({ queryKey: ["total_unread_count", myId] });
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [myId, qc]);

  return { count: data ?? 0 };
}
```

- [ ] **Step 2: Replace the contact-reveal placeholder in `contractor.$slug.tsx`**

Find this block (around line 141, inside the "Contact" card):

```tsx
{user ? (
  <li className="text-muted-foreground">Contact details are shared once you're connected — messaging is launching soon.</li>
) : (
  <li className="flex items-center gap-2 text-muted-foreground"><Lock className="h-4 w-4" /><Link to="/auth" className="underline">Sign in</Link> to see phone & email</li>
)}
```

Replace with:

```tsx
{user ? (
  user.id === c.user_id ? (
    <li className="text-muted-foreground">This is your own profile.</li>
  ) : (
    <li>
      <Button size="sm" onClick={() => handleMessage()} disabled={messaging}>
        {messaging && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Message
      </Button>
    </li>
  )
) : (
  <li className="flex items-center gap-2 text-muted-foreground"><Lock className="h-4 w-4" /><Link to="/auth" className="underline">Sign in</Link> to see phone & email</li>
)}
```

Add near the top of the `ContractorPage` component (alongside the existing `const { user } = useAuth();` and `const { data: c } = useSuspenseQuery(...)`):

```tsx
const navigate = useNavigate();
const [messaging, setMessaging] = useState(false);

async function handleMessage() {
  setMessaging(true);
  try {
    const { data, error } = await (supabase as any).rpc("get_or_create_conversation", {
      other_user_id: c.user_id,
    });
    if (error) throw error;
    navigate({ to: "/dashboard/messages/$conversationId", params: { conversationId: data } });
  } catch (err) {
    toast.error(err instanceof Error ? err.message : "Failed to start conversation");
  } finally {
    setMessaging(false);
  }
}
```

Add the needed imports at the top of the file (merge with existing imports rather than duplicating): `useState` from `"react"`, `useNavigate` from `"@tanstack/react-router"`, `toast` from `"sonner"`, `Button` from `"@/components/ui/button"`, `Loader2` from `"lucide-react"` (check which of these are already imported in this file before adding — several likely already are, given the file's existing use of `Link`, icons, etc.).

- [ ] **Step 3: Add the nav badge to `__root.tsx`**

In `SiteHeader` (around line 132), locate the existing `<Link to="/dashboard">Dashboard</Link>` entries (there are two — desktop nav around line 184, mobile nav around line 241) and add a "Messages" link with a badge next to each, using the new hook:

```tsx
const { count: unreadCount } = useTotalUnreadCount();
```

(added inside `SiteHeader`, alongside wherever the existing auth-state logic lives in that component). Then next to each existing Dashboard link:

```tsx
<Link to="/dashboard/messages" className="relative">
  Messages
  {unreadCount > 0 && (
    <span className="absolute -right-3 -top-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-gold px-1 text-[10px] font-bold text-gold-foreground">
      {unreadCount}
    </span>
  )}
</Link>
```

Add the import: `import { useTotalUnreadCount } from "@/hooks/use-unread-count";` at the top of `__root.tsx`.

- [ ] **Step 4: Typecheck**

Run: `bunx tsc --noEmit`
Expected: no errors.

- [ ] **Step 5: Verify in the browser**

With `bun run dev` running:

1. Sign in as contractor A, visit contractor B's public profile (`/contractor/<B's slug>`). Confirm a real "Message" button appears (not the old placeholder text).
2. Click it. Confirm navigation to `/dashboard/messages/$conversationId` with the correct existing conversation (from earlier tasks), not a new duplicate one.
3. Visit your own public profile as A. Confirm it shows "This is your own profile," not a Message button to yourself.
4. Confirm the header nav shows a "Messages" link with an unread badge reflecting real unread counts, on both desktop and mobile nav, and that the badge updates live when a new message arrives while browsing elsewhere in the app.
5. Sign out. Confirm a signed-out visitor to a contractor's profile still sees the existing "Sign in to see phone & email" prompt, unaffected by this change.

- [ ] **Step 6: Commit**

```bash
git add src/hooks/use-unread-count.ts src/routes/contractor.\$slug.tsx src/routes/__root.tsx
git commit -m "Add Message entry point on public profile and Messages nav badge"
```

---

### Task 8: Full end-to-end verification and tracking doc updates

**Files:** none (verification + docs only)

- [ ] **Step 1: Full typecheck**

Run: `bunx tsc --noEmit`
Expected: zero errors.

- [ ] **Step 2: Full end-to-end browser walkthrough, two real contractors**

1. Sign up two fresh contractors (not reusing the hostile-client test accounts, for a clean real-usage pass). Complete both profiles with real-looking phone/email values.
2. As contractor 1, visit contractor 2's public profile, click "Message," send a message.
3. As contractor 2 (separate browser/incognito), open `/dashboard/messages`, confirm the new conversation appears with an unread badge and the correct message preview, without a manual refresh (live inbox update).
4. Open the conversation. Confirm the message appears, confirm the unread badge clears (both on this page and in the nav), and confirm contractor 1's view (if still open) shows "Seen" on their sent message shortly after.
5. Reply as contractor 2. Confirm it appears live for contractor 1.
6. As contractor 1, share contact info. Confirm contractor 2's view shows contractor 1's real phone/email; confirm contractor 1's own view still shows "they haven't shared" for contractor 2 specifically.
7. As contractor 2, share contact info too. Confirm contractor 1 now sees it.
8. Confirm neither contractor can see any AI-verification data or admin-only data anywhere in this flow (unrelated regression check — messaging must not have touched any existing access boundary).

- [ ] **Step 3: Update tracking docs**

Update `TODO.md`: move the "Realtime messaging" entry from "In progress" to "Done" (in the `## Done` section, following the existing entries' format), noting the branch, date, spec/plan references, and a summary of what was found/fixed during the external security review (the two column-grant holes, the race-safety fix, the realtime-publication correction).

Update `docs/HANDOFF.md`: move messaging out of "In progress" into the "Built & working" list, and update "Current status & next tasks" accordingly.

Update `docs/FLOWS.md` §7 (Messaging): change both "Realtime conversations" and "Contact reveal via messaging" from ❌ to ✅, with notes on where to test each (mirroring the style of other ✅ entries in this file — real routes, real RPCs, how to verify).

- [ ] **Step 4: Commit**

```bash
git add TODO.md docs/HANDOFF.md docs/FLOWS.md
git commit -m "Mark realtime messaging done, update tracking docs"
```
