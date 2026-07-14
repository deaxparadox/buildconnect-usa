-- Portfolio: delete paths. See docs/specs/2026-07-14-portfolio.md,
-- "delete_project" and "delete_project_photo" sections. Same authorization
-- shape as Reviews' delete_review (supabase/migrations/20260712100600_delete_review_rpc.sql):
-- look up the row, reject "not found" if absent, reject "not authorized"
-- unless the caller owns it or is an admin, then delete.

create or replace function public.delete_project(p_project_id uuid)
returns void
language plpgsql security definer set search_path=public as $$
declare
  target public.projects;
  owner_user_id uuid;
begin
  select * into target from public.projects where id = p_project_id;
  if target.id is null then
    raise exception 'project not found';
  end if;

  select user_id into owner_user_id from public.contractor_profiles where id = target.contractor_id;

  if auth.uid() <> owner_user_id and not public.has_role(auth.uid(), 'admin') then
    raise exception 'not authorized to delete this project';
  end if;

  -- Cascades to project_photos via the project_id foreign key (Task 1).
  delete from public.projects where id = p_project_id;
end;
$$;

revoke execute on function public.delete_project(uuid) from public, anon, authenticated;
grant execute on function public.delete_project(uuid) to authenticated;

create or replace function public.delete_project_photo(p_photo_id uuid)
returns void
language plpgsql security definer set search_path=public as $$
declare
  target public.project_photos;
  parent public.projects;
  owner_user_id uuid;
begin
  select * into target from public.project_photos where id = p_photo_id;
  if target.id is null then
    raise exception 'photo not found';
  end if;

  select * into parent from public.projects where id = target.project_id;
  select user_id into owner_user_id from public.contractor_profiles where id = parent.contractor_id;

  if auth.uid() <> owner_user_id and not public.has_role(auth.uid(), 'admin') then
    raise exception 'not authorized to delete this photo';
  end if;

  -- No floor enforced here -- can leave a project with 0 photos (accepted
  -- known limitation, docs/specs/2026-07-14-portfolio.md's "Known
  -- limitation" section; create_project's 1-5 check only runs at creation).
  delete from public.project_photos where id = p_photo_id;
end;
$$;

revoke execute on function public.delete_project_photo(uuid) from public, anon, authenticated;
grant execute on function public.delete_project_photo(uuid) to authenticated;
