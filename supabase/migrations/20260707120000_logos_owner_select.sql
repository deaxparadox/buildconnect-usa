-- Logo upload was broken for every user: dashboard.tsx uploads with
-- `{ upsert: true }`, and Postgres's upsert path (INSERT ... ON CONFLICT DO
-- UPDATE) needs SELECT privilege on storage.objects to detect whether the
-- object already exists — even for a fresh upload where it doesn't yet.
-- Confirmed by direct reproduction: an identical upload succeeds with
-- upsert:false and fails only with upsert:true.
--
-- The original migration (20260706120000_storage_buckets.sql) reasoned "no
-- SELECT policy needed — public reads go through the public URL/CDN,
-- independent of storage.objects RLS" — true for reading file *content*,
-- but wrong for the upsert's internal existence-check, which does go
-- through storage.objects RLS. This policy only lets an owner see their own
-- folder's row in storage.objects; it doesn't change how public file reads
-- work, and doesn't expose anything about other users' objects.

create policy "logos owner select"
on storage.objects for select to authenticated
using (bucket_id = 'logos' and (storage.foldername(name))[1] = auth.uid()::text);
