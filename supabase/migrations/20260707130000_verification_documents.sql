-- Sub-project 1 of verification (upload → AI check → admin panel).
-- See docs/specs/2026-07-07-verification-documents.md.

-- The workers'-comp exemption declaration (Task 5) is a generated .txt file
-- uploaded through this same bucket/path — widen MIME types to allow it.
update storage.buckets
set allowed_mime_types = array['application/pdf','image/png','image/jpeg','text/plain']
where id = 'verification-docs';

create table public.verification_documents (
  id uuid primary key default gen_random_uuid(),
  contractor_id uuid not null references public.contractor_profiles(id) on delete cascade,
  doc_type text not null,
  file_path text not null,
  uploaded_at timestamptz not null default now(),
  superseded_at timestamptz
);
create index idx_verification_documents_contractor on public.verification_documents(contractor_id);

grant select, insert, update, delete on public.verification_documents to authenticated;
grant all on public.verification_documents to service_role;
alter table public.verification_documents enable row level security;

create policy "Owner manages own verification documents"
on public.verification_documents for all
using (exists (select 1 from public.contractor_profiles cp where cp.id = contractor_id and cp.user_id = auth.uid()))
with check (exists (select 1 from public.contractor_profiles cp where cp.id = contractor_id and cp.user_id = auth.uid()));

create policy "Admin reads all verification documents"
on public.verification_documents for select
using (public.has_role(auth.uid(), 'admin'));
