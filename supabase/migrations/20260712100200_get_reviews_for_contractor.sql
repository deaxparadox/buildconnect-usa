-- Reviews: public read path. See docs/specs/2026-07-12-reviews.md,
-- "get_reviews_for_contractor" section.

create type public.review_with_reviewer as (
  id uuid,
  rating smallint,
  comment text,
  created_at timestamptz,
  updated_at timestamptz,
  reviewer_user_id uuid,
  reviewer_company_name text,
  reviewer_slug text,
  reviewer_logo_url text
);

-- Ungated, callable by anyone including signed-out visitors -- same trust
-- level as get_public_contractor_by_slug, since reviews are public-facing
-- content on an already-public profile page. LEFT JOINs to
-- contractor_profiles (not an inner join): a reviewer can have messaged,
-- replied, and reviewed without ever creating a contractor_profiles row
-- (handle_new_user() only creates profiles/user_roles at signup, never
-- contractor_profiles) -- an inner join would silently drop that review
-- from the list and skew the average instead of just showing it with no
-- company name.
create or replace function public.get_reviews_for_contractor(p_target_user_id uuid)
returns setof public.review_with_reviewer
language sql security definer set search_path=public stable as $$
  select
    r.id, r.rating, r.comment, r.created_at, r.updated_at,
    r.reviewer_id as reviewer_user_id,
    cp.company_name as reviewer_company_name,
    cp.slug as reviewer_slug,
    cp.logo_url as reviewer_logo_url
  from public.reviews r
  left join public.contractor_profiles cp on cp.user_id = r.reviewer_id
  where r.reviewee_id = p_target_user_id
  order by r.created_at desc;
$$;

revoke execute on function public.get_reviews_for_contractor(uuid) from public;
grant execute on function public.get_reviews_for_contractor(uuid) to anon, authenticated;
