# `delete_project` / `delete_project_photo` — Null-Guard Fix — Design Spec

**Branch:** `fix/delete-project-null-guard` (base: `master`)

## Problem

`delete_project` and `delete_project_photo` (`supabase/migrations/20260714100400_delete_project_rpcs.sql`, already merged and applied to production) are both missing the independent `auth.uid() is null` guard — the same gap already found and fixed twice this session in `delete_review` and `delete_project_comment`. Found 2026-07-19 while exploring precedent for the admin moderation-view design.

Both rely solely on:

```sql
if auth.uid() <> owner_user_id and not public.has_role(auth.uid(), 'admin') then
  raise exception 'not authorized to delete this ...';
end if;
```

If `auth.uid()` were ever null while PostgREST still let the call through as `authenticated` (e.g. a malformed/edge-case JWT with no `sub` claim), SQL's three-valued logic breaks down: `auth.uid() <> owner_user_id` evaluates to `NULL`, `has_role(null, 'admin')` evaluates to `false` so `not ...` is `true`, and `NULL and true` is `NULL`. PL/pgSQL treats a `NULL` `IF` condition as false, so the exception is silently **not** raised and execution falls through to the unconditional `delete`.

## Goal

Add the same double-guard every other `authenticated`-only write RPC in this codebase already has: grant-layer restriction to `authenticated` (already correct, unchanged) PLUS an explicit body-level null check as the very first statement, in both functions.

## Non-Goals

- No change to either function's ownership/admin authorization logic — correct once `auth.uid()` is guaranteed non-null.
- No change to `create_project`, `get_projects_for_contractor`, or any other Portfolio RPC.
- No table or grant changes — both functions' existing grants (`authenticated` only, `anon`/`public` revoked) are already correct.
- No frontend changes — every caller (the owner's own `/dashboard/portfolio`, the public profile's admin "Remove" action, and the new `/admin/moderation` page) already calls these RPCs correctly; this is a server-side-only hardening fix.

## Design

Since the original migration is already applied to production, this is a new forward migration using `create or replace function` for both — not an edit to the original file (this project's established convention).

```sql
create or replace function public.delete_project(p_project_id uuid)
returns void
language plpgsql security definer set search_path=public as $$
declare
  target public.projects;
  owner_user_id uuid;
begin
  if auth.uid() is null then
    raise exception 'must be signed in to delete a project';
  end if;

  select * into target from public.projects where id = p_project_id;
  if target.id is null then
    raise exception 'project not found';
  end if;

  select user_id into owner_user_id from public.contractor_profiles where id = target.contractor_id;

  if auth.uid() <> owner_user_id and not public.has_role(auth.uid(), 'admin') then
    raise exception 'not authorized to delete this project';
  end if;

  delete from public.projects where id = p_project_id;
end;
$$;

create or replace function public.delete_project_photo(p_photo_id uuid)
returns void
language plpgsql security definer set search_path=public as $$
declare
  target public.project_photos;
  parent public.projects;
  owner_user_id uuid;
begin
  if auth.uid() is null then
    raise exception 'must be signed in to delete a photo';
  end if;

  select * into target from public.project_photos where id = p_photo_id;
  if target.id is null then
    raise exception 'photo not found';
  end if;

  select * into parent from public.projects where id = target.project_id;
  select user_id into owner_user_id from public.contractor_profiles where id = parent.contractor_id;

  if auth.uid() <> owner_user_id and not public.has_role(auth.uid(), 'admin') then
    raise exception 'not authorized to delete this photo';
  end if;

  delete from public.project_photos where id = p_photo_id;
end;
$$;
```

Every other line in both bodies is byte-identical to the current versions. No `revoke`/`grant` statements needed — grants are unchanged.

## Testing

Hostile-client checks:
- Both RPCs, no session (no `Authorization` header), rejected with the new "must be signed in..." message.
- Owner deleting their own project/photo still works.
- Admin deleting another contractor's project/photo still works (both from the profile page's "Remove (admin)" action and the new `/admin/moderation` page).
- Non-owner, non-admin still rejected (unchanged).
- A nonexistent project/photo id still rejected with "not found" (unchanged).

Real-browser regression check: as a contractor with an existing project, delete a photo and delete a project via the normal `/dashboard/portfolio` UI, confirm both still work exactly as before.

## Global Constraints

- Must not change either function's grants, signature, or ownership/admin authorization logic — only add the null guard.
- Must not edit `20260714100400_delete_project_rpcs.sql` directly — new forward migration only.
- No frontend changes.
