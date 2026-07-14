-- Portfolio: public read path. See docs/specs/2026-07-14-portfolio.md,
-- "get_projects_for_contractor" section.

create type public.project_with_photos as (
  id uuid,
  title text,
  description text,
  created_at timestamptz,
  photos jsonb
);

-- Ungated, callable by anyone including signed-out visitors -- same trust
-- level as get_reviews_for_contractor, since project photos are
-- public-facing content on an already-public profile page. Genuinely
-- SETOF -- a zero-project contractor gets back an empty array, not a
-- truthy all-null row (no composite-null footgun here, unlike
-- get_own_contractor_profile / get_public_contractor_by_slug /
-- get_my_review_status, which are all bare RETURNS <type>).
-- photos is coalesced to '[]'::jsonb (not left null) so a project that's
-- been deleted down to 0 photos via delete_project_photo (accepted known
-- limitation, no floor enforced there) still renders as an empty gallery
-- on the frontend rather than a null crash.
create or replace function public.get_projects_for_contractor(p_contractor_id uuid)
returns setof public.project_with_photos
language sql security definer set search_path=public stable as $$
  select
    p.id, p.title, p.description, p.created_at,
    coalesce(
      (select jsonb_agg(jsonb_build_object('id', ph.id, 'photo_url', ph.photo_url, 'created_at', ph.created_at) order by ph.created_at)
       from public.project_photos ph where ph.project_id = p.id),
      '[]'::jsonb
    ) as photos
  from public.projects p
  where p.contractor_id = p_contractor_id
  order by p.created_at desc;
$$;

revoke execute on function public.get_projects_for_contractor(uuid) from public;
grant execute on function public.get_projects_for_contractor(uuid) to anon, authenticated;
