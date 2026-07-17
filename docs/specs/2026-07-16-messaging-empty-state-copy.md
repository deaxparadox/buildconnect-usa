# Messaging Empty-State Copy — Design Spec

**Branch:** `feature/messaging-empty-state-copy` (base: `master`)

## Problem

The messaging inbox's empty state (`src/routes/_authenticated/dashboard/messages/index.tsx:144`) always shows: "No conversations yet. Message a contractor from their profile to start one." This is wrong for Free-tier users — per the Stripe memberships gating, starting a new conversation requires Pro or Elite (Free is structurally blocked from initiating conversations; replying to an existing one stays open to everyone). A Free-tier user with zero conversations sees instructions for an action they cannot actually take, with no indication why or what to do instead (external issue report ISSUE-14, logged 2026-07-15).

## Goal

Gate the empty-state copy on the viewer's own membership tier, matching the established tier-aware pattern already used for the public profile's Message button (`contractor.$slug.tsx`).

## Non-Goals

- No change to the actual conversation-starting gate itself (`get_or_create_conversation()` RPC and its tier check) — untouched, working correctly already.
- No change to any other part of the messaging inbox (conversation list rendering, unread counts, realtime subscription) — only the empty-state paragraph changes.
- No new UI component (e.g. no new Button) — stays a plain text paragraph with an inline link, matching this page's existing minimal empty-state style.

## Design

### `src/routes/_authenticated/dashboard/messages/index.tsx`

Add the import:
```tsx
import { useOwnMembershipTier } from "@/hooks/use-own-membership-tier";
```

In `MessagesInbox`, call the hook alongside the existing ones:
```tsx
const { tier, isLoading: loadingTier } = useOwnMembershipTier();
```

Change the empty-state branch from:
```tsx
{(conversations ?? []).length === 0 ? (
  <p className="text-muted-foreground">No conversations yet. Message a contractor from their profile to start one.</p>
) : (
```
to:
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

This mirrors `contractor.$slug.tsx:214-231`'s exact condition (`tier === "free" || tier === null`, `loadingTier ? null : ...` to avoid flashing the wrong copy while the tier query is in flight) and reuses the same "Upgrade to message contractors" wording already established there, adapted from a sidebar Button into inline paragraph text to match this page's existing style.

`Link` is already imported in this file (used elsewhere for conversation rows), so no new import needed for it.

## Testing

Real browser click-through at each relevant tier, no mocking:

1. Sign in as a genuinely Free-tier contractor with zero conversations. Visit `/dashboard/messages`. Confirm the empty state reads "No conversations yet. Upgrade to message contractors to start a new conversation." with a working link to `/pricing`.
2. Sign in as a Pro or Elite contractor with zero conversations. Confirm the empty state still reads the original "No conversations yet. Message a contractor from their profile to start one." (unchanged).
3. Confirm a hard-refresh on `/dashboard/messages` doesn't flash the wrong copy before the tier query resolves (the `loadingTier ? null : ...` gate).
4. Regression: confirm a contractor with existing conversations (any tier) still sees the normal conversation list, untouched by this change.

## Global Constraints

- No RLS/grant/migration changes — this reads the same `useOwnMembershipTier` hook already used elsewhere, unchanged.
- No changes to the actual tier-gating RPC (`get_or_create_conversation()`) — copy-only fix.
- `docs/FLOWS.md` should note this in its messaging section in the same commit, since it's a small correction to already-documented behavior (the "Realtime conversations" row already flags the Free-tier empty-state gap as a known caveat per earlier notes this session — update it to reflect the fix).
