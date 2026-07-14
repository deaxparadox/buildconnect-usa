-- Portfolio: fix create_project's photo-path extraction. See
-- docs/specs/2026-07-14-portfolio.md, "create_project" section.
--
-- split_part(photo_url, '/project-photos/', 2) only returns the segment
-- between the 1st and 2nd occurrence of the delimiter, not "everything
-- after the first occurrence". A crafted URL containing '/project-photos/'
-- twice (e.g. a query string smuggling a second occurrence) could pass the
-- ownership check on the middle segment while the full raw string --
-- pointing at an attacker-controlled domain -- is what actually gets stored
-- and rendered as <img src>. Switch to position()/substring() to take
-- everything after the first occurrence of the delimiter, closing the
-- double-delimiter bypass.

create or replace function public.create_project(p_title text, p_description text, p_photo_urls text[])
returns uuid
language plpgsql security definer set search_path=public as $$
declare
  target_contractor_id uuid;
  existing_project_count int;
  new_project_id uuid;
  photo_url text;
  photo_path text;
begin
  select id into target_contractor_id from public.contractor_profiles where user_id = auth.uid();
  if target_contractor_id is null then
    raise exception 'create a company profile before adding a portfolio project';
  end if;

  if p_title is null or length(trim(p_title)) = 0 then
    raise exception 'title is required';
  end if;

  if p_photo_urls is null or array_length(p_photo_urls, 1) is null or array_length(p_photo_urls, 1) = 0 then
    raise exception 'at least one photo is required';
  end if;

  if array_length(p_photo_urls, 1) > 5 then
    raise exception 'a project can have at most 5 photos';
  end if;

  select count(*) into existing_project_count from public.projects where contractor_id = target_contractor_id;
  if existing_project_count >= 10 then
    raise exception 'you already have the maximum of 10 projects';
  end if;

  -- Never trust a client-supplied photo URL as pointing to what it claims --
  -- verify each one is a real object the caller owns in project-photos,
  -- same storage.objects join admin_approve_verification already
  -- established for file_path (supabase/migrations/20260707140100_admin_write_rpcs.sql).
  -- Without this, a hostile client could bypass the bucket's own MIME/size
  -- limits (enforced only at real upload time) and inject arbitrary/
  -- external/oversized content into what renders as <img src> on their own
  -- public profile.
  foreach photo_url in array p_photo_urls loop
    if position('/project-photos/' in photo_url) = 0 then
      raise exception 'photo URL is not a valid uploaded file you own';
    end if;
    photo_path := substring(photo_url from position('/project-photos/' in photo_url) + length('/project-photos/'));
    if photo_path = '' or not exists (
      select 1 from storage.objects
      where bucket_id = 'project-photos'
        and name = photo_path
        and (storage.foldername(name))[1] = auth.uid()::text
    ) then
      raise exception 'photo URL is not a valid uploaded file you own';
    end if;
  end loop;

  insert into public.projects (contractor_id, title, description)
  values (target_contractor_id, trim(p_title), nullif(trim(coalesce(p_description, '')), ''))
  returning id into new_project_id;

  -- Insert in array order (not a set-based bulk insert) so created_at values
  -- are monotonic and reflect true upload order, per Scope decision 5
  -- (upload order within a project, no manual reordering).
  foreach photo_url in array p_photo_urls loop
    insert into public.project_photos (project_id, photo_url) values (new_project_id, photo_url);
  end loop;

  return new_project_id;
end;
$$;
