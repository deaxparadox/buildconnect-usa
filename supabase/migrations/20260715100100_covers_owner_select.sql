-- Cover photo upload was broken for every user: dashboard.tsx uploads to the
-- `covers` bucket with `{ upsert: true }` (see `handleCoverUpload`), and
-- Postgres's upsert path (INSERT ... ON CONFLICT DO UPDATE) needs SELECT
-- privilege on storage.objects to detect whether the object already exists
-- -- even for a fresh upload where it doesn't yet. Confirmed by real-browser
-- QA (canary session, Task 2 Step 7): every cover upload failed with "new
-- row violates row-level security policy" / a 400 on
-- POST .../storage/v1/object/covers/<uid>/cover-*.png.
--
-- This is the exact same bug the `logos` bucket had, already fixed once in
-- 20260707120000_logos_owner_select.sql ("no SELECT policy needed -- public
-- reads go through the public URL/CDN, independent of storage.objects RLS"
-- is true for reading file *content*, but wrong for the upsert's internal
-- existence-check, which does go through storage.objects RLS). The `covers`
-- bucket migration (20260715100000_covers_storage_bucket.sql) repeated the
-- same now-known-wrong reasoning instead of mirroring the fix. Adding the
-- matching owner-scoped SELECT policy here, same shape as `logos owner
-- select`.

create policy "covers owner select"
on storage.objects for select to authenticated
using (bucket_id = 'covers' and (storage.foldername(name))[1] = auth.uid()::text);
