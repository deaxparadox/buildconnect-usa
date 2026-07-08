-- Sub-project 2 of verification (upload -> AI check -> admin panel).
-- See docs/specs/2026-07-08-verification-ai-check.md.

create table public.verification_document_ai_results (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.verification_documents(id) on delete cascade,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  extracted jsonb,
  flags text[] not null default array[]::text[],
  model text,
  error_message text,
  checked_at timestamptz,
  created_at timestamptz not null default now()
);
create index idx_ai_results_document on public.verification_document_ai_results(document_id);

-- Deliberately NO grant to anon/authenticated at all -- verification_documents
-- has a table-level grant to authenticated (unlike contractor_profiles, which
-- was narrowed to a column allowlist for the PII fix), so AI-result columns
-- living there would be owner-readable (leaking flags to the person being
-- screened) and owner-forgeable (a contractor can insert/update their own
-- verification_documents rows while not pending). A separate table with zero
-- grant to non-service roles closes this at the root: service_role writes
-- (the Edge Function), admin reads only via admin_get_verification_detail().
grant all on public.verification_document_ai_results to service_role;
alter table public.verification_document_ai_results enable row level security;
-- No policies needed: no non-service role has any grant to evaluate policies against.
