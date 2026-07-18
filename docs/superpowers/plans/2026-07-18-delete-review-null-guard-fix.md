# `delete_review` Null-Guard Fix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close a real, already-diagnosed authorization-bypass gap in the already-merged `delete_review` RPC by adding the same null-`auth.uid()` guard every other write RPC in this codebase already has.

**Architecture:** A single new forward migration (`create or replace function`) adding one guard statement to `delete_review`'s existing body — no schema, grant, or frontend changes.

**Tech Stack:** Supabase Postgres (SQL migration, `plpgsql`, `SECURITY DEFINER`).

**Spec:** `docs/specs/2026-07-18-delete-review-null-guard-fix.md` (approved, no changes requested).

## Global Constraints

- Must not change `delete_review`'s grants, signature, or ownership/admin authorization logic — only add the null guard.
- Must not edit `20260712100600_delete_review_rpc.sql` directly — new forward migration only.
- No frontend changes.
- **Never run `supabase db push` yourself, under any circumstance.** This project's database migrations are applied only by a human.

---

## Task 1: Migration — add null guard to `delete_review`

**Files:**
- Create: `supabase/migrations/20260718100100_delete_review_null_guard.sql`

**Interfaces:**
- Produces: `public.delete_review(p_review_id uuid) returns void` — same signature, same grants (`authenticated` only, `anon`/`public` revoked — unchanged from the original migration), body gains one new guard statement.
- Consumes: `public.reviews`, `public.has_role(uuid, text)` — both already exist, unmodified.

This is a database-only task. **You must never run `supabase db push` or connect to any live database.** Verify your SQL by careful reading and by direct comparison against `supabase/migrations/20260717100200_project_feed_comments.sql`'s `delete_project_comment` (the already-fixed precedent for this exact same gap) and the original `supabase/migrations/20260712100600_delete_review_rpc.sql` (the function body this migration must preserve except for the one added guard).

- [ ] **Step 1: Write the migration file**

Create `supabase/migrations/20260718100100_delete_review_null_guard.sql` with exactly this content:

```sql
-- Adds the null-auth.uid() guard delete_review was missing. Found via
-- adversarial review during the project-feed-comments sub-project, which
-- mirrored delete_review's pattern into delete_project_comment and
-- inherited this same gap there (already fixed, see
-- 20260717100200_project_feed_comments.sql). Without this guard, a null
-- auth.uid() would hit SQL's three-valued logic (`NULL and true = NULL`,
-- which PL/pgSQL's IF treats as false) and silently skip the
-- authorization exception, falling through to an unconditional delete
-- with zero ownership check.

create or replace function public.delete_review(p_review_id uuid)
returns void
language plpgsql security definer set search_path=public as $$
declare
  target public.reviews;
begin
  if auth.uid() is null then
    raise exception 'must be signed in to delete a review';
  end if;

  select * into target from public.reviews where id = p_review_id;
  if target.id is null then
    raise exception 'review not found';
  end if;
  if auth.uid() <> target.reviewer_id and not public.has_role(auth.uid(), 'admin') then
    raise exception 'not authorized to delete this review';
  end if;
  delete from public.reviews where id = p_review_id;
end;
$$;
```

Note: no `revoke`/`grant` statements — `delete_review`'s existing grants (`authenticated` only, `anon`/`public` revoked, set in the original migration) are correct and untouched by a `create or replace function`, which only replaces the function body, not its privileges.

- [ ] **Step 2: Self-review against precedent (no live database available)**

Read `supabase/migrations/20260712100600_delete_review_rpc.sql` and `supabase/migrations/20260717100200_project_feed_comments.sql` side-by-side with your new file. Confirm:
- The new guard (`if auth.uid() is null then raise exception ...; end if;`) is the first statement inside `begin`, before the `select * into target` line — matching `delete_project_comment`'s exact placement.
- Every other line of the function body is byte-identical to the original `delete_review` (the `declare`, the `select * into target`, the not-found check, the ownership/admin check, the final `delete`) — only the new guard was added, nothing else changed.
- No `revoke`/`grant` statements appear in this migration (they're unchanged from the original and don't need restating).

- [ ] **Step 3: Commit**

```bash
git add supabase/migrations/20260718100100_delete_review_null_guard.sql
git commit -m "Add null auth.uid() guard to delete_review"
```

- [ ] **Step 4: STOP — do not push this migration yourself**

Report back that Task 1 is complete and committed, but **not applied to any database**. A human must run `supabase db push` before Task 2 (live verification) can happen.

---

## Task 2: Live verification (human-gated)

This task has no code changes. Before attempting anything in this task:

1. **Ask the human whether Task 1's migration (`20260718100100_delete_review_null_guard.sql`) has actually been applied via `supabase db push`.** Do not assume — confirm explicitly. If it hasn't been pushed yet, stop and wait.
2. Once confirmed live, this is purely a regression check — no new user-facing behavior was added, only a hardening guard. Verify:
   - A signed-in contractor with an existing review can still delete their own review via the normal UI flow on their own profile (or a profile they've reviewed) — exactly as before this fix.
   - An admin can still delete another user's review as a moderation action (same UI path as before).
   - A non-author, non-admin still cannot delete someone else's review (unchanged rejection).
   - A nonexistent `p_review_id` still produces "review not found" (unchanged).
   - **New hostile-client check**: calling `delete_review` directly via the Supabase client with no active session (no `Authorization` header) is now rejected with `"must be signed in to delete a review"` rather than any other behavior.
3. Report each checklist point as PASS/FAIL with what was observed. Do not claim success without having actually run the check.
