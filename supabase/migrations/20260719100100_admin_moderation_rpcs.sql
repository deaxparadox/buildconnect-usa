-- Admin moderation view. See docs/specs/2026-07-19-admin-moderation-view.md.

create type public.admin_review_row as (
  id uuid,
  rating smallint,
  comment text,
  created_at timestamptz,
  reviewer_company_name text,
  reviewer_slug text,
  reviewee_company_name text,
  reviewee_slug text
);

create or replace function public.admin_list_all_reviews()
returns setof public.admin_review_row
language plpgsql security definer set search_path=public stable as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'only an admin can list all reviews';
  end if;

  return query
  select
    r.id, r.rating, r.comment, r.created_at,
    reviewer.company_name, reviewer.slug,
    reviewee.company_name, reviewee.slug
  from public.reviews r
  left join public.contractor_profiles reviewer on reviewer.user_id = r.reviewer_id
  left join public.contractor_profiles reviewee on reviewee.user_id = r.reviewee_id
  order by r.created_at desc;
end;
$$;

revoke execute on function public.admin_list_all_reviews() from public, anon;
grant execute on function public.admin_list_all_reviews() to authenticated;

create type public.admin_project_row as (
  id uuid,
  title text,
  description text,
  created_at timestamptz,
  contractor_company_name text,
  contractor_slug text,
  photo_count bigint
);

create or replace function public.admin_list_all_projects()
returns setof public.admin_project_row
language plpgsql security definer set search_path=public stable as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'only an admin can list all projects';
  end if;

  return query
  select
    p.id, p.title, p.description, p.created_at,
    cp.company_name, cp.slug,
    (select count(*) from public.project_photos ph where ph.project_id = p.id)
  from public.projects p
  join public.contractor_profiles cp on cp.id = p.contractor_id
  order by p.created_at desc;
end;
$$;

revoke execute on function public.admin_list_all_projects() from public, anon;
grant execute on function public.admin_list_all_projects() to authenticated;
