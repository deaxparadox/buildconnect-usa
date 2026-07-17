-- Project Feed, sub-project 2 of 4 (likes). See
-- docs/specs/2026-07-17-project-feed-likes.md.

create table public.project_likes (
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (project_id, user_id)
);

alter table public.project_likes enable row level security;

-- Zero direct grants -- RPC-only, matching the newer, stricter convention
-- this codebase already established for verification_document_ai_results
-- (as opposed to the older, looser contractor_trades direct-grant style).
-- No RLS policies needed: with no grant to anon/authenticated at all, the
-- table is only ever reachable through the SECURITY DEFINER functions
-- below, which run with their owner's privileges regardless of the
-- calling role's own grants.

create or replace function public.toggle_project_like(p_project_id uuid)
returns boolean
language plpgsql security definer set search_path=public as $$
declare
  v_user_id uuid := auth.uid();
  v_now_liked boolean;
begin
  if v_user_id is null then
    raise exception 'must be signed in to like a project';
  end if;

  if exists (select 1 from public.project_likes where project_id = p_project_id and user_id = v_user_id) then
    delete from public.project_likes where project_id = p_project_id and user_id = v_user_id;
    v_now_liked := false;
  else
    insert into public.project_likes (project_id, user_id) values (p_project_id, v_user_id);
    v_now_liked := true;
  end if;

  return v_now_liked;
end;
$$;

revoke execute on function public.toggle_project_like(uuid) from public;
grant execute on function public.toggle_project_like(uuid) to authenticated;

-- Extend get_project_feed's existing return shape (project_feed_item is a
-- named composite type, not a "typed table" -- ALTER TYPE ... ADD ATTRIBUTE
-- needs no CASCADE here; CASCADE only applies to Postgres's separate
-- "CREATE TABLE ... OF type" feature, which this codebase doesn't use).
alter type public.project_feed_item add attribute like_count int;
alter type public.project_feed_item add attribute liked_by_me boolean;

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
    exists (select 1 from public.project_likes pl where pl.project_id = p.id and pl.user_id = auth.uid()) as liked_by_me
  from public.projects p
  join public.contractor_profiles cp on cp.id = p.contractor_id
  where cursor_created_at is null
     or (p.created_at, p.id) < (cursor_created_at, cursor_id)
  order by p.created_at desc, p.id desc
  limit least(page_size, 50);
$$;

revoke execute on function public.get_project_feed(timestamptz, uuid, int) from public;
grant execute on function public.get_project_feed(timestamptz, uuid, int) to anon, authenticated;
