# Temporary Free Access (directory browse + start-conversation) — Design Spec

**Branch:** `feature/temporary-free-access` (base: `master`)

## Problem

Melvin (2026-07-21, Slack): *"the payment option for now we are going to do free access until we get a good amount of client and is tested."* He wants everyone — including Free-tier accounts — to be able to browse the directory and start conversations right now, without paying, while the network is still small. This is temporary: once there's enough traction, the paid gate comes back.

Two paid-only gates currently block this, added in the Stripe memberships work (`docs/specs/2026-07-10-stripe-memberships.md`):

1. **Directory browse** — `search_contractors()` (`supabase/migrations/20260710100100_directory_gate.sql`) rejects any caller whose `membership_tier` is `null`/`free` via a `directory_paid_only CONSTANT boolean := true` flag, with a comment already anticipating this exact reversal: *"flip to false to open the directory to all signed-in users, no other change needed."*
2. **Start a new conversation** — `get_or_create_conversation()` (`supabase/migrations/20260710100200_messaging_gate.sql`) has the same tier check inline (no flag yet) when the call would *create* a new conversation row (replying to an existing conversation was never gated).

Flipping only the SQL side is not enough. Two frontend components have their **own** client-side tier checks that short-circuit before ever calling these RPCs:

- `src/routes/contractors.tsx`'s `DirectoryPage`: `canBrowse = !!user && !stillResolving && tier !== "free" && tier !== null` — a Free user never even calls `search_contractors`; they see `UpgradePrompt` instead.
- `src/routes/contractor.$slug.tsx`'s `ContractorPage`: when `myTier === "free" || myTier === null`, renders an "Upgrade to message contractors" link instead of the "Message" button that calls `get_or_create_conversation`.

All four places must change together, or the reversal is a no-op from a real user's perspective.

## Goal

Every signed-in user (any tier, including Free) can browse/search the directory and start new conversations, exactly as a Pro/Elite user can today. Fully reversible: flip the flags back and the two frontend conditionals back, no data migration needed.

## Non-Goals (per Melvin's request + your confirmation, 2026-07-21)

- **No changes to Stripe, the webhook (`sync_membership_from_stripe`), `/pricing`, checkout, or the `contractor_profiles.membership_tier` column.** People who already pay keep paying; the tier value keeps being written and displayed exactly as before (badges on `/contractor/$slug` and `admin/users` are untouched). This is a pure enforcement pause, not a removal of the membership system.
- No change to the *reply-to-existing-conversation* path — already ungated, unaffected either way.
- No change to `admin_set_membership_tier`/`admin_set_featured` or any other admin RPC.
- Pricing page and "Upgrade"/"View plans" CTAs elsewhere (e.g. the tier badge itself) stay visible — Melvin didn't ask to hide pricing, only to stop it from blocking access.

## Design

### 1. `search_contractors()` — flip the existing flag

New forward migration, `create or replace function` (original already applied to production):

```sql
directory_paid_only CONSTANT boolean := false; -- 2026-07-21: Melvin -- free access until enough clients/testing. Flip to true to re-gate.
```

Every other line of the function body is byte-identical to `20260710100100_directory_gate.sql`'s current version. The `IF auth.uid() IS NULL THEN raise exception ...` branch stays — signed-out users still can't browse (Melvin's ask was about Free-tier *accounts*, not anonymous access; nothing in his message changes the "must be signed in" requirement).

### 2. `get_or_create_conversation()` — add the same flag pattern

No existing flag to flip, so add one for consistency and future reversibility, in the same forward migration:

```sql
create or replace function public.get_or_create_conversation(other_user_id uuid)
returns uuid
language plpgsql security definer set search_path=public as $$
declare
  me uuid := auth.uid();
  a uuid;
  b uuid;
  conv_id uuid;
  caller_tier public.membership_tier;
  messaging_paid_only constant boolean := false; -- 2026-07-21: Melvin -- free access until enough clients/testing. Flip to true to re-gate.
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
    a := me; b := other_user_id;
  else
    a := other_user_id; b := me;
  end if;

  select id into conv_id from public.conversations where user_a_id = a and user_b_id = b;
  if conv_id is not null then
    return conv_id;
  end if;

  if messaging_paid_only then
    select membership_tier into caller_tier
    from public.contractor_profiles where user_id = me;
    if caller_tier is null or caller_tier = 'free' then
      raise exception 'a paid membership is required to start a new conversation';
    end if;
  end if;

  insert into public.conversations (user_a_id, user_b_id)
  values (a, b)
  on conflict (user_a_id, user_b_id) do nothing;

  select id into conv_id from public.conversations
  where user_a_id = a and user_b_id = b;

  return conv_id;
end; $$;
```

Everything else (existing-conversation-first ordering, race-safe `ON CONFLICT`, all guard messages) is unchanged from `20260710100200_messaging_gate.sql`.

No `revoke`/`grant` changes for either function — signatures are unchanged, grants already correct (`authenticated` only).

### 3. `src/routes/contractors.tsx` — drop the tier condition

```ts
const canBrowse = !!user && !stillResolving;
```

(Was: `!!user && !stillResolving && tier !== "free" && tier !== null`.) `useOwnMembershipTier()` can stay in the component — still needed elsewhere on the page (none currently, but harmless) — or be removed if truly unused after this change; the implementer should check and remove the import/hook call if it becomes dead code, since an unused hook call is unnecessary complexity. `UpgradePrompt`'s `signedIn={!!user}` branch for signed-out users is unchanged (signed-out still redirected to sign in).

### 4. `src/routes/contractor.$slug.tsx` — drop the tier condition on the Message button

```tsx
{authLoading ? null : user ? (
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
  ...
)}
```

Removes the `loadingTier`/`myTier === "free" || myTier === null` branch entirely — no more "Upgrade to message contractors" link. If `useOwnMembershipTier()` becomes unused elsewhere in this file after the removal, the implementer should check and remove its import/call too.

## Testing

Hostile-client / RPC-level:
- Signed-out call to either RPC still rejected (unchanged — `auth.uid() is null` guard stays in both).
- A real Free-tier test account can now successfully call `search_contractors` and `get_or_create_conversation` (new conversation, not just reply) and get real rows back, no exception.
- A Pro/Elite test account's behavior is unchanged (already worked before this change).

Real-browser regression:
- Free-tier account: `/contractors` shows real results instead of `UpgradePrompt`; visiting another contractor's `/contractor/$slug` shows a working "Message" button (not "Upgrade to message contractors"), clicking it opens a real conversation thread.
- Existing Pro/Elite account: same two flows still work exactly as before (no regression).
- Tier badges (`/contractor/$slug`, `/admin/users`) still show the real stored tier — confirms Stripe/tier data itself is untouched, only enforcement changed.

## Global Constraints

- Must not touch Stripe, `sync_membership_from_stripe`, `/pricing`, checkout, or the `membership_tier` column/webhook in any way.
- Must not remove the `auth.uid() is null` signed-out guard from either RPC — only the tier-check branch is disabled.
- Both new `CONSTANT boolean` flags must default `false` (open) but be flip-back-able to `true` (re-gated) with no other code change, matching the existing `directory_paid_only` precedent.
- Must not edit the original migrations (`20260710100100_directory_gate.sql`, `20260710100200_messaging_gate.sql`) directly — new forward migration only, per this project's established convention.
- No changes to tier badge display anywhere (`contractor.$slug.tsx`, `admin/users.tsx`) — those reflect real stored tier, unrelated to enforcement.
