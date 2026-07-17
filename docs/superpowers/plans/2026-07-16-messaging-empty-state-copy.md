# Messaging Empty-State Copy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the messaging inbox's empty-state copy so it doesn't tell Free-tier users to do something they're structurally blocked from doing.

**Architecture:** `MessagesInbox` calls the existing `useOwnMembershipTier()` hook and branches its empty-state paragraph on the same `tier === "free" || tier === null` condition already established elsewhere in this codebase for tier-gated copy.

**Tech Stack:** TanStack Start/React 19, TanStack Router, the existing `useOwnMembershipTier` hook (unchanged).

## Global Constraints

- No RLS/grant/migration changes — reads the same `useOwnMembershipTier` hook already used elsewhere, unchanged.
- No changes to the actual tier-gating RPC (`get_or_create_conversation()`) — copy-only fix.
- `docs/FLOWS.md`'s existing messaging row (line 101) must be updated in the same commit as the fix.

---

### Task 1: Tier-aware empty-state copy + FLOWS.md update

**Files:**
- Modify: `src/routes/_authenticated/dashboard/messages/index.tsx`
- Modify: `docs/FLOWS.md:101`

**Interfaces:**
- Consumes: `useOwnMembershipTier()` from `@/hooks/use-own-membership-tier` (existing, unchanged — returns `{ tier: "free" | "pro" | "elite" | null, isLoading: boolean }`).
- Produces: nothing consumed elsewhere — this is a leaf UI change.

- [ ] **Step 1: Add the import**

Current imports (top of file):
```tsx
import { useEffect, useMemo } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, MessageSquare } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
```

Add, after the `useAuth` import:
```tsx
import { useOwnMembershipTier } from "@/hooks/use-own-membership-tier";
```

- [ ] **Step 2: Call the hook inside `MessagesInbox`**

Find `MessagesInbox`'s existing hook calls (it currently calls `useAuth()` and other hooks near the top of the function). Add, alongside them:
```tsx
const { tier, isLoading: loadingTier } = useOwnMembershipTier();
```

- [ ] **Step 3: Replace the empty-state branch**

Current (line 144, inside the `{(conversations ?? []).length === 0 ? (...) : (...)}` ternary):
```tsx
        {(conversations ?? []).length === 0 ? (
          <p className="text-muted-foreground">No conversations yet. Message a contractor from their profile to start one.</p>
        ) : (
```

Change to:
```tsx
        {(conversations ?? []).length === 0 ? (
          loadingTier ? null : tier === "free" || tier === null ? (
            <p className="text-muted-foreground">
              No conversations yet. <Link to="/pricing" className="underline">Upgrade to message contractors</Link> to start a new conversation.
            </p>
          ) : (
            <p className="text-muted-foreground">No conversations yet. Message a contractor from their profile to start one.</p>
          )
        ) : (
```

`Link` is already imported in this file (used for the conversation-row links further down) — no new import needed for it.

- [ ] **Step 4: Update `docs/FLOWS.md`'s stale caveat**

Current (line 101, full row — only the LAST sentence changes, everything before it in the row is unchanged and must stay exactly as-is):
```
| Realtime conversations | ✅ | `/dashboard/messages` (inbox), `/dashboard/messages/$conversationId` (thread) | 1:1 only (no group chat). **Conversation-initiation is now Pro/Elite-gated** (added by Stripe memberships, after this row was first written) — a Free-tier contractor sees "Upgrade to message contractors" instead of a working "Message" button on another contractor's public profile. **Replying to (or reopening) an existing conversation stays open to every tier, including Free** — the gate only blocks the genuine first `INSERT` creating a new conversation row; an existing-pair lookup happens before any tier check, verified via hostile-client scripting (Free blocked from initiating to Pro; Pro can initiate to Free; Free can still reopen/reply to that same conversation; Free blocked from initiating to a second contractor with no prior conversation). Calls `get_or_create_conversation()` — race-safe (`ON CONFLICT DO NOTHING` + re-select) and idempotent. Messages deliver live via Postgres Changes, inheriting the same RLS that protects direct reads (a participant-OR condition can't be expressed as a client-side filter, so the inbox subscribes unfiltered and relies on RLS to scope events per-subscriber; the thread route uses a plain `conversation_id=eq.` filter). Read receipts ("Sent"→"Seen") and unread counts (computed live, not stored) are both real. Verified end-to-end 2026-07-11 (Task 12) as a genuine cross-account fresh-user test: a Pro-tier contractor messaged a Free-tier contractor (allowed — the sender is gated, not the recipient), the Free-tier recipient received it live and replied successfully (reply always allowed). To test: sign in as a Pro/Elite contractor, visit another contractor's public profile, click "Message". **Confirmed 2026-07-15 (external issue report):** the inbox's empty state ("No conversations yet. Message a contractor from their profile to start one.") is shown to Free-tier users too, even though they're structurally blocked from acting on it — no tier-awareness in the copy. See `TODO.md`. |
```

Replace only the final sentence (the `**Confirmed 2026-07-15 ...**` one) with:
```
**Fixed 2026-07-16** (`docs/specs/2026-07-16-messaging-empty-state-copy.md`): the inbox's empty state now checks `useOwnMembershipTier()` — Free/no-tier viewers see "Upgrade to message contractors" linking to `/pricing`, Pro/Elite viewers see the original "Message a contractor from their profile to start one." |
```

- [ ] **Step 5: Type-check**

Run: `bunx tsc --noEmit`
Expected: no errors referencing `messages/index.tsx`.

- [ ] **Step 6: Commit**

```bash
git add src/routes/_authenticated/dashboard/messages/index.tsx docs/FLOWS.md
git commit -m "Messages inbox: tier-aware empty-state copy"
```

---

### Task 2: Real browser verification

The spec's 4-point testing checklist. This task does NOT require any human-only precondition (no Supabase dashboard config, no real email) — unlike the forgot-password plan's final task, it only needs test accounts, so it can plausibly be attempted with a live dev server + browser tool if one is available in this session.

- [ ] **If a live dev server + browser tool is available:**
  1. Sign in as (or sign up) a genuinely Free-tier contractor account with zero conversations. Visit `/dashboard/messages`. Confirm the empty state reads "No conversations yet. Upgrade to message contractors to start a new conversation." with a working link to `/pricing`.
  2. **Pro/Elite check**: this requires a test account with `membership_tier` actually set to `pro` or `elite` — either via a real Stripe test-mode checkout (`4242 4242 4242 4242`) on `/pricing`, or some other confirmed way to set the tier. If creating a genuine Pro/Elite account proves impractical in this session, **defer this specific check to human verification** — the Free-tier check in step 1 is this task's actual bug fix and the priority to verify; the Pro/Elite path is a pure regression check (confirming unchanged behavior), lower risk than the new code path.
  3. Hard-refresh `/dashboard/messages` while signed in with zero conversations. Confirm no flash of the wrong copy before the tier query resolves.
  4. Regression: confirm a contractor account (any tier) WITH existing conversations still sees its normal conversation list, untouched by this change.

- [ ] **If no live browser/dev-server access is available in this session:** report which of the above could not be run, and hand back to the human with this exact checklist.

Once this passes (either via this session or the human), the plan is complete and ready for the final whole-branch review.
