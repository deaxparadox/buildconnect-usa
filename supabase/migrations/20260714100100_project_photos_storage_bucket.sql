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
