-- Project Feed, sub-project 3 of 4 (comments). See
-- docs/specs/2026-07-17-project-feed-comments.md.

create table public.project_comments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  comment text not null check (length(trim(comment)) > 0 and length(comment) <= 1000),
  created_at timestamptz not null default now()
);

alter table public.project_comments enable row level security;

-- Zero direct grants -- RPC-only, matching project_likes' convention. No
-- uniqueness constraint on (project_id, user_id): unlike project_likes
-- (a toggle, one row per user per project), this is an append-only
-- comment thread -- a user may post multiple comments on the same
-- project. No RLS policies needed: with no grant to anon/authenticated
-- at all, the table is only ever reachable through the SECURITY DEFINER
-- functions below.

create or replace function public.post_project_comment(p_project_id uuid, p_comment text)
returns table (id uuid, comment text, created_at timestamptz)
language plpgsql security definer set search_path=public as $$
declare
  v_user_id uuid := auth.uid();
  v_trimmed text := trim(p_comment);
begin
  if v_user_id is null then
    raise exception 'must be signed in to comment on a project';
  end if;

  if length(v_trimmed) = 0 or length(v_trimmed) > 1000 then
    raise exception 'comment must be between 1 and 1000 characters';
  end if;

  return query
    insert into public.project_comments (project_id, user_id, comment)
    values (p_project_id, v_user_id, v_trimmed)
    returning project_comments.id, project_comments.comment, project_comments.created_at;
end;
$$;

revoke execute on function public.post_project_comment(uuid, text) from public;
grant execute on function public.post_project_comment(uuid, text) to authenticated;

create type public.project_comment_with_author as (
  id uuid,
  comment text,
  created_at timestamptz,
  author_user_id uuid,
  author_company_name text,
  author_slug text,
  author_logo_url text
);

create or replace function public.get_project_comments(p_project_id uuid)
returns setof public.project_comment_with_author
language sql security definer set search_path=public stable as $$
  select
    c.id, c.comment, c.created_at,
    c.user_id as author_user_id,
    cp.company_name as author_company_name,
    cp.slug as author_slug,
    cp.logo_url as author_logo_url
  from public.project_comments c
  left join public.contractor_profiles cp on cp.user_id = c.user_id
  where c.project_id = p_project_id
  order by c.created_at asc;
$$;

revoke execute on function public.get_project_comments(uuid) from public;
grant execute on function public.get_project_comments(uuid) to anon, authenticated;

create or replace function public.delete_project_comment(p_comment_id uuid)
returns void
language plpgsql security definer set search_path=public as $$
declare
  target public.project_comments;
begin
  if auth.uid() is null then
    raise exception 'must be signed in to delete a comment';
  end if;
  select * into target from public.project_comments where id = p_comment_id;
  if target.id is null then
    raise exception 'comment not found';
  end if;
  if auth.uid() <> target.user_id and not public.has_role(auth.uid(), 'admin') then
    raise exception 'not authorized to delete this comment';
  end if;
  delete from public.project_comments where id = p_comment_id;
end;
$$;

revoke execute on function public.delete_project_comment(uuid) from public;
grant execute on function public.delete_project_comment(uuid) to authenticated;

-- Extend get_project_feed's existing return shape with a bounded count
-- (cheap to embed directly, unlike the full comment list which is
-- unbounded and fetched separately via get_project_comments on demand).
alter type public.project_feed_item add attribute comment_count int;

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
    (select count(*) from public.project_comments pc where pc.project_id = p.id) as comment_count
  from public.projects p
  join public.contractor_profiles cp on cp.id = p.contractor_id
  where cursor_created_at is null
     or (p.created_at, p.id) < (cursor_created_at, cursor_id)
  order by p.created_at desc, p.id desc
  limit least(page_size, 50);
$$;

revoke execute on function public.get_project_feed(timestamptz, uuid, int) from public;
grant execute on function public.get_project_feed(timestamptz, uuid, int) to anon, authenticated;
