-- Reviews: submit_review write path. See docs/specs/2026-07-12-reviews.md,
-- "submit_review" section and Scope decision 1 (the two-way-message-exchange
-- connection bar).

-- Shared by submit_review() below and get_my_review_status() (Task 4) so
-- the "have they actually worked together" bar can never drift between the
-- write path and the read-your-own-status path. Not callable by any client
-- role directly: a SECURITY DEFINER caller reaches this through its own
-- elevated privileges regardless of the outer caller's own grants, so this
-- function needs zero direct grant surface.
create or replace function public.has_exchanged_messages(p_user_a uuid, p_user_b uuid)
returns boolean
language plpgsql security definer set search_path=public stable as $$
declare
  conv_id uuid;
begin
  select id into conv_id from public.conversations
  where (user_a_id = p_user_a and user_b_id = p_user_b)
     or (user_a_id = p_user_b and user_b_id = p_user_a);

  if conv_id is null then
    return false;
  end if;

  return exists (select 1 from public.messages where conversation_id = conv_id and sender_id = p_user_a)
     and exists (select 1 from public.messages where conversation_id = conv_id and sender_id = p_user_b);
end;
$$;

revoke execute on function public.has_exchanged_messages(uuid, uuid) from public, anon, authenticated;

create or replace function public.submit_review(p_reviewee_user_id uuid, p_rating smallint, p_comment text)
returns void
language plpgsql security definer set search_path=public as $$
begin
  if p_reviewee_user_id = auth.uid() then
    raise exception 'cannot review yourself';
  end if;

  if not public.has_exchanged_messages(auth.uid(), p_reviewee_user_id) then
    raise exception 'you can only review contractors you have exchanged messages with';
  end if;

  if p_rating is null or p_rating < 1 or p_rating > 5 then
    raise exception 'rating must be between 1 and 5';
  end if;

  if p_comment is null or length(trim(p_comment)) = 0 then
    raise exception 'comment is required';
  end if;

  insert into public.reviews (reviewer_id, reviewee_id, rating, comment)
  values (auth.uid(), p_reviewee_user_id, p_rating, trim(p_comment))
  on conflict (reviewer_id, reviewee_id)
  do update set rating = excluded.rating, comment = excluded.comment, updated_at = now();
end;
$$;

-- CREATE FUNCTION always grants EXECUTE to PUBLIC implicitly -- this
-- codebase has missed revoking that exact grant once before
-- (search_contractors, fixed in 20260710100150) and anon was still able to
-- fully invoke a function meant to be authenticated-only. Revoke from
-- PUBLIC explicitly, not just from anon/authenticated by name.
revoke execute on function public.submit_review(uuid, smallint, text) from public, anon, authenticated;
grant execute on function public.submit_review(uuid, smallint, text) to authenticated;
