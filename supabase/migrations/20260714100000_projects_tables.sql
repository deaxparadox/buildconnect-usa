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
