# `delete_review` — Null-Guard Fix — Design Spec

**Branch:** `fix/delete-review-null-guard` (base: `master`)

## Problem

`delete_review` (`supabase/migrations/20260712100600_delete_review_rpc.sql`, already merged and applied to production) is missing an independent `auth.uid() is null` guard. It relies solely on:

```sql
if auth.uid() <> target.reviewer_id and not public.has_role(auth.uid(), 'admin') then
  raise exception 'not authorized to delete this review';
end if;
```

If `auth.uid()` were ever null while PostgREST still let the call through as `authenticated` (e.g. a malformed/edge-case JWT with no `sub` claim), SQL's three-valued logic breaks down: `auth.uid() <> target.reviewer_id` evaluates to `NULL`, `has_role(null, 'admin')` evaluates to `false` so `not ...` is `true`, and `NULL and true` is `NULL`. PL/pgSQL treats a `NULL` `IF` condition as false, so the exception is silently **not** raised and execution falls through to the unconditional `delete` — deleting the review with zero ownership/admin check.

This exact gap was found (via adversarial code review) and fixed in `delete_project_comment` during the just-shipped project-feed-comments sub-project, which mirrored `delete_review`'s pattern and inherited the same gap. This spec closes the identical hole in the original.

## Goal

Add the same double-guard every other `authenticated`-only write RPC in this codebase already has (`post_project_comment`, `delete_project_comment`, `toggle_project_like`, `toggle_project_save`): grant-layer restriction to `authenticated` (already correct, unchanged) PLUS an explicit body-level null check as the very first statement.

## Non-Goals

- No change to the ownership/admin authorization logic itself — it's correct once `auth.uid()` is guaranteed non-null.
- No change to `submit_review`, `get_reviews_for_contractor`, or `get_my_review_status` — this fix is scoped to `delete_review` only.
- No table or grant changes — `delete_review`'s existing grants (`authenticated` only, `anon`/`public` revoked) are already correct.
- No frontend changes — the frontend already calls this RPC correctly; this is a server-side-only hardening fix.

## Design

Since the original migration is already applied to production, this is a new forward migration using `create or replace function` — not an edit to the original file (this project's established convention: never edit an already-applied migration).

```sql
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

Every line except the new null-check is byte-identical to the current function body. No `revoke`/`grant` statements needed — they're unchanged.

## Testing

Hostile-client checks:
- `delete_review` with no session (no `Authorization` header) rejected with the new "must be signed in..." message, not silently succeeding or falling through.
- Author deleting their own review still works.
- Admin deleting another user's review still works.
- Non-author, non-admin still rejected (existing behavior, unchanged).
- A nonexistent `p_review_id` still rejected with "review not found" (unchanged).

Real-browser regression check: sign in as a contractor with an existing review, delete it via the normal UI flow, confirm it still works exactly as before (this is a hardening fix, not a behavior change for any legitimate caller).

## Global Constraints

- Must not change `delete_review`'s grants, signature, or ownership/admin authorization logic — only add the null guard.
- Must not edit `20260712100600_delete_review_rpc.sql` directly — new forward migration only.
- No frontend changes.
