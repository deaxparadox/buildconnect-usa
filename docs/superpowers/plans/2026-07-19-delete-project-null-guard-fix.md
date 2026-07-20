# `delete_project` / `delete_project_photo` Null-Guard Fix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close a real, already-diagnosed authorization-bypass gap in the already-merged `delete_project`/`delete_project_photo` RPCs by adding the same null-`auth.uid()` guard every other write RPC in this codebase already has.

**Architecture:** A single new forward migration (`create or replace function`) adding one guard statement to each function's existing body — no schema, grant, or frontend changes.

**Tech Stack:** Supabase Postgres (SQL migration, `plpgsql`, `SECURITY DEFINER`).

**Spec:** `docs/specs/2026-07-19-delete-project-null-guard-fix.md` (approved, no changes requested).

## Global Constraints

- Must not change either function's grants, signature, or ownership/admin authorization logic — only add the null guard.
- Must not edit `20260714100400_delete_project_rpcs.sql` directly — new forward migration only.
- No frontend changes.
- **Never run `supabase db push` yourself, under any circumstance.** This project's database migrations are applied only by a human.

---

## Task 1: Migration — add null guards to `delete_project` and `delete_project_photo`

**Files:**
- Create: `supabase/migrations/20260719100200_delete_project_null_guard.sql`

**Interfaces:**
- Produces: `public.delete_project(p_project_id uuid) returns void` and `public.delete_project_photo(p_photo_id uuid) returns void` — same signatures, same grants (`authenticated` only, `anon`/`public` revoked — unchanged from the original migration), each body gains one new guard statement.
- Consumes: `public.projects`, `public.project_photos`, `public.contractor_profiles`, `public.has_role(uuid, text)` — all already exist, unmodified.

This is a database-only task. **You must never run `supabase db push` or connect to any live database.** Verify your SQL by careful reading and by direct comparison against `supabase/migrations/20260718100100_delete_review_null_guard.sql` (the already-fixed precedent for this exact same gap) and the original `supabase/migrations/20260714100400_delete_project_rpcs.sql` (the function bodies this migration must preserve except for the two added guards).

- [ ] **Step 1: Write the migration file**

Create `supabase/migrations/20260719100200_delete_project_null_guard.sql` with exactly this content:

```sql
-- Adds the null-auth.uid() guard delete_project and delete_project_photo
-- were both missing. Found via adversarial review during the
-- admin-moderation-view sub-project, which explored this RPC as
-- precedent -- same gap already fixed in delete_review and
-- delete_project_comment (see 20260718100100_delete_review_null_guard.sql).
-- Without this guard, a null auth.uid() would hit SQL's three-valued
-- logic (`NULL and true = NULL`, which PL/pgSQL's IF treats as false) and
-- silently skip the authorization exception, falling through to an
-- unconditional delete with zero ownership check.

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

Note: no `revoke`/`grant` statements — both functions' existing grants (`authenticated` only, `anon`/`public` revoked, set in the original migration) are correct and untouched by a `create or replace function`, which only replaces the function body, not its privileges.

- [ ] **Step 2: Self-review against precedent (no live database available)**

Read `supabase/migrations/20260714100400_delete_project_rpcs.sql` and `supabase/migrations/20260718100100_delete_review_null_guard.sql` side-by-side with your new file. Confirm:
- Each new guard (`if auth.uid() is null then raise exception ...; end if;`) is the first statement inside `begin` in both functions, before any row lookup — matching `delete_review`'s exact placement.
- Every other line of both function bodies is byte-identical to the original `20260714100400_delete_project_rpcs.sql` (the `declare` blocks, the row lookups, the not-found checks, the ownership/admin checks, the final `delete` statements) — only the two new guards were added, nothing else changed.
- No `revoke`/`grant` statements appear anywhere in this migration (they're unchanged from the original and don't need restating).

- [ ] **Step 3: Commit**

```bash
git add supabase/migrations/20260719100200_delete_project_null_guard.sql
git commit -m "Add null auth.uid() guard to delete_project and delete_project_photo"
```

- [ ] **Step 4: STOP — do not push this migration yourself**

Report back that Task 1 is complete and committed, but **not applied to any database**. A human must run `supabase db push` before Task 2 (live verification) can happen.

---

## Task 2: Live verification (human-gated)

This task has no code changes. Before attempting anything in this task:

1. **Ask the human whether Task 1's migration (`20260719100200_delete_project_null_guard.sql`) has actually been applied via `supabase db push`.** Do not assume — confirm explicitly. If it hasn't been pushed yet, stop and wait.
2. Once confirmed live, this is purely a regression check — no new user-facing behavior was added, only a hardening guard. Verify:
   - A signed-in contractor with an existing project can still delete a photo from that project via the normal `/dashboard/portfolio` UI — exactly as before this fix.
   - The same contractor can still delete an entire project via the same page.
   - An admin can still delete another contractor's project via the profile page's "Remove (admin)" action (`/contractor/$slug`).
   - An admin can still delete another contractor's project (or review) via the newer `/admin/moderation` page.
   - A non-owner, non-admin still cannot delete someone else's project/photo (unchanged rejection).
   - A nonexistent project/photo id still produces "project not found"/"photo not found" (unchanged).
   - **New hostile-client check**: calling `delete_project` and separately `delete_project_photo` directly via the Supabase client with no active session (no `Authorization` header) are now rejected with `"must be signed in to delete a project"` / `"must be signed in to delete a photo"` respectively, rather than any other behavior.
3. Report each checklist point as PASS/FAIL with what was observed. Do not claim success without having actually run the check.
