# Company Profile Polish — Design Spec

**Date:** 2026-07-15
**Status:** Approved by Rahul after a live design discussion (including a visual-companion mockup for the cover-photo layout) — see conversation history for full reasoning.

## What this is

The last open item from Week 1 of `V1-DECISIONS-AND-SCOPE.md`'s committed scope: "Company profile polish (cover photo, cleanup)." Two independent pieces bundled under one spec since both are small:

1. **Cover photo** — `contractor_profiles.cover_url` already exists as a real column (from the original Lovable-built table), already flows through every read path (`contractor_profiles_public` view, `search_contractors`, `get_public_contractor_by_slug`, `get_own_contractor_profile`), and is already writable by the owner via the existing plain `UPDATE` grant on `contractor_profiles` — but has **zero frontend usage anywhere**. No upload control in the dashboard edit form, no display anywhere on the public profile.
2. **Cleanup** — closes an already-logged `TODO.md` item in full: accessibility gaps where form `<label>`s aren't properly associated with their inputs via `htmlFor`/`id`, across `/dashboard`, `/dashboard/verification`, and `/admin/verification/$contractorId`'s "Reason for rejection" textarea + confirm button.

## Scope decisions (locked in during design discussion)

1. **No new database column or grant migration for `cover_url` itself.** Confirmed by reading the actual grant history: the PII security fix (`20260706120100_security_fixes.sql`) only revoked `SELECT` on `phone`/`email`/`license_number`/`license_state` — never `UPDATE`, and never touched `cover_url` at all. The later base-table lockdown (`20260710100150_contractor_profiles_base_table_lockdown.sql`) revoked bare `SELECT` on the whole table and re-granted a narrow direct-SELECT column list `(id, user_id, company_name, slug, logo_url)` for a specific purpose (messaging inbox display) — `cover_url` isn't in that list, but that's irrelevant here: both the dashboard's own-profile read (`get_own_contractor_profile()`, `SECURITY DEFINER`, bypasses RLS/grants) and the public profile's read (`get_public_contractor_by_slug()` → `contractor_profiles_public`, confirmed to already include `cover_url` the same way it includes `logo_url`) go through RPCs, not the narrow direct-grant list. Writing it works today too — the dashboard's `handleSave()` uses a plain `.update(payload)` against the base table, and `UPDATE` was never column-restricted, only `SELECT` was (for the 4 PII fields). This is purely a missing-frontend gap, not a security/grants gap.
2. **New dedicated `covers` Storage bucket**, not reusing `logos`. Matches this codebase's own established precedent of a bucket per distinct content type with its own appropriate size limit (`logos` 2MB, `verification-docs` 10MB, `project-photos` 5MB) rather than loosening an existing bucket's limit for a differently-shaped asset. Cover banners are wide images that benefit from more headroom than a small square logo needs.
3. **Cover photo display: banner on top, existing dark header sits directly below it, logo overlaps the seam** (chosen via the visual-companion mockup, option A of 3). This is the only layout change to the public profile — everything below the header is untouched.
4. **No removal/clear action for an uploaded cover photo**, matching the existing logo upload's own behavior (also has no "remove" option today) — consistency over completeness for this "basic" pass.
5. **Cleanup scope is the entire already-logged accessibility item**, not just this feature's own page — `/dashboard`, `/dashboard/verification`, and `/admin/verification/$contractorId` all get the same `htmlFor`/`id` fix in one pass, since they're the same root cause.

## Cover photo — Storage

New bucket `covers`, public, owner-folder-scoped exactly like `logos`/`project-photos`:

```sql
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('covers', 'covers', true, 5242880, array['image/png','image/jpeg','image/webp','image/svg+xml'])
on conflict (id) do nothing;

create policy "covers owner insert"
on storage.objects for insert to authenticated
with check (bucket_id = 'covers' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "covers owner update"
on storage.objects for update to authenticated
using (bucket_id = 'covers' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'covers' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "covers owner delete"
on storage.objects for delete to authenticated
using (bucket_id = 'covers' and (storage.foldername(name))[1] = auth.uid()::text);
```

5MB limit (vs. logos' 2MB), same allowed MIME types as logos (png/jpeg/webp/svg). No `SELECT` policy needed — same reasoning as every other public bucket in this app: `public = true` serves objects via the public URL endpoint independent of `storage.objects` RLS.

## Cover photo — Dashboard upload (`/dashboard`)

- New `cover_url` field added to the existing `form` state (alongside `logo_url`), populated from `profile.cover_url` the same way every other field is, included in `handleSave`'s `payload`.
- New `handleCoverUpload` handler — identical shape to the existing `handleLogoUpload` (upload to `covers/${user.id}/cover-${Date.now()}.${ext}`, then `getPublicUrl`, then set `form.cover_url`), differing only in bucket name and target field.
- New "Cover photo" card in the dashboard sidebar, positioned next to the existing "Logo" card, same upload-button pattern. Preview shown as a wide rectangle (hinting at the real aspect ratio) rather than the logo's square preview — no dimension enforcement or cropping tool, just a wide `object-cover` preview box matching whatever the public display uses.

## Cover photo — Public display (`/contractor/$slug`)

- When `c.cover_url` is set: a full-width banner image renders above the existing dark `bg-ink` header bar, and the header's logo gets a negative top margin so it visually overlaps the seam between the banner and the header (matches the approved mockup).
- When `c.cover_url` is **not** set: no banner renders at all, and the header (including the logo's position) stays exactly as it looks today — the overlap treatment is conditional on a cover photo actually existing, not a permanent layout change.
- Mobile behavior is not fully pinned down here — real-browser testing during implementation will confirm whether the overlap still reads cleanly on narrow screens; if it looks cramped, the accepted fallback is to drop the overlap on small screens only (logo sits normally below the banner instead), without needing to revisit this spec.

## Cleanup — accessibility (`htmlFor`/`id` associations)

Every `<Label>` in the affected forms gets an explicit `htmlFor` pointing at a matching `id` on its paired `<Input>`/`<Textarea>`/`<Checkbox>`, across:
- `src/routes/_authenticated/dashboard/index.tsx` (all fields in the Company/License & Insurance/Social sections, plus the new Cover photo card added by this spec)
- `src/routes/_authenticated/dashboard/verification.tsx`
- `src/routes/admin/verification/$contractorId.tsx`'s inline "Reason for rejection" textarea + its confirm button

No behavior change — purely adding the missing `htmlFor`/`id` pairs and any missing `aria-label` where a control has no visible adjacent text (e.g., icon-only buttons, if any exist in these files — to be confirmed during implementation).

## Testing plan

Hostile-client checks:
- Direct `INSERT`/`UPDATE`/`DELETE` on `storage.objects` for the `covers` bucket outside the caller's own folder rejected (same shape as the existing `logos`/`project-photos` bucket tests).
- Oversized (>5MB) or disallowed-MIME upload to `covers` rejected by the bucket's own constraint.
- Confirm `cover_url` round-trips correctly through `get_own_contractor_profile()` and `get_public_contractor_by_slug()` without any new grant changes (expected to already work — this test is to catch a regression, not because a gap is expected).

Real-browser checks:
- Upload a cover photo on `/dashboard`, confirm it saves and persists after reload.
- Visit the public profile (signed out), confirm the banner renders above the header with the logo overlapping the seam.
- Visit a contractor with no cover photo set, confirm the header renders exactly as it does today (no banner, no overlap, no regression).
- Check the banner/logo overlap on a narrow (mobile-width) viewport specifically — this is the one visual detail not fully decided in this spec (see "Public display" above).
- Tab through `/dashboard`, `/dashboard/verification`, and `/admin/verification/$contractorId`'s reject form using only the keyboard, confirming every label correctly associates with (and can be reached via) its input.

## Not in scope (V1)

- Any cropping/resizing tool for the cover photo — upload as-is, `object-cover` handles the display crop.
- A way to remove/clear an uploaded cover photo (matches logo's existing behavior).
- Any other accessibility gaps beyond the specific `htmlFor`/`id` association issue already logged in `TODO.md` (e.g., color contrast, screen-reader-specific ARIA roles) — out of scope unless a new item is logged separately.
