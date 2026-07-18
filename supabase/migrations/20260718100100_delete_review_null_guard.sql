-- Adds the null-auth.uid() guard delete_review was missing. Found via
-- adversarial review during the project-feed-comments sub-project, which
-- mirrored delete_review's pattern into delete_project_comment and
-- inherited this same gap there (already fixed, see
-- 20260717100200_project_feed_comments.sql). Without this guard, a null
-- auth.uid() would hit SQL's three-valued logic (`NULL and true = NULL`,
-- which PL/pgSQL's IF treats as false) and silently skip the
-- authorization exception, falling through to an unconditional delete
-- with zero ownership check.

create or replace function public.delete_review(p_review_id uuid)
returns void
language plpgsql security definer set search_path=public as $$
declare
  target public.reviews;
begin
  if auth.uid() is null then
    raise exception 'must be signed in to delete a review';
  end if;

  select * into target from public.reviews where id = p_review_id;
  if target.id is null then
    raise exception 'review not found';
  end if;
  if auth.uid() <> target.reviewer_id and not public.has_role(auth.uid(), 'admin') then
    raise exception 'not authorized to delete this review';
  end if;
  delete from public.reviews where id = p_review_id;
end;
$$;
