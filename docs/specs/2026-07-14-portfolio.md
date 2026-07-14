# Portfolio — Design Spec

**Date:** 2026-07-14
**Status:** Approved by Rahul after live design discussion — see conversation history for full reasoning behind each decision below.

## What this is

The last actual feature gap in the core product (Week 2, "Basic portfolio (project photos) if time allows" per `V1-DECISIONS-AND-SCOPE.md` and `TODO.md`), now that the core loop (find → message → connect → review) is fully shipped. Lets a contractor showcase real project photos on their public profile — `contractor.$slug.tsx`'s "Projects" section is currently a pure placeholder ("Project showcase launches in the next phase").

**Explicitly not the same thing as `/feed`.** `V1-DECISIONS-AND-SCOPE.md`'s "Moves to iteration" list separately defers a full social project feed (likes/comments/saves) to V1.1+; `src/routes/feed.tsx` is a ~19-line stub for that bigger, later feature and is not touched by this spec. This sub-project is deliberately the smaller "photos on your own profile" version only.

## Scope decisions (locked in during design discussion)

1. **A project = title (required) + description (optional) + 1-5 photos.** Bare unlabeled photo albums give a visitor far less context than a titled project with a short description — matches how contractors actually showcase work elsewhere (Houzz/Instagram-style).
2. **Caps: up to 10 projects per contractor, up to 5 photos per project.** Generous enough for real before/after shots and multiple angles, without inviting an unbounded upload dump — matches the "basic" V1 framing. Enforced in the write RPC (Postgres can't express a row-count limit as a table `CHECK` constraint).
3. **Managed on a new dedicated page, `/dashboard/portfolio`.** Mirrors the existing pattern — verification already has its own `/dashboard/verification` page, separate from the main profile form, specifically so a multi-item manager doesn't bloat `dashboard/index.tsx` further.
4. **Admin can delete any project (or any single photo), reusing the exact `has_role(admin)` pattern already built for Reviews' `delete_review`.** No approval queue, no admin edit — delete-only, same reasoning as Reviews: public-facing content needs *some* removal path once it's live, and the pattern already exists.
5. **Display order: newest project first, upload order within a project.** No manual drag-and-drop reordering — real added UI complexity for a "basic, if time allows" feature. Matches Reviews' own newest-first, no-reorder convention.
6. **Not gated by membership tier.** A contractor managing their own showcase is the same category as editing their profile (`dashboard/index.tsx`) or writing/receiving reviews — neither of those is tier-gated. Only directory browsing/search and new-conversation initiation are gated, per the Stripe memberships spec. Gating a contractor's ability to show their own work would work against the product's own incentive to look good in the directory.

## Data model

### `projects`

```sql
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  contractor_id uuid not null references public.contractor_profiles(id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  description text,
  created_at timestamptz not null default now()
);
```

- `contractor_id` references `contractor_profiles(id)` (not `profiles(id)`) — matches `contractor_trades`' existing FK pattern, since a project belongs to the business profile, same conceptual level as trades, not the bare person-to-person level `conversations`/`reviews` operate at.
- No `updated_at`/edit path in V1 — a project is created whole (title + description + photos together) and can only be deleted, not edited after the fact. Matches "basic" scope; if contractors want to fix a typo, delete and recreate is an acceptable V1 workaround given no data-loss risk (photos would need re-uploading, a real but accepted friction point for V1).

### `project_photos`

```sql
create table public.project_photos (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  photo_url text not null,
  created_at timestamptz not null default now()
);
```

- `on delete cascade` from `projects` — deleting a project's row removes its photo rows too (see "Known limitation" below for what this does *not* clean up).
- `created_at` alone is sufficient for "upload order" display (Scope decision 5) — no separate `sort_order` column needed, since photos within one `create_project` call are inserted in array order and don't need independent reordering afterward.

## Storage

New bucket `project-photos`, public, owner-folder-scoped exactly like the existing `logos` bucket:

```sql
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

5MB file size limit (vs. logos' 2MB) — these are showcase photos where a bit more resolution genuinely matters, not a profile thumbnail. No `SELECT` policy needed, same reasoning as `logos`: `public = true` serves objects via the public URL endpoint independent of `storage.objects` RLS.

## Security model (RPCs)

Following the pattern this project settled on for Reviews — and the lesson learned there the hard way (a plain RLS `DELETE` policy silently affects zero rows without a matching `SELECT`/`ALL` policy, confirmed against the official Postgres docs; adding one would mean giving up the anti-bulk-scraping posture already established for `contractor_profiles_public`) — **zero direct grants of any kind on `projects`/`project_photos`**. Every legitimate read or write goes through an RPC.

### `create_project(p_title text, p_description text, p_photo_urls text[]) returns uuid`

`SECURITY DEFINER`, granted to `authenticated` only. Logic:
1. Resolve the caller's `contractor_profiles.id` from `auth.uid()`. Reject if no `contractor_profiles` row exists (a contractor must have a profile before adding a portfolio project — same precondition Stripe checkout already has).
2. Reject if `p_title` is empty/whitespace-only, or `p_photo_urls` has zero or more than 5 elements.
3. Reject if the caller already has 10 projects.
4. **Verify each URL in `p_photo_urls` is a real object the caller owns in the `project-photos` bucket — never trust a free-text URL string as-is.** This project already established the rule (verification's `admin_approve_verification` cross-checks every `file_path` against real `storage.objects` rows before trusting it) specifically because accepting an unverified path/URL lets a hostile client bypass the bucket's own MIME/size limits entirely (those constraints only apply to objects that actually went through a real upload) and inject arbitrary content — external URLs, wrong types, oversized images, hotlinked content — into what renders as `<img src>` on their public profile. For each URL, extract the bucket-relative path (everything after the **first** occurrence of `/project-photos/`, via `position()`/`substring()` — **not** `split_part`, whose fixed-field indexing silently truncates at a *second* occurrence of the delimiter and was caught as an implementation bug during Task 3's review; see the Portfolio implementation plan's "Post-implementation note") and reject unless `exists (select 1 from storage.objects where bucket_id = 'project-photos' and name = <extracted path> and (storage.foldername(name))[1] = auth.uid()::text)` — same join shape as the verification precedent. Blast radius of skipping this would have been confined to the caller's own profile (no cross-user compromise), but the fix is cheap and keeps the codebase's storage-ownership rule consistent everywhere it applies. **Accepted residual limitation** (self-only, explicitly signed off on by the human after the Task 3 fix): since the check only validates a *suffix* of the URL, nothing constrains what precedes the delimiter — a URL like `https://evil.example.com/project-photos/<caller's-own-real-path>` still passes. Closing this fully would require either validating the URL's prefix against this project's actual Supabase Storage base URL, or switching to accepting bucket-relative paths instead of full URLs (a bigger change, not done here).
5. Insert the `projects` row, then insert one `project_photos` row per URL in `p_photo_urls`, preserving array order (so `created_at` values are monotonic and reflect true upload order).
6. Return the new project's `id`.

### `delete_project(p_project_id uuid) returns void`

`SECURITY DEFINER`, granted to `authenticated` only. Same shape as `delete_review`: look up the project, reject "project not found" if it doesn't exist, reject "not authorized" unless the caller owns the underlying `contractor_profiles` row or `has_role(auth.uid(), 'admin')`, then delete (cascades to `project_photos`).

### `delete_project_photo(p_photo_id uuid) returns void`

`SECURITY DEFINER`, granted to `authenticated` only. Same authorization shape as `delete_project`, but resolves ownership through the photo's parent project. Lets a contractor remove one bad photo without losing the whole project.

### `get_projects_for_contractor(p_contractor_id uuid) returns setof project_with_photos`

```sql
create type public.project_with_photos as (
  id uuid,
  title text,
  description text,
  created_at timestamptz,
  photos jsonb
);
```

`SECURITY DEFINER`, ungated — callable by anyone including signed-out visitors, same trust level as `get_reviews_for_contractor`. `photos` is a `json_agg` of each project's photo rows (`id`, `photo_url`, `created_at`), ordered by `created_at` within the aggregate. Deliberately takes one `contractor_id` at a time — never a "give me every project on the platform" call, consistent with this app's anti-bulk-scraping posture. Ordered `created_at desc` (newest project first, per Scope decision 5).

This is a genuine `SETOF` function — no composite-null footgun here (a zero-project contractor correctly gets back an empty array, not a truthy all-null row, since `SETOF` of zero rows behaves normally at the client boundary; the footgun specific to this project is about *non*-`SETOF RETURNS <type>` functions, which this isn't).

## Frontend

### `/dashboard/portfolio` (new route)

- Lists existing projects (title, description, thumbnail row of photos), each with a "Delete project" action and a per-photo "Remove" action.
- "Add project" form: title (required), description (optional), up to 5 photo pickers (reusing the same `supabase.storage.from(...).upload()` + `getPublicUrl()` pattern as `dashboard/index.tsx`'s logo upload). On submit: upload all selected photos to the `project-photos` bucket under `${user.id}/${crypto.randomUUID()}/photo-N` paths, then call `create_project` with the resulting public URLs.
- Disabled/hidden "Add project" state once the caller already has 10 projects (checked from the already-fetched list, not a second round-trip).

### `contractor.$slug.tsx` — real "Projects" section

Replaces the placeholder text with a real grid: each project shows its title, description, and photo thumbnails (click to view larger — a simple lightbox or just opening the full-size URL in a new tab, no need for a custom gallery component). Folded into the page's existing suspense query (`contractorQuery`), same as Reviews, so it never flashes an empty state on load. Admin sees the same inline "Remove (admin)" action already built for Reviews' review list, on both the project level and (optionally) the individual-photo level — reusing the existing `useIsAdmin` hook.

## Known limitation (not solved here)

Deleting a project (or a single photo) removes the DB row(s) but not the underlying Storage object(s) — an orphaned file remains in the `project-photos` bucket with no corresponding row. Same class of gap already tracked in `TODO.md` for `verification-docs` (an orphaned-storage-object item from the verification sub-project). This grows a second way too: photos upload to Storage *before* `create_project` is called, so a rejected create (cap hit, validation failure, a hostile direct call) also orphans the just-uploaded objects, not only deletes. Not solved fresh here either way — a periodic storage reaper or an RPC-triggered Storage API call would be the real fix, out of scope for this "basic" pass.

Separately: `delete_project_photo` has no floor — nothing stops deleting a project down to 0 photos, leaving a title-only "showcase project" (`create_project` requires 1-5 photos, but that check only runs at creation time). Not broken, just an odd display state; accepted rather than adding a "can't delete your last photo, delete the whole project instead" rule for V1.

Also worth flagging, not this spec's call to resolve: `get_projects_for_contractor` being ungated assumes individual public profiles (`contractor.$slug.tsx`) stay reachable by anyone, same assumption `get_public_contractor_by_slug`/`get_reviews_for_contractor` already make. That assumption traces back to an amendment in `V1-DECISIONS-AND-SCOPE.md` ("directory = members-only... pending a one-line confirm") that's never been explicitly confirmed as covering individual profile pages too, vs. only the directory browse/search surface. If that confirm ever tightens to include profile pages, this RPC's gating would need to move in lockstep with the others — not a reason to block this spec, just a coupling to remember.

## Testing plan

Hostile-client checks:
- `create_project` rejected for a caller with no `contractor_profiles` row, empty title, zero photos, 6+ photos, and an 11th project attempt.
- `create_project` rejected when `p_photo_urls` contains a URL that isn't a real, owned object in `project-photos` — an arbitrary external URL, and another user's real uploaded photo URL (proving the ownership check, not just an existence check).
- `delete_project`/`delete_project_photo` rejected for a non-owner non-admin; accepted for the owner and for admin.
- Direct `SELECT`/`INSERT`/`UPDATE`/`DELETE` on `projects`/`project_photos` all rejected (no grant exists).
- `get_projects_for_contractor` callable while fully signed out.
- Storage: uploading to another user's folder path in `project-photos` rejected.

Real-browser checks (real accounts, following this project's established convention):
- Create a project with 1 photo, then a second with 5 photos — both display correctly on the public profile, newest first.
- Delete a single photo from a multi-photo project — project remains, photo count drops, remaining photos unaffected.
- Delete a whole project — disappears from both `/dashboard/portfolio` and the public profile.
- Hit the 10-project cap — "Add project" correctly disabled/blocked.
- Signed-out visitor sees the real portfolio grid with zero management controls.
- Admin sees and can use "Remove (admin)" on another contractor's project; non-admin never sees it.

## Not in scope (V1)

- The full social project feed (`/feed`, likes/comments/saves) — deferred to V1.1+ per `V1-DECISIONS-AND-SCOPE.md`.
- Editing a project's title/description after creation (delete + recreate is the V1 workaround).
- Manual reordering of projects or photos (drag-and-drop).
- Project categories/tags.
- Storage-object cleanup on delete (known limitation, above).
