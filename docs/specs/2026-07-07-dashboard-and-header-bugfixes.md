# Spec — Fix 4 confirmed bugs: header auth state, null-profile handling, logo upload, dashboard save

**Branch:** `feature/contractor-directory-search` (base: `master`) — continuing on the current branch since these are small, root-cause fixes discovered while browser-testing that branch's work; no new branch needed.
**Date:** 2026-07-07
**Refs:** `TODO.md`'s "🔴 Blocking bugs" section (all four were already tracked there in some form, now root-caused precisely via direct reproduction).

## Context

Browser testing surfaced 4 real bugs, all now root-caused via direct scripted reproduction (not guessed):

1. Header always shows "Sign in" / "Join the Network" regardless of actual auth state.
2. `contractor_trades?contractor_id=eq.null` 400 error for brand-new contractors.
3. Logo upload fails with `new row violates row-level security policy`.
4. Dashboard "Save profile" fails with `permission denied for table contractor_profiles`.

Bugs 3 and 4 share the same root cause pattern: Postgres's `INSERT ... ON CONFLICT DO UPDATE` (what `.upsert()` compiles to) requires `SELECT` privilege on the affected row/columns to detect the conflict — even when only writing. This was already the diagnosed cause of bug 4; investigating bug 3 confirmed the identical mechanism for storage uploads.

## Root causes (confirmed via direct reproduction, not theory)

1. **`src/routes/__root.tsx`'s `SiteHeader`** never calls `useAuth()` — it unconditionally renders the signed-out nav links. Confirmed by reading the component: no auth hook is imported or used at all.
2. **`get_own_contractor_profile()`** (the SQL function from the earlier security-fix work) is declared to return a single `public.contractor_profiles` row, not `SETOF`. For a user with zero matching rows, confirmed via direct RPC call that it returns `{"id": null, "user_id": null, ...all fields null}` — a real JSON object, not JSON `null`. `dashboard.tsx`'s `if (!data) return null;` guard checks truthiness of the whole object, which is truthy, so it doesn't catch this case; the code proceeds to `.eq("contractor_id", data.id)` with `data.id === null`, and PostgREST's `.eq(col, null)` sends `contractor_id=eq.null` (a literal string "null", not an `IS NULL` clause — a `.eq()` vs `.is()` distinction), which fails to cast to `uuid`.
3. **`storage.objects` has no `SELECT` policy for the `logos` bucket's owner.** The original migration (`20260706120000_storage_buckets.sql`) reasoned "No SELECT policy needed — public = true serves objects via the public URL endpoint independent of storage.objects RLS" — true for *reading file content*, but wrong for `upsert: true` uploads, which internally need `SELECT` on `storage.objects` to detect whether the object already exists. Confirmed via direct reproduction: the identical upload succeeds with `upsert: false` (plain insert) and fails only with `upsert: true`.
4. **`dashboard.tsx`'s `handleSave` uses `.upsert(payload, { onConflict: "user_id" })`**, and the payload includes `phone`/`email`/`license_number`/`license_state` — columns `authenticated` correctly lost `SELECT` on in the earlier PII security fix. `ON CONFLICT DO UPDATE`'s conflict-detection needs `SELECT` on those columns even though the owner is only ever writing their own values. A plain `UPDATE` (no `ON CONFLICT`) does not have this requirement, since it doesn't need to detect a conflict — it already knows the row exists or doesn't (from the already-fetched `profile` state) and can branch accordingly.

## Fixes

### 1. Header — use real auth state
`SiteHeader` (`src/routes/__root.tsx`) imports and calls `useAuth()` (the existing hook, `src/hooks/use-auth.ts`). Signed-out: unchanged (Sign in / Join the Network). Signed-in: show a "Dashboard" link and a "Sign out" action instead, both desktop and mobile nav blocks.

### 2. Null-profile guard
`dashboard.tsx`'s profile query changes `if (!data) return null;` to `if (!data?.id) return null;` — correctly treats an all-null row the same as a true absence, regardless of which shape Postgres/PostgREST actually returns.

### 3. Logo bucket owner SELECT policy
New migration adding:
```sql
create policy "logos owner select"
on storage.objects for select to authenticated
using (bucket_id = 'logos' and (storage.foldername(name))[1] = auth.uid()::text);
```
This only lets an owner see their own folder's object metadata in `storage.objects` — it does not expose anything to other users, and does not change how public file reads work (those still go through the public URL/CDN path, unaffected by this table's RLS). Root-cause fix, not a broadening of access: it grants exactly what `upsert: true` actually needs, scoped to the owner's own folder, matching the existing INSERT/UPDATE/DELETE policies' scoping exactly.

### 4. Dashboard save: replace upsert with explicit insert-or-update
`handleSave` already has `profile` in scope (the query result). Replace the single `.upsert(...)` call with:
```ts
const { data: saved, error } = profile
  ? await (supabase as any).from("contractor_profiles").update(payload).eq("user_id", user.id).select("id").single()
  : await (supabase as any).from("contractor_profiles").insert(payload).select("id").single();
```
No grant/RLS changes needed — `UPDATE ... WHERE user_id = ...` doesn't reference any PII column in its `WHERE` clause (only `user_id`, which `authenticated` already has full access to), so it never triggers the `SELECT`-for-conflict-detection requirement that `ON CONFLICT DO UPDATE` has. This is the minimal, correct fix — no re-granting of `SELECT` on PII columns, which would reopen the bulk-PII-read hole the earlier security fix closed.

## Testing
Direct reproduction of all 4 (already done above) plus a real click-through after fixing: sign in, confirm header shows signed-in state, confirm a brand-new test account's dashboard loads without console errors, confirm logo upload succeeds, confirm Save profile succeeds and persists on reload.
