create or replace function public.search_contractors(
  p_trade_ids uuid[] default null,
  p_city_id uuid default null,
  p_query text default null,
  p_sort text default 'relevant',
  p_page int default 1,
  p_page_size int default 20
)
returns table (
  id uuid,
  user_id uuid,
  slug text,
  company_name text,
  tagline text,
  about text,
  logo_url text,
  cover_url text,
  website text,
  city_id uuid,
  state text,
  service_areas text[],
  year_founded int,
  team_size text,
  membership_tier public.membership_tier,
  verification_status public.verification_status,
  insurance_verified boolean,
  bonded boolean,
  featured boolean,
  linkedin text,
  facebook text,
  instagram text,
  created_at timestamptz,
  updated_at timestamptz,
  total_count bigint
)
language sql stable as $$
  select
    cp.id, cp.user_id, cp.slug, cp.company_name, cp.tagline, cp.about,
    cp.logo_url, cp.cover_url, cp.website, cp.city_id, cp.state, cp.service_areas,
    cp.year_founded, cp.team_size, cp.membership_tier, cp.verification_status,
    cp.insurance_verified, cp.bonded, cp.featured,
    cp.linkedin, cp.facebook, cp.instagram,
    cp.created_at, cp.updated_at,
    count(*) over() as total_count
  from public.contractor_profiles_public cp
  where (p_city_id is null or cp.city_id = p_city_id)
    and (p_query is null or p_query = '' or cp.company_name ilike '%' || p_query || '%')
    and (
      p_trade_ids is null or array_length(p_trade_ids, 1) is null or exists (
        select 1 from public.contractor_trades ct
        where ct.contractor_id = cp.id and ct.trade_id = any(p_trade_ids)
      )
    )
  order by
    (cp.verification_status = 'verified') desc,
    cp.featured desc,
    case when p_sort = 'newest' then cp.created_at end desc,
    case when p_sort = 'alphabetical' then cp.company_name end asc,
    cp.id
  offset greatest(p_page - 1, 0) * p_page_size
  limit p_page_size;
$$;

grant execute on function public.search_contractors(uuid[], uuid, text, text, int, int) to anon, authenticated;
