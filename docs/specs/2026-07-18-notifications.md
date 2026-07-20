# Notifications — Design Spec

**Date:** 2026-07-18
**Last revised:** 2026-07-20 (updated after pull — project feed all 4 sub-projects done, timestamps fixed, table names corrected)
**Status:** Planned — not yet implemented.
**Depends on:** ✅ Project Feed (all 4 sub-projects) is **complete** — likes, comments, saves are all live. Admin overview page is also done. Ready to implement notifications.

---

## What this feature is

Right now the app has **zero notification system**. If someone likes your project, comments on it, sends you a message, or your verification gets approved — you have no way to know unless you manually open each page and check.

Notifications fix this with **two delivery channels:**

**Channel 1 — In-app bell (🔔)**
A bell icon in the header with an unread count badge. Clicking it opens a dropdown showing recent notifications. Updates in realtime — no page refresh needed.

**Channel 2 — Email**
When a user is not actively in the app, an email is sent via Resend. Frequency is controlled (not one email per like — batched or throttled).

---

## What events trigger a notification

| Event | Who gets notified | In-App | Email |
|-------|------------------|--------|-------|
| Someone likes your project | Project owner | ✅ | ✅ |
| Someone comments on your project | Project owner | ✅ | ✅ |
| Someone sends you a message | Recipient | ✅ | ✅ |
| Someone leaves you a review | Reviewee | ✅ | ✅ |
| Your verification is approved | Contractor | ✅ | ✅ |
| Your verification is rejected | Contractor | ✅ | ✅ |

**Rule: Never notify yourself.** If you like your own project or comment on it — no notification.

---

## Architecture Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│                        USER ACTIONS                             │
│                                                                 │
│  Like project   Comment   Send message   Review   Verify        │
└────────┬────────────┬──────────┬─────────────┬────────┬────────┘
         │            │          │             │        │
         ▼            ▼          ▼             ▼        ▼
┌─────────────────────────────────────────────────────────────────┐
│                    DATABASE LAYER                               │
│                                                                 │
│  project_likes  project_comments  messages  reviews  contractor_  │
│  (INSERT)       (INSERT)          (INSERT)  (INSERT) profiles     │
│       │              │             │         │    (UPDATE)      │
│       │              │             │         │        │         │
│       ▼              ▼             ▼         ▼        ▼         │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │              POSTGRES TRIGGERS (automatic)              │   │
│  │                                                         │   │
│  │  trg_notify_on_project_like                            │   │
│  │  trg_notify_on_project_comment                         │   │
│  │  trg_notify_on_new_message                             │   │
│  │  trg_notify_on_new_review                              │   │
│  │  trg_notify_on_verification_decision                   │   │
│  └─────────────────────────┬───────────────────────────────┘   │
│                             │                                   │
│                             ▼                                   │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │                  notifications table                     │  │
│  │  id | user_id | type | title | body | link | is_read    │  │
│  └──────────────────────────────────────────────────────────┘  │
│                             │                                   │
│                  ┌──────────┴──────────┐                       │
│                  ▼                     ▼                        │
│         RPCs (read/write)    DB Webhook → Email Edge Fn         │
│  get_my_notifications()      send-notification-email()          │
│  get_unread_count()                    │                        │
│  mark_all_read()                       ▼                        │
│  mark_one_read(id)              Resend API → Email              │
└──────────────────────────────────────────────────────────────── ┘
         │
         ▼
┌─────────────────────────────────────────────────────────────────┐
│                      FRONTEND LAYER                             │
│                                                                 │
│  useNotificationCount hook                                      │
│    → get_unread_count() on mount                                │
│    → Postgres Realtime subscribe (notifications table)          │
│    → New row INSERT → count +1 instantly (no page refresh)      │
│                                                                 │
│  <NotificationBell /> component (in SiteHeader)                 │
│    → Bell icon with badge count                                 │
│    → Click → Dropdown opens                                     │
│    → Dropdown → get_my_notifications() → list                   │
│    → On open → mark_all_read() → count resets to 0             │
└─────────────────────────────────────────────────────────────────┘
```

---

## How it works — Full Workflow

### Example: User A likes User B's project

```
Step 1: User A clicks ♥ on feed card
          ↓
Step 2: toggle_project_like() RPC runs
          ↓
Step 3: INSERT INTO project_likes (project_id, user_a_id)
          ↓
Step 4: Postgres detects INSERT on project_likes
          ↓
Step 5: trg_notify_on_project_like fires automatically
          ↓
Step 6: notify_on_project_like() function runs:
          → finds project owner (User B)
          → checks: is User A == User B? No → continue
          → INSERT INTO notifications:
              user_id: User B's id
              type: 'project_liked'
              title: 'ABC Corp liked your project'
              body: 'Kitchen Remodel'
              link: '/feed'
          ↓
Step 7: Postgres Realtime detects new row in notifications
          ↓
Step 8: User B's browser receives realtime event
          ↓
Step 9: Bell badge updates: 0 → 1 (instantly, no refresh)
          ↓
Step 10: DB Webhook fires → send-notification-email Edge Fn
          ↓
Step 11: Resend API sends email to User B
```

---

## Data Model

### `notifications` table

```sql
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
```

**Column details:**

| Column | Example value | Purpose |
|--------|--------------|---------|
| `user_id` | User B's UUID | Kisko notification jaayegi |
| `type` | `'project_liked'` | Frontend icon/color ke liye |
| `title` | `'ABC Corp liked your project'` | Main text jo dikhega |
| `body` | `'Kitchen Remodel'` | Sub-text (project name, comment preview) |
| `link` | `'/feed'` | Click karne par kahan jaaye |
| `is_read` | `false` | Bell count ke liye |

**Valid `type` values:**
```
'project_liked'
'project_commented'
'new_message'
'new_review'
'verification_approved'
'verification_rejected'
```

**Index — fast unread count query:**
```sql
create index notifications_user_unread_idx
  on public.notifications (user_id, created_at desc)
  where not is_read;
```

---

## Implementation — Step by Step

---

### STEP 1 — `notifications` table (Migration file 1)

**File:** `supabase/migrations/20260720100000_notifications_table.sql`

```sql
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

create index notifications_user_unread_idx
  on public.notifications (user_id, created_at desc)
  where not is_read;

alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;

-- Realtime delivery (same pattern as messages table)
alter publication supabase_realtime add table public.notifications;
```

**Why `revoke all`:** Every other table in this project follows zero-direct-grant + RPC-only pattern. Notifications is no exception.

**Why add to `supabase_realtime`:** Without this line, Postgres Changes won't deliver any events for this table — same lesson already learned with messages table.

---

### STEP 2 — 5 Trigger Functions + 5 Triggers (Migration file 2)

**File:** `supabase/migrations/20260720100100_notification_triggers.sql`

All trigger functions are `SECURITY DEFINER` — they need elevated privileges to INSERT into `notifications` table which has no direct grant.

#### Trigger 1 — Project Like

```sql
create or replace function public.notify_on_project_like()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  v_owner_user_id  uuid;
  v_project_title  text;
  v_liker_company  text;
begin
  -- Find project owner
  select cp.user_id, p.title
  into v_owner_user_id, v_project_title
  from public.projects p
  join public.contractor_profiles cp on cp.id = p.contractor_id
  where p.id = new.project_id;

  -- Self-like guard: no notification
  if v_owner_user_id = new.user_id then
    return new;
  end if;

  -- Find liker's company name
  select company_name into v_liker_company
  from public.contractor_profiles
  where user_id = new.user_id;

  insert into public.notifications (user_id, type, title, body, link)
  values (
    v_owner_user_id,
    'project_liked',
    coalesce(v_liker_company, 'Someone') || ' liked your project',
    v_project_title,
    '/feed'
  );

  return new;
end;
$$;

create trigger trg_notify_on_project_like
after insert on public.project_likes
for each row
execute function public.notify_on_project_like();
```

**Result notification:**
```
Title: "ABC Corp liked your project"
Body:  "Kitchen Remodel"
Link:  "/feed"
```

---

#### Trigger 2 — Project Comment

```sql
create or replace function public.notify_on_project_comment()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  v_owner_user_id   uuid;
  v_project_title   text;
  v_commenter_name  text;
begin
  select cp.user_id, p.title
  into v_owner_user_id, v_project_title
  from public.projects p
  join public.contractor_profiles cp on cp.id = p.contractor_id
  where p.id = new.project_id;

  if v_owner_user_id = new.user_id then
    return new;
  end if;

  select company_name into v_commenter_name
  from public.contractor_profiles
  where user_id = new.user_id;

  insert into public.notifications (user_id, type, title, body, link)
  values (
    v_owner_user_id,
    'project_commented',
    coalesce(v_commenter_name, 'Someone') || ' commented on your project',
    '"' || left(trim(new.comment), 60) || '"',
    '/feed'
  );

  return new;
end;
$$;

create trigger trg_notify_on_project_comment
after insert on public.project_comments
for each row
execute function public.notify_on_project_comment();
```

**Result notification:**
```
Title: "XYZ Ltd commented on your project"
Body:  '"Great tile work on this one!"'
Link:  "/feed"
```

---

#### Trigger 3 — New Message

```sql
create or replace function public.notify_on_new_message()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  v_recipient_id  uuid;
  v_sender_name   text;
begin
  -- Recipient = the other person in this conversation
  select case
    when user_a_id = new.sender_id then user_b_id
    else user_a_id
  end
  into v_recipient_id
  from public.conversations
  where id = new.conversation_id;

  select company_name into v_sender_name
  from public.contractor_profiles
  where user_id = new.sender_id;

  insert into public.notifications (user_id, type, title, body, link)
  values (
    v_recipient_id,
    'new_message',
    'New message from ' || coalesce(v_sender_name, 'a contractor'),
    left(trim(new.body), 80),
    '/dashboard/messages/' || new.conversation_id
  );

  return new;
end;
$$;

-- Note: messages table already has trg_update_conversation_last_message_at
-- trigger. A second trigger on the same table is perfectly valid in Postgres.
-- Both fire after INSERT, order is determined by trigger name (alphabetical).
create trigger trg_notify_on_new_message
after insert on public.messages
for each row
execute function public.notify_on_new_message();
```

**Result notification:**
```
Title: "New message from Pacific Coast Electrical"
Body:  "Hey, are you available for a subcontract..."
Link:  "/dashboard/messages/conv-uuid-here"
```

---

#### Trigger 4 — New Review

```sql
create or replace function public.notify_on_new_review()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  v_reviewer_name   text;
  v_reviewee_slug   text;
begin
  select company_name into v_reviewer_name
  from public.contractor_profiles
  where user_id = new.reviewer_id;

  select slug into v_reviewee_slug
  from public.contractor_profiles
  where user_id = new.reviewee_id;

  insert into public.notifications (user_id, type, title, body, link)
  values (
    new.reviewee_id,
    'new_review',
    coalesce(v_reviewer_name, 'Someone') || ' left you a '
      || new.rating || '-star review',
    '"' || left(trim(new.comment), 60) || '"',
    '/contractor/' || coalesce(v_reviewee_slug, '')
  );

  return new;
end;
$$;

create trigger trg_notify_on_new_review
after insert on public.reviews
for each row
execute function public.notify_on_new_review();
```

**Result notification:**
```
Title: "Golden State Framing left you a 5-star review"
Body:  '"Excellent work, very professional and on time"'
Link:  "/contractor/abc-construction"
```

---

#### Trigger 5 — Verification Decision

```sql
create or replace function public.notify_on_verification_decision()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.verification_status = 'verified' then
    insert into public.notifications (user_id, type, title, body, link)
    values (
      new.user_id,
      'verification_approved',
      'Your verification was approved!',
      'Your Verified badge is now live on your profile.',
      '/contractor/' || new.slug
    );

  elsif new.verification_status = 'rejected' then
    insert into public.notifications (user_id, type, title, body, link)
    values (
      new.user_id,
      'verification_rejected',
      'Verification update from BuildConnect',
      coalesce(new.rejection_reason, 'Please review and resubmit your documents.'),
      '/dashboard/verification'
    );
  end if;

  return new;
end;
$$;

-- WHEN clause: only fire on verified/rejected transitions.
-- existing trg_verification_ai_check handles pending → that trigger's
-- WHEN condition is separate and unaffected.
create trigger trg_notify_on_verification_decision
after update of verification_status on public.contractor_profiles
for each row
when (
  old.verification_status is distinct from new.verification_status
  and new.verification_status in ('verified', 'rejected')
)
execute function public.notify_on_verification_decision();
```

---

### STEP 3 — Read/Write RPCs (Migration file 3)

**File:** `supabase/migrations/20260720100200_notification_rpcs.sql`

```sql
-- ── get_my_notifications ───────────────────────────────────────────────────
-- Returns newest 50 notifications for the calling user.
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

-- ── get_unread_count ───────────────────────────────────────────────────────
-- Returns the number of unread notifications (for the bell badge).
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

-- ── mark_all_read ──────────────────────────────────────────────────────────
-- Marks all of the calling user's notifications as read.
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

-- ── mark_one_read ──────────────────────────────────────────────────────────
-- Marks a single notification as read.
create or replace function public.mark_notification_read(p_notification_id uuid)
returns void
language sql security definer set search_path=public as $$
  update public.notifications
  set is_read = true
  where id = p_notification_id
    and user_id = auth.uid();  -- can only mark own notifications
$$;

revoke execute on function public.mark_notification_read(uuid) from public, anon, authenticated;
grant execute on function public.mark_notification_read(uuid) to authenticated;
```

---

### STEP 4 — Realtime Hook (Frontend)

**File:** `src/hooks/use-notification-count.ts`

Exact same pattern as existing `use-unread-count.ts` (messages unread count):

```typescript
import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";

export function useNotificationCount() {
  const { user } = useAuth();
  const myId = user?.id;
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: ["notification_count", myId],
    enabled: !!myId,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .rpc("get_unread_notification_count");
      if (error) throw error;
      return (data as number) ?? 0;
    },
  });

  // Realtime: new notification inserted → refresh count instantly
  useEffect(() => {
    if (!myId) return;
    const channel = supabase
      .channel("notification-count")
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${myId}`,
        },
        () => {
          qc.invalidateQueries({ queryKey: ["notification_count", myId] });
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [myId, qc]);

  return { count: data ?? 0 };
}
```

---

### STEP 5 — Bell UI Component (Frontend)

**File:** `src/components/notification-bell.tsx`

```
NotificationBell component:
  State:
    open (boolean) — dropdown visible or not

  On mount:
    useNotificationCount() → unread count for badge

  On bell click:
    setOpen(true)
    get_my_notifications() RPC → fetch list
    mark_all_notifications_read() → count resets to 0

  Dropdown renders:
    Each notification row:
      Icon based on type (❤️ like, 💬 comment, ✉️ message, ⭐ review, ✅/❌ verification)
      Title text
      Body text (smaller, grey)
      Time ago ("2 min ago", "1 hr ago", "Yesterday")
      Click → navigate to notification.link → close dropdown

  Empty state:
    "No notifications yet."
```

**Wire into `__root.tsx` SiteHeader:**
```
// Current header:
Dashboard | Messages (3) | Sign out

// After:
🔔(2) | Dashboard | Messages (3) | Sign out
```

---

### STEP 6 — Email (Edge Function)

**File:** `supabase/functions/send-notification-email/index.ts`

Triggered via a **Database Webhook** on `notifications` table INSERT — same pattern as `verify-documents-ai`.

```
notifications INSERT
  → Database Webhook fires (configured in Supabase dashboard)
  → send-notification-email Edge Function
  → Check: was this notification created in the last 5 min?
            (prevents re-processing on webhook retry)
  → Resend API call:
      to: user's email (from auth.users)
      subject: notification.title
      body: notification.body + CTA button → notification.link
```

**Throttling consideration:** If 10 people like the same project in 1 minute, the owner should get 1 email ("10 people liked your project"), not 10 separate emails. This requires a short delay (cron job style) and batching — can be deferred to V1.2; for V1.1 instant-per-event emails are acceptable.

---

## Migration Order (must follow exactly)

```
Run in this order in Supabase SQL Editor:

1. 20260720100000_notifications_table.sql
   → notifications table + index + RLS + revoke + realtime

2. 20260720100100_notification_triggers.sql
   → 5 trigger functions + 5 triggers
   (Depends on: project_likes, project_comments, project_saves,
    messages, reviews, contractor_profiles — all already exist ✅)

3. 20260720100200_notification_rpcs.sql
   → get_my_notifications, get_unread_notification_count,
     mark_all_notifications_read, mark_notification_read
```

> **Why `20260720` prefix?**
> Timestamps `20260718100000`, `20260718100100` are already taken by
> `project_feed_saves` and `delete_review_null_guard` migrations.
> `20260719100000` is taken by `admin_overview_stats`. Notifications
> start from `20260720` to avoid any collision.

---

## Testing Plan

### Before testing — verify migrations applied

```sql
-- Table exists?
select count(*) from public.notifications;
-- Should return 0 (empty), not an error

-- All 5 trigger functions exist?
select routine_name from information_schema.routines
where routine_schema = 'public'
and routine_name like 'notify_%';
-- Should return 5 rows

-- All 5 triggers exist?
select trigger_name from information_schema.triggers
where trigger_schema = 'public';
-- Should include all 5 trg_notify_* names

-- All 4 RPCs exist?
select routine_name from information_schema.routines
where routine_schema = 'public'
and routine_name in (
  'get_my_notifications',
  'get_unread_notification_count',
  'mark_all_notifications_read',
  'mark_notification_read'
);
-- Should return 4 rows
```

---

### Hostile-client checks (direct API, no UI)

```
1. get_my_notifications() signed out → auth error
2. get_unread_notification_count() signed out → auth error
3. mark_all_notifications_read() signed out → auth error
4. Direct SELECT on notifications table as authenticated → zero rows (no grant)
5. mark_notification_read(someone_elses_notification_id) → silently does nothing
   (WHERE user_id = auth.uid() guard prevents cross-user mark-read)
```

---

### Real browser checks (step by step)

#### Test 1 — Like notification
```
1. Sign in as User A (Contractor)
2. Open /feed in a second browser tab as User B
3. User A likes User B's project
4. User B's bell badge: 0 → 1 (should update without page refresh)
5. User B clicks bell → dropdown opens
6. Notification shows: "User A's Company liked your project"
7. Count resets to 0 after dropdown opens
```

#### Test 2 — Comment notification
```
1. User A comments on User B's project: "Great work!"
2. User B's bell badge increments
3. Notification: "User A's Company commented on your project"
4. Body: '"Great work!"'
5. Click notification → navigates to /feed
```

#### Test 3 — Message notification
```
1. User A sends User B a message: "Hey, got a minute?"
2. User B's bell badge increments
3. Notification: "New message from User A's Company"
4. Body: "Hey, got a minute?"
5. Click notification → navigates to /dashboard/messages/[conversationId]
```

#### Test 4 — Review notification
```
1. User A (who has exchanged messages with User B) submits a 5-star review
2. User B's bell badge increments
3. Notification: "User A's Company left you a 5-star review"
4. Click → navigates to User B's public profile
```

#### Test 5 — Verification notification
```
1. Contractor submits for verification
2. Admin opens /admin/verification
3. Admin approves → contractor's bell badge increments
4. Notification: "Your verification was approved!"
5. Body: "Your Verified badge is now live on your profile."
6. Click → navigates to contractor's public profile

Repeat with rejection:
3. Admin rejects with reason "Documents unclear"
4. Notification: "Verification update from BuildConnect"
5. Body: "Documents unclear"
6. Click → navigates to /dashboard/verification
```

#### Test 6 — Self-action no notification
```
1. Sign in as User A
2. User A likes their OWN project
3. User A's bell badge should NOT increment
4. No notification in dropdown for self-like
```

#### Test 7 — Mark all read
```
1. Have 3 unread notifications
2. Click bell → dropdown opens
3. All 3 marked read automatically
4. Close and reopen → count stays 0
5. DB check: all is_read = true for this user
```

#### Test 8 — Realtime (no page refresh)
```
1. User B has bell open in browser
2. User A (in another tab) likes User B's project
3. User B's bell count updates WITHOUT page refresh (realtime)
```

---

## Not in scope (deferred to later)

- **Email batching/throttling** — one email per event for V1.1; digest/batching is V1.2.
- **Notification preferences** — no per-type on/off settings yet; all types always on.
- **Notification history limit** — no auto-delete after N days yet; all notifications kept.
- **Push notifications** (browser/mobile) — web push is separate infrastructure, not planned.
- **Pagination in dropdown** — shows latest 50, no "load more" in the bell dropdown.
- **Sound/vibration** on new notification — not planned.
