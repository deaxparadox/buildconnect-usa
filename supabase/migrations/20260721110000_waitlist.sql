-- Pre-launch waitlist. See docs/specs/2026-07-21-waitlist.md.
-- Melvin (Slack, 2026-07-21): capture interest from contractors outside the
-- currently-live area, notify manually when we launch near them.

create table public.waitlist_signups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null unique,
  city text not null,
  state text not null,
  created_at timestamptz not null default now(),
  notified_at timestamptz
);

alter table public.waitlist_signups enable row level security;
revoke all on public.waitlist_signups from anon, authenticated;
-- No RLS policies added -- every access path is a SECURITY DEFINER RPC below.
-- The explicit revoke guards against Supabase's default auto-grant on new
-- public-schema tables (the gap found and retrofitted for
-- project_likes/project_comments earlier this session).

create or replace function public.join_waitlist(p_name text, p_email text, p_city text, p_state text)
returns void
language plpgsql security definer set search_path=public as $$
declare
  v_email text := lower(btrim(p_email));
begin
  if p_name is null or btrim(p_name) = '' then
    raise exception 'name is required';
  end if;
  if v_email is null or v_email = '' or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'a valid email is required';
  end if;
  if p_city is null or btrim(p_city) = '' then
    raise exception 'city is required';
  end if;
  if p_state is null or btrim(p_state) = '' then
    raise exception 'state is required';
  end if;

  insert into public.waitlist_signups (name, email, city, state)
  values (btrim(p_name), v_email, btrim(p_city), btrim(p_state))
  on conflict (email) do update
    set name = excluded.name, city = excluded.city, state = excluded.state;
end;
$$;

revoke execute on function public.join_waitlist(text, text, text, text) from public;
grant execute on function public.join_waitlist(text, text, text, text) to anon, authenticated;

create or replace function public.admin_list_waitlist()
returns setof public.waitlist_signups
language plpgsql security definer set search_path=public stable as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'only an admin can list the waitlist';
  end if;
  return query select * from public.waitlist_signups order by created_at desc;
end;
$$;

revoke execute on function public.admin_list_waitlist() from public;
grant execute on function public.admin_list_waitlist() to authenticated;

create or replace function public.admin_mark_waitlist_notified(p_ids uuid[])
returns void
language plpgsql security definer set search_path=public as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'only an admin can update waitlist notification status';
  end if;
  update public.waitlist_signups set notified_at = now() where id = any(p_ids);
end;
$$;

revoke execute on function public.admin_mark_waitlist_notified(uuid[]) from public;
grant execute on function public.admin_mark_waitlist_notified(uuid[]) to authenticated;
