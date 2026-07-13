-- Replaces the plain-RLS delete approach from Task 1: Postgres requires a
-- DELETE to satisfy BOTH a SELECT/ALL policy AND a DELETE/ALL policy (see
-- CREATE POLICY docs) -- a bare DELETE policy with column grants can never
-- work, since there's no SELECT policy to pass (confirmed empirically:
-- every prior delete attempt silently affected zero rows). Rather than add
-- a SELECT policy (which would let a reviewer/admin read id/reviewer_id
-- directly via raw table access), delete moves to a SECURITY DEFINER RPC,
-- matching submit_review's pattern.

drop policy "Author or admin can delete a review" on public.reviews;
revoke delete on public.reviews from authenticated;
revoke select (id) on public.reviews from authenticated;
revoke select (reviewer_id) on public.reviews from authenticated;

create or replace function public.delete_review(p_review_id uuid)
returns void
language plpgsql security definer set search_path=public as $$
declare
  target public.reviews;
begin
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

revoke execute on function public.delete_review(uuid) from public, anon, authenticated;
grant execute on function public.delete_review(uuid) to authenticated;
