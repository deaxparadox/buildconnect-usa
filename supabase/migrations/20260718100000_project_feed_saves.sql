-- Project Feed, sub-project 4 of 4 (saves). See
-- docs/specs/2026-07-18-project-feed-saves.md.

create table public.project_saves (
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (project_id, user_id)
);

alter table public.project_saves enable row level security;
revoke all on public.project_saves from anon, authenticated;

-- Zero direct grants -- RPC-only, same convention as project_likes, but
-- with the explicit revoke included from the start (project_likes and
-- project_comments originally shipped with only a comment claiming "zero
-- grants" and no actual revoke -- Supabase auto-grants anon/authenticated
-- on new public-schema tables by default, so both silently carried a live
-- grant until a follow-up migration fixed it, see
-- 20260717100300_project_feed_grant_lockdown.sql). This table does not
-- repeat that gap.

create or replace function public.toggle_project_save(p_project_id uuid)
returns boolean
language plpgsql security definer set search_path=public as $$
declare
  v_user_id uuid := auth.uid();
  v_now_saved boolean;
begin
  if v_user_id is null then
    raise exception 'must be signed in to save a project';
  end if;

  if exists (select 1 from public.project_saves where project_id = p_project_id and user_id = v_user_id) then
    delete from public.project_saves where project_id = p_project_id and user_id = v_user_id;
    v_now_saved := false;
  else
    insert into public.project_saves (project_id, user_id) values (p_project_id, v_user_id);
    v_now_saved := true;
  end if;

  return v_now_saved;
end;
$$;

revoke execute on function public.toggle_project_save(uuid) from public;
grant execute on function public.toggle_project_save(uuid) to authenticated;

-- Extend get_project_feed's existing return shape with a private flag --
-- no save_count exists anywhere (saves are private, unlike likes).
alter type public.project_feed_item add attribute saved_by_me boolean;

create or replace function public.get_project_feed(
  cursor_created_at timestamptz default null,
  cursor_id uuid default null,
  page_size int default 20
)
returns setof public.project_feed_item
language sql security definer set search_path=public stable as $$
  select
    p.id, p.title, p.description, p.created_at,
    coalesce(
      (select jsonb_agg(jsonb_build_object('id', ph.id, 'photo_url', ph.photo_url, 'created_at', ph.created_at) order by ph.created_at)
       from public.project_photos ph where ph.project_id = p.id),
      '[]'::jsonb
    ) as photos,
    cp.id as contractor_id, cp.company_name, cp.logo_url, cp.slug,
    (select count(*) from public.project_likes pl where pl.project_id = p.id) as like_count,
    exists (select 1 from public.project_likes pl where pl.project_id = p.id and pl.user_id = auth.uid()) as liked_by_me,
    (select count(*) from public.project_comments pc where pc.project_id = p.id) as comment_count,
    exists (select 1 from public.project_saves ps where ps.project_id = p.id and ps.user_id = auth.uid()) as saved_by_me
  from public.projects p
  join public.contractor_profiles cp on cp.id = p.contractor_id
  where cursor_created_at is null
     or (p.created_at, p.id) < (cursor_created_at, cursor_id)
  order by p.created_at desc, p.id desc
  limit least(page_size, 50);
$$;

revoke execute on function public.get_project_feed(timestamptz, uuid, int) from public;
grant execute on function public.get_project_feed(timestamptz, uuid, int) to anon, authenticated;

create or replace function public.get_saved_projects()
returns setof public.project_feed_item
language sql security definer set search_path=public stable as $$
  select
    p.id, p.title, p.description, p.created_at,
    coalesce(
      (select jsonb_agg(jsonb_build_object('id', ph.id, 'photo_url', ph.photo_url, 'created_at', ph.created_at) order by ph.created_at)
       from public.project_photos ph where ph.project_id = p.id),
      '[]'::jsonb
    ) as photos,
    cp.id as contractor_id, cp.company_name, cp.logo_url, cp.slug,
    (select count(*) from public.project_likes pl where pl.project_id = p.id) as like_count,
    exists (select 1 from public.project_likes pl where pl.project_id = p.id and pl.user_id = auth.uid()) as liked_by_me,
    (select count(*) from public.project_comments pc where pc.project_id = p.id) as comment_count,
    true as saved_by_me
  from public.project_saves ps
  join public.projects p on p.id = ps.project_id
  join public.contractor_profiles cp on cp.id = p.contractor_id
  where ps.user_id = auth.uid()
  order by ps.created_at desc;
$$;

revoke execute on function public.get_saved_projects() from public;
grant execute on function public.get_saved_projects() to authenticated;
