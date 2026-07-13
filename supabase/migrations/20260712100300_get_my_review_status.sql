-- Reviews: viewer-specific status read path. See docs/specs/2026-07-12-reviews.md,
-- "get_my_review_status" section.

create type public.my_review_status as (
  can_review boolean,
  my_review_id uuid,
  my_rating smallint,
  my_comment text
);

-- Composite-null footgun applies here: this always returns a truthy object
-- at the client boundary (it's RETURNS <type>, not SETOF), even for a
-- brand-new viewer with no review and no eligibility. The frontend must
-- check my_review_id specifically to know whether a review exists -- never
-- the object's own truthiness.
create or replace function public.get_my_review_status(p_target_user_id uuid)
returns public.my_review_status
language plpgsql security definer set search_path=public stable as $$
declare
  result public.my_review_status;
  existing public.reviews;
begin
  if auth.uid() is null or auth.uid() = p_target_user_id then
    result.can_review := false;
    return result;
  end if;

  -- Exact same check as submit_review's step 2 (Task 2) -- reusing the
  -- function itself, not re-deriving the logic, so the two paths can never
  -- drift apart.
  result.can_review := public.has_exchanged_messages(auth.uid(), p_target_user_id);

  select * into existing from public.reviews
  where reviewer_id = auth.uid() and reviewee_id = p_target_user_id;

  result.my_review_id := existing.id;
  result.my_rating := existing.rating;
  result.my_comment := existing.comment;

  return result;
end;
$$;

revoke execute on function public.get_my_review_status(uuid) from public, anon, authenticated;
grant execute on function public.get_my_review_status(uuid) to authenticated;
