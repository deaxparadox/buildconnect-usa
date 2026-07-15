-- Company Profile Polish: covers Storage bucket. See
-- docs/specs/2026-07-15-company-profile-polish.md, "Cover photo — Storage"
-- section. Matches the existing logos bucket pattern
-- (supabase/migrations/20260706120000_storage_buckets.sql) -- public,
-- owner-folder-scoped writes, no SELECT policy needed since public=true
-- serves objects via the public URL endpoint independent of storage.objects
-- RLS. 5MB limit (vs. logos' 2MB) -- cover banners are wide images that
-- benefit from more headroom than a small square logo.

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
