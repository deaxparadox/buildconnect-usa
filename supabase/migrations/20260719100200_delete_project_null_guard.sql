-- Adds the null-auth.uid() guard delete_project and delete_project_photo
-- were both missing. Found via adversarial review during the
-- admin-moderation-view sub-project, which explored this RPC as
-- precedent -- same gap already fixed in delete_review and
-- delete_project_comment (see 20260718100100_delete_review_null_guard.sql).
-- Without this guard, a null auth.uid() would hit SQL's three-valued
-- logic (`NULL and true = NULL`, which PL/pgSQL's IF treats as false) and
-- silently skip the authorization exception, falling through to an
-- unconditional delete with zero ownership check.

create or replace function public.delete_project(p_project_id uuid)
returns void
language plpgsql security definer set search_path=public as $$
declare
  target public.projects;
  owner_user_id uuid;
begin
  if auth.uid() is null then
    raise exception 'must be signed in to delete a project';
  end if;

  select * into target from public.projects where id = p_project_id;
  if target.id is null then
    raise exception 'project not found';
  end if;

  select user_id into owner_user_id from public.contractor_profiles where id = target.contractor_id;

  if auth.uid() <> owner_user_id and not public.has_role(auth.uid(), 'admin') then
    raise exception 'not authorized to delete this project';
  end if;

  delete from public.projects where id = p_project_id;
end;
$$;

create or replace function public.delete_project_photo(p_photo_id uuid)
returns void
language plpgsql security definer set search_path=public as $$
declare
  target public.project_photos;
  parent public.projects;
  owner_user_id uuid;
begin
  if auth.uid() is null then
    raise exception 'must be signed in to delete a photo';
  end if;

  select * into target from public.project_photos where id = p_photo_id;
  if target.id is null then
    raise exception 'photo not found';
  end if;

  select * into parent from public.projects where id = target.project_id;
  select user_id into owner_user_id from public.contractor_profiles where id = parent.contractor_id;

  if auth.uid() <> owner_user_id and not public.has_role(auth.uid(), 'admin') then
    raise exception 'not authorized to delete this photo';
  end if;

  delete from public.project_photos where id = p_photo_id;
end;
$$;
