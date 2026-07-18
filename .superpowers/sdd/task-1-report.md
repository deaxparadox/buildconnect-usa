# Task 1: Migration Report — project_feed_comments

**Status:** DONE  
**Commit:** `7846ad5`  
**File Created:** `supabase/migrations/20260717100200_project_feed_comments.sql` (127 lines)

## Work Completed

### Step 1: Migration File Written
Created `supabase/migrations/20260717100200_project_feed_comments.sql` with the exact SQL specified in the task brief. The migration includes:

- **Table:** `public.project_comments` with zero direct grants, RLS enabled
  - Columns: `id` (PK), `project_id` (FK), `user_id` (FK), `comment` (text with length check), `created_at`
  - No uniqueness constraint (append-only thread, not a toggle like project_likes)

- **3 RPCs:**
  - `post_project_comment(uuid, text)` → returns table of (id, comment, created_at)
    - Validates auth, trims and length-checks comment
    - Grant: authenticated only (revoke public first)
  - `get_project_comments(uuid)` → returns setof project_comment_with_author
    - Joins with contractor_profiles for author metadata
    - Grant: anon + authenticated
  - `delete_project_comment(uuid)` → void
    - Author or admin check using `has_role(auth.uid(), 'admin')` pattern
    - Grant: authenticated only

- **Type:** `project_comment_with_author` composite type (id, comment, created_at, author_user_id, author_company_name, author_slug, author_logo_url)

- **get_project_feed Extension:** Added `comment_count int` attribute to `project_feed_item` type, and a new select-list expression computing comment count for each project

### Step 2: Self-Review Against Precedents

Compared the new migration against two precedent files:

#### Against `20260717100100_project_feed_likes.sql`:
- ✅ `get_project_feed` function body: Every line is byte-identical to the precedent except for:
  - Added comma after `liked_by_me` to accommodate the new list item
  - New line: `(select count(*) from public.project_comments pc where pc.project_id = p.id) as comment_count`
  - All spacing, indentation, and FROM/WHERE/ORDER/LIMIT clauses match exactly

#### Against `20260712100600_delete_review_rpc.sql` (Reviews migration):
- ✅ `delete_project_comment` authorization pattern matches `delete_review`:
  - Both fetch the full row, check if it exists, then check author-or-admin via `public.has_role(auth.uid(), 'admin')`
  - Same exception messages and error handling flow

#### Grant/Revoke Verification:
- ✅ `post_project_comment`: revoke public, grant authenticated (no anon—writing requires auth)
- ✅ `get_project_comments`: revoke public, grant anon + authenticated (reading is public)
- ✅ `delete_project_comment`: revoke public, grant authenticated (no anon—deletion requires auth)
- ✅ Table itself: enable RLS, zero grants (RPC-only access pattern per project_likes convention)

#### Zero-Grant Convention:
- ✅ Table has no `grant` statements for itself (RPC-only)
- ✅ Comment text is immutable post-creation (no UPDATE RPC), matching append-only comment thread design
- ✅ Ordering is by `created_at asc` (earliest first) per spec

### Step 3: Commit
Successfully committed with message: "Add project_comments table, post/get/delete comment RPCs, extend get_project_feed"

Commit hash: `7846ad5`  
Branch: `feature/project-feed-comments`

### NOT Applied
As required, the migration file is written and committed but **has not been applied to any database**. The local environment has no Supabase instance. A human must run `supabase db push` to apply this migration before Task 2 (TypeScript integration) or Task 3 (live verification) can proceed.

---

## Review Fix: Null Guard on delete_project_comment

**Critical Finding:** `delete_project_comment` lacked an explicit `auth.uid() is null` guard, creating a three-valued-logic vulnerability: if `auth.uid()` were ever null while PostgREST allowed the `authenticated` call through (malformed JWT, edge case), the authorization check would fail to raise the exception and the delete would proceed with zero auth check.

**Fix Applied:** Added explicit null-check as the first statement in the function body, matching the precedent established by `post_project_comment`:

```sql
if auth.uid() is null then
  raise exception 'must be signed in to delete a comment';
end if;
```

Inserted immediately after `begin` and before the `select * into target` line (line 81 in original).

**Verification:** No other changes to the file. Pattern matches `post_project_comment` (line 29-31) and aligns with codebase-wide double-guard convention (grant-layer restriction + explicit null-check in body).

**Diff Summary:**
- Lines changed: 3 added (null guard)
- Lines unchanged: all other content (table, types, other RPCs, get_project_feed, grants/revokes)
- File size: 130 lines (was 127)
