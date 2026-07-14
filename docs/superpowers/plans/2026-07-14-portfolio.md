# Portfolio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a contractor showcase real project photos (title + optional description + 1-5 photos) on their own public profile — the last actual feature gap in the core product before polish/deploy.

**Architecture:** Two new tables (`projects`, `project_photos`), a new Storage bucket (`project-photos`), and four `SECURITY DEFINER` RPCs (`create_project` write path, `delete_project`/`delete_project_photo` delete paths, `get_projects_for_contractor` public read path). Zero direct grants of any kind on either table — this project already learned the hard way (Reviews' `delete_review`) that a plain RLS `DELETE` policy silently no-ops without a matching `SELECT`/`ALL` policy, so Portfolio skips that dead end entirely and routes every access through an RPC from the start. Frontend adds a new `/dashboard/portfolio` management page and replaces the placeholder "Projects" section on `contractor.$slug.tsx` with a real read-only grid.

**Tech Stack:** Postgres/Supabase (migrations, RLS, `plpgsql`/`sql` functions, Storage), TanStack Start + React 19, `@tanstack/react-query`, `@supabase/supabase-js`, shadcn/ui, bun.

**Branch:** `feature/portfolio`, based on `master`. This branch does not exist yet — Task 1's implementer creates it (`git checkout -b feature/portfolio master`) before its first commit. Per this project's convention, only the human merges to `master` — do not merge or push at the end of this plan without being explicitly told to.

**Spec:** `docs/specs/2026-07-14-portfolio.md` — read it before Task 1. It went through one independent review round after the initial draft (verified against the actual codebase before being accepted): `create_project`'s original draft trusted `p_photo_urls` as free text with zero verification it pointed to a real object the caller owns; fixed by requiring the same `storage.objects` ownership join `admin_approve_verification` already established for `file_path`. This plan already reflects that fix (Task 3).

**Post-implementation note (deviation found and fixed during Task 3):** Task 3's own task reviewer found the ownership check itself had a bug — it extracted the bucket-relative path via `split_part(photo_url, '/project-photos/', 2)`, which only returns the segment between the 1st and 2nd occurrence of the delimiter, not everything after the first occurrence as the spec describes. A crafted URL containing `/project-photos/` twice (a real owned path in the first occurrence, an attacker-controlled domain wrapping it) could pass the check while the full raw URL — pointing outside Storage entirely — is what actually gets stored and rendered as `<img src>`. Escalated to the human as a real design fork (narrow extraction fix vs. a path-based redesign storing bucket-relative paths instead of URLs); the human chose the narrow fix, explicitly accepting a residual self-only limitation (a URL like `https://evil.example.com/project-photos/<caller's-own-real-path>` still passes the suffix-only check — nothing constrains what precedes the delimiter). Fixed as a new forward migration, `20260714100250_fix_create_project_photo_path_extraction.sql` (using `position()`/`substring()` to take everything after the first occurrence), per this project's convention of never editing an already-applied migration (established during Reviews' `delete_review` fix). See `.superpowers/sdd/task-3-report.md`'s "Fix: photo-path extraction bug" section for the full verification trail, including the corrected double-delimiter hostile-client test.

## Global Constraints

- **No direct `SELECT`/`INSERT`/`UPDATE`/`DELETE` grant to `anon`/`authenticated` on `public.projects` or `public.project_photos`, ever.** Every legitimate read or write goes through `create_project()`, `delete_project()`, `delete_project_photo()`, or `get_projects_for_contractor()`. Do not add a raw grant or an RLS policy "for convenience" in a later task.
- **This Supabase project auto-exposes new public-schema tables to `anon`/`authenticated` regardless of a migration's own `GRANT` statements** (documented precedent: `supabase/migrations/20260709100000_conversations_table.sql`). Every new table migration must `REVOKE ALL ... FROM anon, authenticated` before granting anything back — omitting a grant is not the same as denying it.
- **Every new function must explicitly `REVOKE EXECUTE ... FROM PUBLIC`, not just from named roles.** `CREATE FUNCTION` grants `EXECUTE` to `PUBLIC` implicitly at creation time (this codebase has missed this exact revoke once already — `search_contractors`, fixed in `20260710100150_contractor_profiles_base_table_lockdown.sql`).
- **Never trust a client-supplied Storage path/URL as pointing to what it claims.** `create_project`'s `p_photo_urls` parameter must be verified against real, owned `storage.objects` rows before being written to `project_photos` — exactly the join shape `admin_approve_verification` already uses for `file_path` (`supabase/migrations/20260707140100_admin_write_rpcs.sql`). Skipping this lets a hostile client bypass the bucket's own MIME/size limits (enforced only at real upload time) and inject arbitrary content into what renders as `<img src>` later.
- **The composite-null footgun does NOT apply to `get_projects_for_contractor`.** It is declared `RETURNS SETOF public.project_with_photos`, not a bare composite — a contractor with zero projects genuinely gets back an empty array at the client boundary, not a truthy all-null row. Do not add a defensive `.id` check for this one; it isn't needed and would be misleading given this project's other RPCs that DO have the footgun (`get_own_contractor_profile`, `get_public_contractor_by_slug`, `get_my_review_status`).
- **The auth-loading race.** `src/hooks/use-auth.ts`'s `useAuth()` starts as `{ user: null, loading: true }` and only resolves inside a `useEffect`. Any render branch on `user`/`!user` on `contractor.$slug.tsx` must also gate on `authLoading`, following the page's existing pattern (`authLoading ? null : user ? <A/> : <B/>`).
- **Frontend RPC calls use `p_`-prefixed parameter names matching the SQL function signature exactly** — this codebase's established convention, adopted because plain names like `title`/`description` would collide with `projects` table column names inside the function body.
- **Package manager is `bun`.** Never use `npm`/`npx`; use `bunx` for one-off tool runs.
- **Migrations are written and reviewed here, but only the human runs `supabase db push`.** After writing a migration, stop and ask the human to run it, then wait for their explicit confirmation before writing any hostile-client test that depends on it.
- **This project has no automated test suite.** `bunx tsc --noEmit` is the typecheck-equivalent gate for frontend changes. DB logic is verified via a throwaway Node hostile-client script (pattern shown in Task 1) using `SUPABASE_URL`/`SUPABASE_PUBLISHABLE_KEY` from `.env` — **never** the `VITE_`-prefixed equivalents. Frontend UI behavior is verified in a real browser — delegate this to a `canary:session-agent` subagent, since implementers have no direct browser access.
- **Caps are enforced in the RPC, not a table `CHECK` constraint**: up to 10 projects per contractor, up to 5 photos per project (Postgres can't express a row-count limit as a `CHECK`).
- **Not gated by membership tier.** A contractor managing their own showcase is not tier-gated, same as editing their profile or writing/receiving reviews (only directory browsing/search and new-conversation initiation are gated).

---

## Task 1: `projects` + `project_photos` tables

**Files:**
- Create: `supabase/migrations/20260714100000_projects_tables.sql`

**Interfaces:**
- Consumes: `public.contractor_profiles(id)` (existing).
- Produces: `public.projects` table — columns `id uuid`, `contractor_id uuid`, `title text`, `description text`, `created_at timestamptz`. `public.project_photos` table — columns `id uuid`, `project_id uuid`, `photo_url text`, `created_at timestamptz`. Both RLS-enabled with zero grants to `anon`/`authenticated`. Later tasks' RPCs read/write these as `SECURITY DEFINER`, bypassing RLS entirely (expected — RLS here only exists so `ENABLE ROW LEVEL SECURITY` is on, there's no policy surface at all since there's no grant to filter).

- [ ] **Step 1: Create the branch**

```bash
git checkout master
git pull
git checkout -b feature/portfolio
```

- [ ] **Step 2: Write the migration**

```sql
-- Portfolio, Week 2 item (project photos on a contractor's own profile).
-- See docs/specs/2026-07-14-portfolio.md.

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  contractor_id uuid not null references public.contractor_profiles(id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  description text,
  created_at timestamptz not null default now()
);

create table public.project_photos (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  photo_url text not null,
  created_at timestamptz not null default now()
);

-- Read pattern is always "projects for one contractor, newest first"
-- (get_projects_for_contractor, Task 4) -- index for that. Photo lookups by
-- project_id are the only other access pattern (delete_project_photo, and
-- get_projects_for_contractor's per-project photo aggregation).
create index projects_contractor_created_at_idx on public.projects (contractor_id, created_at desc);
create index project_photos_project_id_idx on public.project_photos (project_id);

alter table public.projects enable row level security;
alter table public.project_photos enable row level security;

-- This project's Supabase instance auto-exposes new public-schema tables to
-- anon/authenticated regardless of a migration's own GRANT statements
-- (documented precedent: 20260709100000_conversations_table.sql). Revoke
-- everything first.
revoke all on public.projects from anon, authenticated;
revoke all on public.project_photos from anon, authenticated;

-- Zero direct grants of any kind -- unlike Reviews' original plain-RLS
-- DELETE policy, which was tried and found to silently no-op (a DELETE
-- needs a matching SELECT/ALL policy too, confirmed against the Postgres
-- CREATE POLICY docs; see docs/specs/2026-07-14-portfolio.md's "Security
-- model" section). Skip that dead end entirely: every legitimate read or
-- write to projects/project_photos goes through create_project (Task 3),
-- get_projects_for_contractor (Task 4), or
-- delete_project/delete_project_photo (Task 5) -- all SECURITY DEFINER, so RLS
-- being enabled-with-no-policies here is intentional, not incomplete.
```

- [ ] **Step 3: Ask the human to apply the migration**

Tell the human: "Migration `20260714100000_projects_tables.sql` is ready — please run `supabase db push` and confirm it applied cleanly." Wait for their explicit confirmation before continuing.

- [ ] **Step 4: Hostile-client verification**

Write a throwaway Node script (delete it after this task; do not commit it):

```js
// scratch-verify-task1.mjs -- throwaway, not committed
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_PUBLISHABLE_KEY;
const stamp = Date.now();

async function signUp(email) {
  const client = createClient(url, key);
  const { data, error } = await client.auth.signUp({ email, password: "test-password-123!" });
  if (error) throw error;
  return { client, userId: data.user.id };
}

const a = await signUp(`portfolio-task1-a-${stamp}@rahul-test-buildconnect.dev`);

// Direct SELECT on both tables: no grant at all, so PostgREST returns
// 200/[] (RLS silently filters), not an error.
const selP = await a.client.from("projects").select("*");
console.log("direct select projects (expect empty, no rows visible):", selP.data, selP.error);
const selPh = await a.client.from("project_photos").select("*");
console.log("direct select project_photos (expect empty, no rows visible):", selPh.data, selPh.error);

// Direct INSERT on both tables: should be rejected -- no INSERT grant exists.
const insP = await a.client.from("projects").insert({ contractor_id: a.userId, title: "hack" });
console.log("direct insert projects (expect a permission error):", insP.error?.message);
const insPh = await a.client.from("project_photos").insert({ project_id: a.userId, photo_url: "http://evil.example/x.png" });
console.log("direct insert project_photos (expect a permission error):", insPh.error?.message);
```

Run: `node scratch-verify-task1.mjs`

Expected: both selects return `[]` with no error; both inserts return a permission-denied error. If either insert succeeds, stop — the grant lockdown is wrong and must be fixed before continuing to Task 2.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20260714100000_projects_tables.sql
git commit -m "Add projects/project_photos tables, zero direct anon/authenticated grants from the start"
```

---

## Task 2: `project-photos` Storage bucket

**Files:**
- Create: `supabase/migrations/20260714100100_project_photos_storage_bucket.sql`

**Interfaces:**
- Consumes: none new (uses Supabase's built-in `storage.buckets`/`storage.objects`, same as the existing `logos` bucket in `supabase/migrations/20260706120000_storage_buckets.sql`).
- Produces: `project-photos` bucket (`public = true`, `file_size_limit = 5242880`, `allowed_mime_types` = png/jpeg/webp) with owner-folder-scoped insert/update/delete policies on `storage.objects`. Task 3's `create_project` verifies uploads land here; Task 6's frontend uploads directly to this bucket via `supabase.storage.from("project-photos")`.

- [ ] **Step 1: Write the migration**

```sql
-- Portfolio: project-photos Storage bucket. See docs/specs/2026-07-14-portfolio.md,
-- "Storage" section. Matches the existing logos bucket pattern
-- (supabase/migrations/20260706120000_storage_buckets.sql) -- public, owner-
-- folder-scoped writes, no SELECT policy needed since public=true serves
-- objects via the public URL endpoint independent of storage.objects RLS.
-- 5MB limit (vs. logos' 2MB) -- these are showcase photos where resolution
-- genuinely matters, not a profile thumbnail.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('project-photos', 'project-photos', true, 5242880, array['image/png','image/jpeg','image/webp'])
on conflict (id) do nothing;

create policy "project-photos owner insert"
on storage.objects for insert to authenticated
with check (bucket_id = 'project-photos' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "project-photos owner update"
on storage.objects for update to authenticated
using (bucket_id = 'project-photos' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'project-photos' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "project-photos owner delete"
on storage.objects for delete to authenticated
using (bucket_id = 'project-photos' and (storage.foldername(name))[1] = auth.uid()::text);
```

- [ ] **Step 2: Ask the human to apply the migration**

Tell the human: "Migration `20260714100100_project_photos_storage_bucket.sql` is ready — please run `supabase db push` and confirm it applied cleanly." Wait for their explicit confirmation before continuing.

- [ ] **Step 3: Hostile-client verification**

```js
// scratch-verify-task2.mjs -- throwaway, not committed
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_PUBLISHABLE_KEY;
const stamp = Date.now();

async function signUp(email) {
  const client = createClient(url, key);
  const { data, error } = await client.auth.signUp({ email, password: "test-password-123!" });
  if (error) throw error;
  return { client, userId: data.user.id };
}

const a = await signUp(`portfolio-task2-a-${stamp}@rahul-test-buildconnect.dev`);
const b = await signUp(`portfolio-task2-b-${stamp}@rahul-test-buildconnect.dev`);

const tinyPng = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108020000009077" +
  "53de0000000c4944415408d763f8cfc0c0c00000030101007d5c3a570000000049454e44ae426082",
  "hex"
);

// 1. Own folder, allowed MIME -- must succeed.
const ownUpload = await a.client.storage.from("project-photos").upload(`${a.userId}/test.png`, tinyPng, { contentType: "image/png" });
console.log("own folder upload (expect success, no error):", ownUpload.error);

// 2. Another user's folder -- must be rejected.
const crossUpload = await a.client.storage.from("project-photos").upload(`${b.userId}/test.png`, tinyPng, { contentType: "image/png" });
console.log("cross-user folder upload (expect a permission error):", crossUpload.error?.message);

// 3. Disallowed MIME type -- must be rejected by the bucket's own constraint.
const badMime = await a.client.storage.from("project-photos").upload(`${a.userId}/test.txt`, Buffer.from("not an image"), { contentType: "text/plain" });
console.log("disallowed MIME (expect a bucket-constraint error):", badMime.error?.message);
```

Run: `node scratch-verify-task2.mjs`

Expected: (1) no error; (2) permission error; (3) a bucket MIME-type rejection error. If (2) succeeds, stop — the owner-folder policy is wrong and must be fixed before continuing to Task 3 (Task 3's `create_project` ownership check depends on this holding).

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260714100100_project_photos_storage_bucket.sql
git commit -m "Add project-photos Storage bucket, owner-folder-scoped like logos"
```

---

## Task 3: `create_project` (write path)

**Files:**
- Create: `supabase/migrations/20260714100200_create_project_rpc.sql`

**Interfaces:**
- Consumes: `public.projects`/`public.project_photos` (Task 1), `project-photos` bucket (Task 2), `public.contractor_profiles` (existing, `id`/`user_id` columns).
- Produces: `public.create_project(p_title text, p_description text, p_photo_urls text[]) returns uuid` — `SECURITY DEFINER`, granted to `authenticated` only. Task 6's frontend calls this after uploading photos.

- [ ] **Step 1: Write the migration**

```sql
-- Portfolio: create_project write path. See docs/specs/2026-07-14-portfolio.md,
-- "create_project" section -- including the storage-ownership check added
-- during independent spec review (finding #1): never trust a client-supplied
-- photo URL as pointing to what it claims.

create or replace function public.create_project(p_title text, p_description text, p_photo_urls text[])
returns uuid
language plpgsql security definer set search_path=public as $$
declare
  target_contractor_id uuid;
  existing_project_count int;
  new_project_id uuid;
  photo_url text;
  photo_path text;
begin
  select id into target_contractor_id from public.contractor_profiles where user_id = auth.uid();
  if target_contractor_id is null then
    raise exception 'create a company profile before adding a portfolio project';
  end if;

  if p_title is null or length(trim(p_title)) = 0 then
    raise exception 'title is required';
  end if;

  if p_photo_urls is null or array_length(p_photo_urls, 1) is null or array_length(p_photo_urls, 1) = 0 then
    raise exception 'at least one photo is required';
  end if;

  if array_length(p_photo_urls, 1) > 5 then
    raise exception 'a project can have at most 5 photos';
  end if;

  select count(*) into existing_project_count from public.projects where contractor_id = target_contractor_id;
  if existing_project_count >= 10 then
    raise exception 'you already have the maximum of 10 projects';
  end if;

  -- Never trust a client-supplied photo URL as pointing to what it claims --
  -- verify each one is a real object the caller owns in project-photos,
  -- same storage.objects join admin_approve_verification already
  -- established for file_path (supabase/migrations/20260707140100_admin_write_rpcs.sql).
  -- Without this, a hostile client could bypass the bucket's own MIME/size
  -- limits (enforced only at real upload time) and inject arbitrary/
  -- external/oversized content into what renders as <img src> on their own
  -- public profile.
  foreach photo_url in array p_photo_urls loop
    photo_path := split_part(photo_url, '/project-photos/', 2);
    if photo_path = '' or not exists (
      select 1 from storage.objects
      where bucket_id = 'project-photos'
        and name = photo_path
        and (storage.foldername(name))[1] = auth.uid()::text
    ) then
      raise exception 'photo URL is not a valid uploaded file you own';
    end if;
  end loop;

  insert into public.projects (contractor_id, title, description)
  values (target_contractor_id, trim(p_title), nullif(trim(coalesce(p_description, '')), ''))
  returning id into new_project_id;

  -- Insert in array order (not a set-based bulk insert) so created_at values
  -- are monotonic and reflect true upload order, per Scope decision 5
  -- (upload order within a project, no manual reordering).
  foreach photo_url in array p_photo_urls loop
    insert into public.project_photos (project_id, photo_url) values (new_project_id, photo_url);
  end loop;

  return new_project_id;
end;
$$;

revoke execute on function public.create_project(text, text, text[]) from public, anon, authenticated;
grant execute on function public.create_project(text, text, text[]) to authenticated;
```

- [ ] **Step 2: Ask the human to apply the migration**

Tell the human: "Migration `20260714100200_create_project_rpc.sql` is ready — please run `supabase db push` and confirm it applied cleanly." Wait for their explicit confirmation before continuing.

- [ ] **Step 3: Hostile-client verification**

```js
// scratch-verify-task3.mjs -- throwaway, not committed
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_PUBLISHABLE_KEY;
const stamp = Date.now();

async function signUp(email) {
  const client = createClient(url, key);
  const { data, error } = await client.auth.signUp({ email, password: "test-password-123!" });
  if (error) throw error;
  return { client, userId: data.user.id };
}

async function makeContractor(client, userId, label) {
  const { error } = await client.from("contractor_profiles").insert({
    user_id: userId, slug: `${label}-${stamp}`, company_name: `Test Co ${label}`,
  });
  if (error) throw error;
}

const a = await signUp(`portfolio-task3-a-${stamp}@rahul-test-buildconnect.dev`);
const b = await signUp(`portfolio-task3-b-${stamp}@rahul-test-buildconnect.dev`);

const tinyPng = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108020000009077" +
  "53de0000000c4944415408d763f8cfc0c0c00000030101007d5c3a570000000049454e44ae426082",
  "hex"
);

async function upload(client, userId, name) {
  const path = `${userId}/${name}`;
  const { error } = await client.storage.from("project-photos").upload(path, tinyPng, { contentType: "image/png" });
  if (error) throw error;
  const { data } = client.storage.from("project-photos").getPublicUrl(path);
  return data.publicUrl;
}

// 1. No contractor_profiles row yet -- must be rejected.
const noProfile = await a.client.rpc("create_project", { p_title: "Test", p_description: null, p_photo_urls: ["https://example.com/x.png"] });
console.log("no contractor profile (expect error):", noProfile.error?.message);

await makeContractor(a.client, a.userId, "a");
await makeContractor(b.client, b.userId, "b");

const aUrl1 = await upload(a.client, a.userId, "photo1.png");

// 2. Empty title -- must be rejected.
const emptyTitle = await a.client.rpc("create_project", { p_title: "   ", p_description: null, p_photo_urls: [aUrl1] });
console.log("empty title (expect error):", emptyTitle.error?.message);

// 3. Zero photos -- must be rejected.
const zeroPhotos = await a.client.rpc("create_project", { p_title: "Kitchen remodel", p_description: null, p_photo_urls: [] });
console.log("zero photos (expect error):", zeroPhotos.error?.message);

// 4. An arbitrary external URL, never uploaded at all -- must be rejected.
const externalUrl = await a.client.rpc("create_project", { p_title: "Kitchen remodel", p_description: null, p_photo_urls: ["https://evil.example.com/hotlink.png"] });
console.log("external URL, never uploaded (expect error):", externalUrl.error?.message);

// 5. Another user's real, owned photo URL -- must be rejected (proves the
// ownership check, not just an existence check).
const bUrl1 = await upload(b.client, b.userId, "photo1.png");
const stolenUrl = await a.client.rpc("create_project", { p_title: "Kitchen remodel", p_description: null, p_photo_urls: [bUrl1] });
console.log("another user's real owned photo (expect error):", stolenUrl.error?.message);

// 6. A real, owned photo URL, with a description -- must succeed.
const ok = await a.client.rpc("create_project", { p_title: "Kitchen remodel", p_description: "Full gut renovation", p_photo_urls: [aUrl1] });
console.log("valid create (expect success, returns a uuid):", ok.data, ok.error);

// 7. Six photos -- must be rejected.
const sixUrls = [];
for (let i = 0; i < 6; i++) sixUrls.push(await upload(a.client, a.userId, `six-${i}.png`));
const sixPhotos = await a.client.rpc("create_project", { p_title: "Too many photos", p_description: null, p_photo_urls: sixUrls });
console.log("6 photos (expect error):", sixPhotos.error?.message);

// 8. Hit the 10-project cap (1 project already created in step 6 -- create 9 more, then an 11th).
for (let i = 0; i < 9; i++) {
  const url = await upload(a.client, a.userId, `cap-${i}.png`);
  const { error } = await a.client.rpc("create_project", { p_title: `Project ${i}`, p_description: null, p_photo_urls: [url] });
  if (error) throw error;
}
const eleventhUrl = await upload(a.client, a.userId, "eleventh.png");
const eleventh = await a.client.rpc("create_project", { p_title: "Eleventh project", p_description: null, p_photo_urls: [eleventhUrl] });
console.log("11th project (expect error, at the 10-project cap):", eleventh.error?.message);
```

Run: `node scratch-verify-task3.mjs`

Expected, in order: (1) error, (2) error, (3) error, (4) error, (5) error, (6) no error (a uuid returned), (7) error, (8) error on the 11th attempt. If step 5 succeeds (no error), stop immediately — this is the exact gap the independent spec review caught, and it must be fixed before continuing to Task 4.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260714100200_create_project_rpc.sql
git commit -m "Add create_project RPC with storage-ownership verification on every photo URL"
```

---

## Task 4: `get_projects_for_contractor` (public read path)

**Files:**
- Create: `supabase/migrations/20260714100300_get_projects_for_contractor.sql`

**Interfaces:**
- Consumes: `public.projects`/`public.project_photos` (Task 1).
- Produces: `public.project_with_photos` composite type (fields: `id uuid`, `title text`, `description text`, `created_at timestamptz`, `photos jsonb`). `public.get_projects_for_contractor(p_contractor_id uuid) returns setof public.project_with_photos` — `SECURITY DEFINER`, ungated, granted to `anon` and `authenticated`. Task 5's own verification script, and Task 6 and Task 7's frontend, all consume this directly.

- [ ] **Step 1: Write the migration**

```sql
-- Portfolio: public read path. See docs/specs/2026-07-14-portfolio.md,
-- "get_projects_for_contractor" section.

create type public.project_with_photos as (
  id uuid,
  title text,
  description text,
  created_at timestamptz,
  photos jsonb
);

-- Ungated, callable by anyone including signed-out visitors -- same trust
-- level as get_reviews_for_contractor, since project photos are
-- public-facing content on an already-public profile page. Genuinely
-- SETOF -- a zero-project contractor gets back an empty array, not a
-- truthy all-null row (no composite-null footgun here, unlike
-- get_own_contractor_profile / get_public_contractor_by_slug /
-- get_my_review_status, which are all bare RETURNS <type>).
-- photos is coalesced to '[]'::jsonb (not left null) so a project that's
-- been deleted down to 0 photos via delete_project_photo (accepted known
-- limitation, no floor enforced there) still renders as an empty gallery
-- on the frontend rather than a null crash.
create or replace function public.get_projects_for_contractor(p_contractor_id uuid)
returns setof public.project_with_photos
language sql security definer set search_path=public stable as $$
  select
    p.id, p.title, p.description, p.created_at,
    coalesce(
      (select jsonb_agg(jsonb_build_object('id', ph.id, 'photo_url', ph.photo_url, 'created_at', ph.created_at) order by ph.created_at)
       from public.project_photos ph where ph.project_id = p.id),
      '[]'::jsonb
    ) as photos
  from public.projects p
  where p.contractor_id = p_contractor_id
  order by p.created_at desc;
$$;

revoke execute on function public.get_projects_for_contractor(uuid) from public;
grant execute on function public.get_projects_for_contractor(uuid) to anon, authenticated;
```

- [ ] **Step 2: Ask the human to apply the migration**

Tell the human: "Migration `20260714100300_get_projects_for_contractor.sql` is ready — please run `supabase db push` and confirm it applied cleanly." Wait for their explicit confirmation before continuing.

- [ ] **Step 3: Hostile-client verification**

Reuse Task 3's `a` contractor (or re-run a shortened version of Task 3's script to recreate a contractor with at least one project if it no longer exists).

```js
// scratch-verify-task4.mjs -- throwaway, not committed
import { createClient } from "@supabase/supabase-js";
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_PUBLISHABLE_KEY;

// Fully signed-out client -- no auth at all.
const anon = createClient(url, key);

const { data, error } = await anon.rpc("get_projects_for_contractor", {
  p_contractor_id: "<a real contractor_profiles.id from Task 3's test data>",
});
console.log("signed-out read (expect an array of projects, newest first, no error):", data, error);
console.log("first project's photos field is a real jsonb array (expect an array of {id, photo_url, created_at} objects):", data?.[0]?.photos);

const { data: empty } = await anon.rpc("get_projects_for_contractor", { p_contractor_id: "00000000-0000-0000-0000-000000000000" });
console.log("nonexistent contractor (expect an empty array, not an error or a null row):", empty);
```

Run: `node scratch-verify-task4.mjs` (filling in a real `contractor_profiles.id` printed by Task 3's script)

Expected: the signed-out read returns the array of projects with real `photos` jsonb arrays, no error; the nonexistent-contractor call returns `[]`, confirming the genuine `SETOF` empty-array behavior (not the composite-null footgun).

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260714100300_get_projects_for_contractor.sql
git commit -m "Add get_projects_for_contractor RPC, ungated, genuine SETOF empty array for zero projects"
```

---

## Task 5: `delete_project` + `delete_project_photo`

**Files:**
- Create: `supabase/migrations/20260714100400_delete_project_rpcs.sql`

**Interfaces:**
- Consumes: `public.projects`/`public.project_photos` (Task 1), `public.contractor_profiles` (existing, `id`/`user_id`), `public.has_role(uuid, public.app_role)` (existing), `get_projects_for_contractor` (Task 4, used only by this task's own verification script to look up a photo id — not a runtime dependency of the RPCs themselves).
- Produces: `public.delete_project(p_project_id uuid) returns void` and `public.delete_project_photo(p_photo_id uuid) returns void` — both `SECURITY DEFINER`, granted to `authenticated` only. Task 6's frontend calls both; Task 7's admin-remove action on the public profile calls `delete_project`.

- [ ] **Step 1: Write the migration**

```sql
-- Portfolio: delete paths. See docs/specs/2026-07-14-portfolio.md,
-- "delete_project" and "delete_project_photo" sections. Same authorization
-- shape as Reviews' delete_review (supabase/migrations/20260712100600_delete_review_rpc.sql):
-- look up the row, reject "not found" if absent, reject "not authorized"
-- unless the caller owns it or is an admin, then delete.

create or replace function public.delete_project(p_project_id uuid)
returns void
language plpgsql security definer set search_path=public as $$
declare
  target public.projects;
  owner_user_id uuid;
begin
  select * into target from public.projects where id = p_project_id;
  if target.id is null then
    raise exception 'project not found';
  end if;

  select user_id into owner_user_id from public.contractor_profiles where id = target.contractor_id;

  if auth.uid() <> owner_user_id and not public.has_role(auth.uid(), 'admin') then
    raise exception 'not authorized to delete this project';
  end if;

  -- Cascades to project_photos via the project_id foreign key (Task 1).
  delete from public.projects where id = p_project_id;
end;
$$;

revoke execute on function public.delete_project(uuid) from public, anon, authenticated;
grant execute on function public.delete_project(uuid) to authenticated;

create or replace function public.delete_project_photo(p_photo_id uuid)
returns void
language plpgsql security definer set search_path=public as $$
declare
  target public.project_photos;
  parent public.projects;
  owner_user_id uuid;
begin
  select * into target from public.project_photos where id = p_photo_id;
  if target.id is null then
    raise exception 'photo not found';
  end if;

  select * into parent from public.projects where id = target.project_id;
  select user_id into owner_user_id from public.contractor_profiles where id = parent.contractor_id;

  if auth.uid() <> owner_user_id and not public.has_role(auth.uid(), 'admin') then
    raise exception 'not authorized to delete this photo';
  end if;

  -- No floor enforced here -- can leave a project with 0 photos (accepted
  -- known limitation, docs/specs/2026-07-14-portfolio.md's "Known
  -- limitation" section; create_project's 1-5 check only runs at creation).
  delete from public.project_photos where id = p_photo_id;
end;
$$;

revoke execute on function public.delete_project_photo(uuid) from public, anon, authenticated;
grant execute on function public.delete_project_photo(uuid) to authenticated;
```

- [ ] **Step 2: Ask the human to apply the migration**

Tell the human: "Migration `20260714100400_delete_project_rpcs.sql` is ready — please run `supabase db push` and confirm it applied cleanly." Wait for their explicit confirmation before continuing.

- [ ] **Step 3: Hostile-client verification**

This requires an existing admin test account (reuse one from a prior sub-project's testing, same as Reviews' Task 5 browser check did) — substitute its real credentials where marked below.

```js
// scratch-verify-task5.mjs -- throwaway, not committed
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_PUBLISHABLE_KEY;
const stamp = Date.now();

async function signUp(email) {
  const client = createClient(url, key);
  const { data, error } = await client.auth.signUp({ email, password: "test-password-123!" });
  if (error) throw error;
  return { client, userId: data.user.id };
}

async function makeContractor(client, userId, label) {
  const { error } = await client.from("contractor_profiles").insert({
    user_id: userId, slug: `${label}-${stamp}`, company_name: `Test Co ${label}`,
  });
  if (error) throw error;
}

const a = await signUp(`portfolio-task5-a-${stamp}@rahul-test-buildconnect.dev`);
const b = await signUp(`portfolio-task5-b-${stamp}@rahul-test-buildconnect.dev`);
await makeContractor(a.client, a.userId, "a");

const tinyPng = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108020000009077" +
  "53de0000000c4944415408d763f8cfc0c0c00000030101007d5c3a570000000049454e44ae426082",
  "hex"
);
const path1 = `${a.userId}/photo1.png`;
const path2 = `${a.userId}/photo2.png`;
await a.client.storage.from("project-photos").upload(path1, tinyPng, { contentType: "image/png" });
await a.client.storage.from("project-photos").upload(path2, tinyPng, { contentType: "image/png" });
const url1 = a.client.storage.from("project-photos").getPublicUrl(path1).data.publicUrl;
const url2 = a.client.storage.from("project-photos").getPublicUrl(path2).data.publicUrl;

const { data: projectId } = await a.client.rpc("create_project", { p_title: "Deck build", p_description: null, p_photo_urls: [url1, url2] });

// 1. Non-owner, non-admin -- delete_project must be rejected.
const nonOwnerDelete = await b.client.rpc("delete_project", { p_project_id: projectId });
console.log("non-owner delete_project (expect error):", nonOwnerDelete.error?.message);

// 2. Owner deletes one photo -- must succeed, project remains.
const { data: photoRows } = await a.client.rpc("get_projects_for_contractor", { p_contractor_id: (await a.client.rpc("get_own_contractor_profile")).data.id });
const firstPhotoId = photoRows[0].photos[0].id;
const ownerDeletePhoto = await a.client.rpc("delete_project_photo", { p_photo_id: firstPhotoId });
console.log("owner delete_project_photo (expect success, no error):", ownerDeletePhoto.error);

// 3. Owner deletes the whole project -- must succeed.
const ownerDeleteProject = await a.client.rpc("delete_project", { p_project_id: projectId });
console.log("owner delete_project (expect success, no error):", ownerDeleteProject.error);

// 4. Admin can delete another user's project -- sign in as an existing
// admin test account and repeat against a freshly created project.
const url3 = a.client.storage.from("project-photos").getPublicUrl(`${a.userId}/photo3.png`).data.publicUrl;
await a.client.storage.from("project-photos").upload(`${a.userId}/photo3.png`, tinyPng, { contentType: "image/png" });
const { data: secondProjectId } = await a.client.rpc("create_project", { p_title: "Second project", p_description: null, p_photo_urls: [url3] });

const admin = createClient(url, key);
await admin.auth.signInWithPassword({ email: "<existing admin test account email>", password: "<existing admin test account password>" });
const adminDelete = await admin.rpc("delete_project", { p_project_id: secondProjectId });
console.log("admin delete_project on another user's project (expect success, no error):", adminDelete.error);
```

Run: `node scratch-verify-task5.mjs` (filling in the real admin test account credentials)

Expected: (1) error, (2) no error, (3) no error, (4) no error. If (1) succeeds (no error), stop — the ownership check is broken and must be fixed before continuing to Task 6.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260714100400_delete_project_rpcs.sql
git commit -m "Add delete_project and delete_project_photo RPCs, owner-or-admin authorization"
```

---

## Task 6: `/dashboard/portfolio` management page

**Files:**
- Create: `src/routes/_authenticated/dashboard/portfolio.tsx`

**Interfaces:**
- Consumes: `get_own_contractor_profile()` (existing, `supabase/migrations/20260711100000_get_own_contractor_profile_hide_stripe_ids.sql`), `get_projects_for_contractor` (Task 4), `create_project` (Task 3), `delete_project`/`delete_project_photo` (Task 5), `project-photos` bucket (Task 2), `Route.useRouteContext()` (existing pattern, see `src/routes/_authenticated/dashboard/verification.tsx`).
- Produces: the `/dashboard/portfolio` route. Nothing downstream in this plan consumes its exports (Task 7's public-facing section is a separate component reading the same RPC independently).

- [ ] **Step 1: Write the route**

Create `src/routes/_authenticated/dashboard/portfolio.tsx`:

```tsx
import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Loader2, Trash2, ImagePlus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export const Route = createFileRoute("/_authenticated/dashboard/portfolio")({
  head: () => ({ meta: [{ title: "Portfolio — BuildConnect USA" }] }),
  component: PortfolioPage,
});

interface ProjectPhoto {
  id: string;
  photo_url: string;
  created_at: string;
}

interface ProjectWithPhotos {
  id: string;
  title: string;
  description: string | null;
  created_at: string;
  photos: ProjectPhoto[];
}

const MAX_PHOTOS = 5;
const MAX_PROJECTS = 10;

function PortfolioPage() {
  const { user } = Route.useRouteContext();
  const qc = useQueryClient();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [creating, setCreating] = useState(false);
  const [deletingProjectId, setDeletingProjectId] = useState<string | null>(null);
  const [deletingPhotoId, setDeletingPhotoId] = useState<string | null>(null);

  const { data: profile, isLoading: loadingProfile } = useQuery({
    queryKey: ["contractor_profile", user.id],
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("get_own_contractor_profile");
      if (error) throw error;
      // Non-SETOF composite -- check a real column, never object truthiness
      // (same quirk as get_public_contractor_by_slug / get_my_review_status).
      if (!data?.id) return null;
      return data;
    },
  });

  const { data: projects, isLoading: loadingProjects } = useQuery({
    queryKey: ["projects_for_contractor", profile?.id],
    enabled: !!profile?.id,
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("get_projects_for_contractor", {
        p_contractor_id: profile.id,
      });
      if (error) throw error;
      return (data ?? []) as ProjectWithPhotos[];
    },
  });

  const projectList = projects ?? [];
  const atProjectCap = projectList.length >= MAX_PROJECTS;

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(e.target.files ?? []);
    if (selected.length > MAX_PHOTOS) {
      toast.error(`Choose at most ${MAX_PHOTOS} photos`);
      e.target.value = "";
      return;
    }
    setFiles(selected);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (title.trim().length === 0) {
      toast.error("Title is required");
      return;
    }
    if (files.length === 0) {
      toast.error("Add at least one photo");
      return;
    }
    setCreating(true);
    try {
      const photoUrls: string[] = [];
      for (const file of files) {
        const ext = file.name.split(".").pop();
        const path = `${user.id}/${crypto.randomUUID()}.${ext}`;
        const { error: uploadError } = await supabase.storage.from("project-photos").upload(path, file);
        if (uploadError) throw uploadError;
        const { data } = supabase.storage.from("project-photos").getPublicUrl(path);
        photoUrls.push(data.publicUrl);
      }

      const { error } = await (supabase as any).rpc("create_project", {
        p_title: title.trim(),
        p_description: description.trim() || null,
        p_photo_urls: photoUrls,
      });
      if (error) throw error;

      toast.success("Project added");
      setTitle("");
      setDescription("");
      setFiles([]);
      await qc.invalidateQueries({ queryKey: ["projects_for_contractor", profile.id] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to add project");
    } finally {
      setCreating(false);
    }
  }

  async function handleDeleteProject(projectId: string) {
    setDeletingProjectId(projectId);
    try {
      const { error } = await (supabase as any).rpc("delete_project", { p_project_id: projectId });
      if (error) throw error;
      toast.success("Project deleted");
      await qc.invalidateQueries({ queryKey: ["projects_for_contractor", profile?.id] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete project");
    } finally {
      setDeletingProjectId(null);
    }
  }

  async function handleDeletePhoto(photoId: string) {
    setDeletingPhotoId(photoId);
    try {
      const { error } = await (supabase as any).rpc("delete_project_photo", { p_photo_id: photoId });
      if (error) throw error;
      toast.success("Photo removed");
      await qc.invalidateQueries({ queryKey: ["projects_for_contractor", profile?.id] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to remove photo");
    } finally {
      setDeletingPhotoId(null);
    }
  }

  if (loadingProfile) {
    return (
      <div className="container-app flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="container-app py-12 max-w-3xl">
        <Link to="/dashboard" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="mr-1 h-4 w-4" /> Back to dashboard
        </Link>
        <h1 className="mt-4 font-display text-3xl font-bold uppercase">Portfolio</h1>
        <p className="mt-4 text-muted-foreground">
          You need to create your company profile before you can add portfolio projects.
        </p>
        <Link
          to="/dashboard"
          className="mt-6 inline-flex items-center border border-border bg-background px-3 py-2 text-sm font-medium hover:bg-accent"
        >
          Go to dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="container-app py-12 max-w-3xl">
      <Link to="/dashboard" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="mr-1 h-4 w-4" /> Back to dashboard
      </Link>

      <h1 className="mt-4 font-display text-3xl font-bold uppercase">Portfolio</h1>
      <p className="mt-2 text-muted-foreground">
        Showcase real project photos on your public profile. Up to {MAX_PROJECTS} projects, {MAX_PHOTOS} photos each.
      </p>

      {atProjectCap ? (
        <div className="mt-8 border border-border bg-card p-4 text-sm text-muted-foreground">
          You've reached the maximum of {MAX_PROJECTS} projects. Delete one below to add another.
        </div>
      ) : (
        <form onSubmit={handleCreate} className="mt-8 space-y-4 border border-border bg-card p-6">
          <h2 className="font-display text-lg font-bold uppercase">Add a project</h2>
          <div>
            <Label>Title *</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Kitchen remodel" />
          </div>
          <div>
            <Label>Description</Label>
            <Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional details about the project" />
          </div>
          <div>
            <Label>Photos (1-{MAX_PHOTOS})</Label>
            <Input type="file" accept="image/png,image/jpeg,image/webp" multiple onChange={handleFileChange} />
            {files.length > 0 && <p className="mt-1 text-xs text-muted-foreground">{files.length} photo{files.length === 1 ? "" : "s"} selected</p>}
          </div>
          <Button type="submit" disabled={creating}>
            {creating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ImagePlus className="mr-2 h-4 w-4" />}
            Add project
          </Button>
        </form>
      )}

      <div className="mt-8 space-y-6">
        {loadingProjects ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : projectList.length === 0 ? (
          <p className="text-sm text-muted-foreground">No projects yet.</p>
        ) : (
          projectList.map((project) => (
            <div key={project.id} className="border border-border bg-card p-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="font-medium">{project.title}</p>
                  {project.description && <p className="mt-1 text-sm text-foreground/80">{project.description}</p>}
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  className="shrink-0 text-destructive hover:text-destructive"
                  onClick={() => handleDeleteProject(project.id)}
                  disabled={deletingProjectId === project.id}
                >
                  {deletingProjectId === project.id ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Trash2 className="mr-1 h-3 w-3" />}
                  Delete project
                </Button>
              </div>
              <div className="mt-3 flex flex-wrap gap-3">
                {project.photos.map((photo) => (
                  <div key={photo.id} className="relative h-24 w-24 shrink-0">
                    <img src={photo.photo_url} alt={project.title} className="h-full w-full object-cover" />
                    <button
                      type="button"
                      onClick={() => handleDeletePhoto(photo.id)}
                      disabled={deletingPhotoId === photo.id}
                      className="absolute right-1 top-1 bg-background/90 p-1 text-destructive hover:bg-background"
                      aria-label="Remove photo"
                    >
                      {deletingPhotoId === photo.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Typecheck**

Run: `bunx tsc --noEmit`

Expected: no new errors beyond any pre-existing ones already on `master` (compare with `git stash` if unsure).

- [ ] **Step 3: Real-browser verification**

Delegate to a `canary:session-agent` subagent (implementers have no direct browser access). Using one fresh test contractor with a company profile already created:

1. Visit `/dashboard/portfolio` — shows "No projects yet" and the "Add a project" form.
2. Submit with no title — inline error "Title is required" (or toast), no project created.
3. Submit with a title but no photos selected — toast "Add at least one photo", no project created.
4. Add a project with 1 photo and a description — toast success, appears in the list below with title, description, and the photo thumbnail.
5. Add a second project with 5 photos — succeeds, all 5 thumbnails visible.
6. Attempt to select 6 files in the file picker — toast "Choose at most 5 photos", selection cleared.
7. Delete a single photo from the 5-photo project — toast success, that thumbnail disappears, the other 4 remain, project itself remains.
8. Delete a whole project — disappears from the list entirely.
9. Repeat adding projects until 10 exist — the "Add a project" form is replaced by the "You've reached the maximum" message; delete one and confirm the form reappears.

Report back pass/fail for each of the 9 checks with specifics on any failure.

- [ ] **Step 4: Commit**

```bash
git add src/routes/_authenticated/dashboard/portfolio.tsx
git commit -m "Add /dashboard/portfolio management page"
```

---

## Task 7: Real "Projects" section on `contractor.$slug.tsx`

**Files:**
- Create: `src/components/contractor-projects-section.tsx`
- Modify: `src/routes/contractor.$slug.tsx`

**Interfaces:**
- Consumes: `get_projects_for_contractor` (Task 4), `useIsAdmin()` (existing, `src/hooks/use-is-admin.ts`), `delete_project` (Task 5), the existing `contractorQuery` in `src/routes/contractor.$slug.tsx`.
- Produces: `ContractorProjectsSection` component (exported from `src/components/contractor-projects-section.tsx`, along with the `ProjectWithPhotos` type). This is the final task in the plan — nothing downstream consumes its exports.

- [ ] **Step 1: Write the projects section component**

Create `src/components/contractor-projects-section.tsx`:

```tsx
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useIsAdmin } from "@/hooks/use-is-admin";

export interface ProjectWithPhotos {
  id: string;
  title: string;
  description: string | null;
  created_at: string;
  photos: { id: string; photo_url: string; created_at: string }[];
}

export function ContractorProjectsSection({
  slug,
  projects,
}: {
  slug: string;
  projects: ProjectWithPhotos[];
}) {
  const qc = useQueryClient();
  const { isAdmin } = useIsAdmin();
  const [deletingProjectId, setDeletingProjectId] = useState<string | null>(null);

  // Admin moderation path -- delete_project's own internal check already
  // permits an admin to delete ANY project, but that's only reachable if
  // the UI offers a way to trigger it here (same pattern as
  // ContractorReviewsSection's handleAdminDelete). Scope decision 4 covers
  // project-level admin delete as the required minimum; photo-level admin
  // delete on this public page is explicitly optional per the spec and
  // skipped here -- the owner's own /dashboard/portfolio page already
  // covers per-photo removal for their own content.
  async function handleAdminDelete(projectId: string) {
    setDeletingProjectId(projectId);
    try {
      const { error } = await (supabase as any).rpc("delete_project", { p_project_id: projectId });
      if (error) throw error;
      toast.success("Project removed");
      await qc.invalidateQueries({ queryKey: ["contractor", slug] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to remove project");
    } finally {
      setDeletingProjectId(null);
    }
  }

  return (
    <div>
      <h2 className="font-display text-xl font-bold uppercase">Projects</h2>
      {projects.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">No projects yet.</p>
      ) : (
        <div className="mt-4 space-y-6">
          {projects.map((project) => (
            <div key={project.id} className="border border-border bg-card p-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="font-medium">{project.title}</p>
                  {project.description && <p className="mt-1 text-sm text-foreground/80">{project.description}</p>}
                </div>
                {isAdmin && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-auto shrink-0 p-0 text-xs text-destructive hover:text-destructive"
                    onClick={() => handleAdminDelete(project.id)}
                    disabled={deletingProjectId === project.id}
                  >
                    {deletingProjectId === project.id && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
                    <Trash2 className="mr-1 h-3 w-3" /> Remove (admin)
                  </Button>
                )}
              </div>
              <div className="mt-3 flex flex-wrap gap-3">
                {project.photos.map((photo) => (
                  <a key={photo.id} href={photo.photo_url} target="_blank" rel="noreferrer">
                    <img src={photo.photo_url} alt={project.title} className="h-24 w-24 object-cover" />
                  </a>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Fold projects into the existing profile-page query**

In `src/routes/contractor.$slug.tsx`, modify `contractorQuery`'s `queryFn` (the block that already fetches `tradeRows` and `reviewRows`) to also fetch projects, so the section never flashes an empty state on load:

```ts
const contractorQuery = (slug: string) =>
  queryOptions({
    queryKey: ["contractor", slug],
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("get_public_contractor_by_slug", {
        target_slug: slug,
      });
      if (error) throw error;
      if (!data?.id) throw notFound();
      const { data: tradeRows, error: tradesError } = await supabase
        .from("contractor_trades")
        .select("trades(id, name, slug)")
        .eq("contractor_id", (data as any).id);
      if (tradesError) throw tradesError;
      const { data: reviewRows, error: reviewsError } = await (supabase as any).rpc("get_reviews_for_contractor", {
        p_target_user_id: (data as any).user_id,
      });
      if (reviewsError) throw reviewsError;
      const { data: projectRows, error: projectsError } = await (supabase as any).rpc("get_projects_for_contractor", {
        p_contractor_id: (data as any).id,
      });
      if (projectsError) throw projectsError;
      return { ...(data as any), contractor_trades: tradeRows, reviews: reviewRows ?? [], projects: projectRows ?? [] };
    },
  });
```

- [ ] **Step 3: Replace the placeholder with the real section**

In `src/routes/contractor.$slug.tsx`:

1. Add to the imports:

```ts
import { ContractorProjectsSection, type ProjectWithPhotos } from "@/components/contractor-projects-section";
```

2. In `ContractorPage`, after the existing `const reviews = ...`/`const reviewCount = ...`/`const averageRating = ...` lines, add:

```ts
  const projects = (c.projects ?? []) as ProjectWithPhotos[];
```

3. Replace the placeholder block:

```tsx
<div>
  <h2 className="font-display text-xl font-bold uppercase">Projects</h2>
  <p className="mt-3 text-sm text-muted-foreground">Project showcase launches in the next phase.</p>
</div>
```

with:

```tsx
<ContractorProjectsSection slug={slug} projects={projects} />
```

- [ ] **Step 4: Typecheck**

Run: `bunx tsc --noEmit`

Expected: no new errors beyond any pre-existing ones already on `master`.

- [ ] **Step 5: Real-browser verification**

Delegate to a `canary:session-agent` subagent (implementers have no direct browser access). Using the two projects created in Task 6's browser verification (or fresh ones if that state no longer exists), plus one existing admin test account:

1. Visit the contractor's public profile as signed-out — the Projects section shows both real projects with titles, descriptions, and photo thumbnails (not the old placeholder text), newest project first.
2. Click a photo thumbnail — opens the full-size image in a new tab.
3. Sign in as a non-admin visitor — no "Remove (admin)" action visible anywhere in the Projects section.
4. Sign in as the existing admin test account and visit the same profile — a "Remove (admin)" action is visible on each project even though the admin owns neither. Click it on one project — confirm it disappears from the section and the count of remaining projects is correct.
5. Visit a contractor with zero projects — section shows "No projects yet", not a blank space or an error.

Report back pass/fail for each of the 5 checks with specifics on any failure.

- [ ] **Step 6: Commit**

```bash
git add src/components/contractor-projects-section.tsx src/routes/contractor.\$slug.tsx
git commit -m "Add real Projects section to contractor profile page, replacing the placeholder"
```

---

## After all 7 tasks: final review

Per `superpowers:subagent-driven-development`, dispatch a whole-branch review (most capable available model) over the full diff from `master` to the tip of `feature/portfolio`, specifically checking:
- No task's migration accidentally left a direct grant on `public.projects`/`public.project_photos` beyond what Task 1 established (none).
- `create_project`'s `storage.objects` ownership check genuinely can't be bypassed by a crafted URL string (e.g. path traversal via `..`, a URL with `/project-photos/` appearing twice, or a URL-encoded variant of the delimiter).
- `delete_project` and `delete_project_photo` resolve ownership identically (both via `contractor_profiles.user_id`) — not just superficially similar.
- The frontend never treats `get_own_contractor_profile()`'s return as a plain truthy/falsy check anywhere — only `profile?.id` (same composite-null footgun as `get_public_contractor_by_slug`/`get_my_review_status`).
- Every new conditional on `contractor.$slug.tsx` that depends on `user`/`isAdmin` also accounts for the existing `authLoading` race, consistent with the page's established pattern.

Once the reviewer confirms READY TO MERGE, stop — merging to `master` is human-directed per `CLAUDE.md`, and pushing `feature/portfolio` to origin or merging it is not something to do without being explicitly asked.
