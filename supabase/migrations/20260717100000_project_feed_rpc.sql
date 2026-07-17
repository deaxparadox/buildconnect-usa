-- Project Feed, sub-project 1 of 4 (core browsing). See
-- docs/specs/2026-07-17-project-feed-core.md.
--
-- Aggregates ALL contractors' projects into one paginated, ungated feed --
-- same trust level as get_projects_for_contractor/get_reviews_for_contractor
-- (public-facing content on already-public profiles, open to signed-out
-- visitors too). Keyset (cursor-based) pagination, not OFFSET: a genuinely
-- public, growing feed can have new projects inserted between page loads,
-- and OFFSET pagination would skip or duplicate rows in that case --
-- keyset on (created_at, id) is stable regardless of concurrent inserts.

create type public.project_feed_item as (
  id uuid,
  title text,
  description text,
  created_at timestamptz,
  photos jsonb,
  contractor_id uuid,
  company_name text,
  logo_url text,
  slug text
);

-- get_project_feed sorts/keyset-paginates across ALL contractors, not one --
-- the existing projects_contractor_created_at_idx (contractor_id, created_at
-- desc) is built for the per-contractor lookup and can't support this global
-- sort. Without this, every feed page load is a full-table scan + sort of
-- projects, worse as it grows.
create index projects_created_at_id_idx on public.projects (created_at desc, id desc);

create or replace function public.get_project_feed(
  cursor_created_at timestamptz default null,
  cursor_id uuid default null,
  page_size int default 20
)
returns setof public.project_feed_item
language sql security definer set search_path=public stable as $$
  select
    p.id, p.title, p.description, p.created_at,
    coalesce(
      (select jsonb_agg(jsonb_build_object('id', ph.id, 'photo_url', ph.photo_url, 'created_at', ph.created_at) order by ph.created_at)
       from public.project_photos ph where ph.project_id = p.id),
      '[]'::jsonb
    ) as photos,
    cp.id as contractor_id, cp.company_name, cp.logo_url, cp.slug
  from public.projects p
  join public.contractor_profiles cp on cp.id = p.contractor_id
  where cursor_created_at is null
     or (p.created_at, p.id) < (cursor_created_at, cursor_id)
  order by p.created_at desc, p.id desc
  limit least(page_size, 50);
$$;

revoke execute on function public.get_project_feed(timestamptz, uuid, int) from public;
grant execute on function public.get_project_feed(timestamptz, uuid, int) to anon, authenticated;
