-- Recreate storage buckets on the new project, with server-side enforcement
-- (previously created out-of-band via dashboard, with no size/MIME limits and
-- no RLS on `logos` at all).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('logos', 'logos', true, 2097152, array['image/png','image/jpeg','image/webp','image/svg+xml'])
on conflict (id) do nothing;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('verification-docs', 'verification-docs', false, 10485760, array['application/pdf','image/png','image/jpeg'])
on conflict (id) do nothing;

-- logos: owner-folder-scoped writes (dashboard.tsx uploads to `${user.id}/logo-*`).
-- No SELECT policy needed — public = true serves objects via the public URL
-- endpoint independent of storage.objects RLS.
create policy "logos owner insert"
on storage.objects for insert to authenticated
with check (bucket_id = 'logos' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "logos owner update"
on storage.objects for update to authenticated
using (bucket_id = 'logos' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'logos' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "logos owner delete"
on storage.objects for delete to authenticated
using (bucket_id = 'logos' and (storage.foldername(name))[1] = auth.uid()::text);

-- verification-docs RLS (owner-folder-scoped + admin) already exists from
-- migration 20260629032221_d8099e93-05af-4263-8d99-45f081e349ca.sql.
