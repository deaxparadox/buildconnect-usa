# Contractor Directory + Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the disabled `contractors.tsx` placeholder with a working directory: filter by trade (multi-select) and city (normalized, not free-text-matched), search by company name, sort with featured-verified-first as default, numbered pagination.

**Architecture:** A new `cities` reference table (mirroring the existing `trades` pattern) replaces free-text `city` on `contractor_profiles` via `city_id` FK. A single `search_contractors` Postgres RPC does filtering/sorting/pagination server-side (avoids PostgREST embedded-filter duplicate-row and count-accuracy issues with multi-select trade matching). The frontend keeps all filter state in the URL as human-readable slugs (trade slugs, city slug), resolves them to UUIDs client-side against small cached lookup lists, then calls the RPC.

**Tech Stack:** TanStack Start/Router (file-based routes, URL search params via zod schema), TanStack Query, Supabase (Postgres + PostgREST + RPC), shadcn/ui (`command`+`popover` for comboboxes, `sheet` for the mobile filter drawer, `pagination`, `skeleton`, `badge`, `card`), Tailwind v4.

## Global Constraints

- RLS reasoned adversarially on the new `cities` table (public read-only, no writes from anon/authenticated) — per `CLAUDE.md`.
- No silent fallbacks: if the `search_contractors` RPC call fails, show an explicit error + retry, never swallow it or show stale/empty data as if it were a real "no results" state.
- Root-cause fix, not a patch: city filtering is a normalized FK, not fuzzy-matching against free-text data (explicit user direction during brainstorming).
- **This codebase has no automated test runner** (`package.json` has no `test` script — only `dev`/`build`/`lint`/`format`). Per `CLAUDE.md`'s own testing convention ("test the whole flow in the browser... no done without a real run"), this plan does NOT introduce a new test framework as a side effect of a directory-page feature — that would be scope creep. Instead: DB/RPC correctness is verified with direct script-based calls (same pattern used for the security-fixes work), and frontend correctness is verified by running `bun run dev` and checking the real browser. Every task's verification step says exactly which of these two applies.
- Package manager is bun (`bun install` / `bun run dev` / `bunx tsc --noEmit`) — no `npm`/`package-lock.json`.
- Supabase migrations go in `supabase/migrations/` with a `YYYYMMDDHHMMSS_description.sql` filename; once a migration is applied via `supabase db push` it must never be edited — a mistake gets fixed with a new migration (this already happened once this session, see `20260706130000_fix_has_role_grant.sql`).
- `supabase db push` needs the project's DB password, which must never be typed into the agent session (established convention this session) — every migration task ends with "ask the user to run `supabase db push`," not running it directly.
- New/changed Supabase schema won't be in `src/integrations/supabase/types.ts` until it's regenerated — follow the existing `(supabase as any)` cast pattern already used in `contractor.$slug.tsx` and `dashboard.tsx` for calls touching new schema, rather than hand-editing the generated types file.

---

### Task 1: `cities` reference table

**Files:**
- Create: `supabase/migrations/20260707100000_cities_table.sql`

**Interfaces:**
- Produces: table `public.cities(id uuid, slug text unique, name text, state text, sort_order int, created_at timestamptz)`, RLS policy allowing public SELECT, granted to `anon` and `authenticated`.

- [ ] **Step 1: Write the migration**

```sql
create table public.cities (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  state text not null default 'CA',
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
grant select on public.cities to anon, authenticated;
grant all on public.cities to service_role;
alter table public.cities enable row level security;
create policy "Cities public" on public.cities for select using (true);

insert into public.cities (slug, name, state, sort_order) values
  ('los-angeles', 'Los Angeles', 'CA', 1),
  ('san-diego', 'San Diego', 'CA', 2),
  ('san-jose', 'San Jose', 'CA', 3),
  ('san-francisco', 'San Francisco', 'CA', 4),
  ('fresno', 'Fresno', 'CA', 5),
  ('sacramento', 'Sacramento', 'CA', 6),
  ('long-beach', 'Long Beach', 'CA', 7),
  ('oakland', 'Oakland', 'CA', 8),
  ('bakersfield', 'Bakersfield', 'CA', 9),
  ('anaheim', 'Anaheim', 'CA', 10),
  ('santa-ana', 'Santa Ana', 'CA', 11),
  ('riverside', 'Riverside', 'CA', 12),
  ('stockton', 'Stockton', 'CA', 13),
  ('irvine', 'Irvine', 'CA', 14),
  ('chula-vista', 'Chula Vista', 'CA', 15),
  ('fremont', 'Fremont', 'CA', 16),
  ('san-bernardino', 'San Bernardino', 'CA', 17),
  ('modesto', 'Modesto', 'CA', 18),
  ('fontana', 'Fontana', 'CA', 19),
  ('oxnard', 'Oxnard', 'CA', 20),
  ('moreno-valley', 'Moreno Valley', 'CA', 21),
  ('huntington-beach', 'Huntington Beach', 'CA', 22),
  ('glendale', 'Glendale', 'CA', 23),
  ('santa-clarita', 'Santa Clarita', 'CA', 24),
  ('garden-grove', 'Garden Grove', 'CA', 25),
  ('oceanside', 'Oceanside', 'CA', 26),
  ('rancho-cucamonga', 'Rancho Cucamonga', 'CA', 27),
  ('santa-rosa', 'Santa Rosa', 'CA', 28),
  ('ontario', 'Ontario', 'CA', 29),
  ('elk-grove', 'Elk Grove', 'CA', 30),
  ('corona', 'Corona', 'CA', 31),
  ('lancaster', 'Lancaster', 'CA', 32),
  ('palmdale', 'Palmdale', 'CA', 33),
  ('salinas', 'Salinas', 'CA', 34),
  ('pomona', 'Pomona', 'CA', 35),
  ('hayward', 'Hayward', 'CA', 36),
  ('escondido', 'Escondido', 'CA', 37),
  ('torrance', 'Torrance', 'CA', 38),
  ('sunnyvale', 'Sunnyvale', 'CA', 39),
  ('orange', 'Orange', 'CA', 40),
  ('fullerton', 'Fullerton', 'CA', 41),
  ('pasadena', 'Pasadena', 'CA', 42),
  ('thousand-oaks', 'Thousand Oaks', 'CA', 43),
  ('visalia', 'Visalia', 'CA', 44),
  ('simi-valley', 'Simi Valley', 'CA', 45),
  ('concord', 'Concord', 'CA', 46),
  ('roseville', 'Roseville', 'CA', 47),
  ('victorville', 'Victorville', 'CA', 48),
  ('santa-clara', 'Santa Clara', 'CA', 49),
  ('vallejo', 'Vallejo', 'CA', 50),
  ('berkeley', 'Berkeley', 'CA', 51),
  ('el-monte', 'El Monte', 'CA', 52),
  ('downey', 'Downey', 'CA', 53),
  ('costa-mesa', 'Costa Mesa', 'CA', 54),
  ('inglewood', 'Inglewood', 'CA', 55),
  ('carlsbad', 'Carlsbad', 'CA', 56),
  ('ventura', 'Ventura', 'CA', 57),
  ('fairfield', 'Fairfield', 'CA', 58),
  ('west-covina', 'West Covina', 'CA', 59),
  ('murrieta', 'Murrieta', 'CA', 60),
  ('richmond', 'Richmond', 'CA', 61),
  ('norwalk', 'Norwalk', 'CA', 62),
  ('antioch', 'Antioch', 'CA', 63),
  ('temecula', 'Temecula', 'CA', 64),
  ('burbank', 'Burbank', 'CA', 65),
  ('daly-city', 'Daly City', 'CA', 66),
  ('rialto', 'Rialto', 'CA', 67),
  ('santa-maria', 'Santa Maria', 'CA', 68),
  ('el-cajon', 'El Cajon', 'CA', 69),
  ('san-mateo', 'San Mateo', 'CA', 70),
  ('clovis', 'Clovis', 'CA', 71),
  ('compton', 'Compton', 'CA', 72),
  ('jurupa-valley', 'Jurupa Valley', 'CA', 73),
  ('vista', 'Vista', 'CA', 74),
  ('south-gate', 'South Gate', 'CA', 75),
  ('mission-viejo', 'Mission Viejo', 'CA', 76),
  ('vacaville', 'Vacaville', 'CA', 77),
  ('carson', 'Carson', 'CA', 78),
  ('hesperia', 'Hesperia', 'CA', 79),
  ('redding', 'Redding', 'CA', 80),
  ('santa-monica', 'Santa Monica', 'CA', 81),
  ('westminster', 'Westminster', 'CA', 82),
  ('santa-barbara', 'Santa Barbara', 'CA', 83),
  ('chico', 'Chico', 'CA', 84),
  ('newport-beach', 'Newport Beach', 'CA', 85),
  ('san-leandro', 'San Leandro', 'CA', 86),
  ('san-marcos', 'San Marcos', 'CA', 87),
  ('whittier', 'Whittier', 'CA', 88),
  ('hawthorne', 'Hawthorne', 'CA', 89),
  ('citrus-heights', 'Citrus Heights', 'CA', 90),
  ('tracy', 'Tracy', 'CA', 91),
  ('alhambra', 'Alhambra', 'CA', 92),
  ('livermore', 'Livermore', 'CA', 93),
  ('buena-park', 'Buena Park', 'CA', 94),
  ('menifee', 'Menifee', 'CA', 95),
  ('hemet', 'Hemet', 'CA', 96),
  ('lakewood', 'Lakewood', 'CA', 97),
  ('merced', 'Merced', 'CA', 98),
  ('chino', 'Chino', 'CA', 99),
  ('indio', 'Indio', 'CA', 100);
```

- [ ] **Step 2: Ask the user to apply it**

Tell the user: "New migration ready at `supabase/migrations/20260707100000_cities_table.sql`. Can you run `supabase db push`?" Wait for confirmation before continuing.

- [ ] **Step 3: Verify via script**

Create `/tmp/verify-cities.mjs`:

```js
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";

const env = Object.fromEntries(
  fs.readFileSync("/home/lap-68/Documents/gt-atul/melvin-build-connect-pro/.env", "utf8")
    .split("\n").filter((l) => l.includes("=") && !l.startsWith("#"))
    .map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, "")]; })
);
const anon = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });

const { data, error } = await anon.from("cities").select("id, slug, name").order("sort_order").limit(5);
console.log("first 5 cities:", data, error?.message);
const { count } = await anon.from("cities").select("*", { count: "exact", head: true });
console.log("total city count:", count);
```

Run: `bun run /tmp/verify-cities.mjs`
Expected: 5 rows starting with Los Angeles/San Diego/San Jose/San Francisco/Fresno, total count 100, no error.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260707100000_cities_table.sql
git commit -m "Add cities reference table, seeded with 100 CA cities"
```

---

### Task 2: `contractor_profiles.city_id` FK, drop free-text `city`

**Files:**
- Create: `supabase/migrations/20260707100100_contractor_profiles_city_id.sql`

**Interfaces:**
- Consumes: `public.cities(id)` from Task 1.
- Produces: `public.contractor_profiles.city_id uuid references public.cities(id)`; the old `city text` column no longer exists.

- [ ] **Step 1: Write the migration**

```sql
alter table public.contractor_profiles add column city_id uuid references public.cities(id);
create index idx_contractor_city_id on public.contractor_profiles(city_id);

-- contractor_profiles_public selects `city`, so Postgres refuses to drop the
-- column while the view still depends on it (2BP01). Drop the view here;
-- Task 3 recreates it (with city_id, plus the grants) as its first order of
-- business, so there's a brief window with no public view — acceptable
-- within one migration transaction, not acceptable to leave split across
-- separately-applied migrations.
drop view if exists public.contractor_profiles_public;

alter table public.contractor_profiles drop column city;
```

(Dropping `city` automatically drops the old `idx_contractor_city` index and any column-scoped grants that named it — Postgres cascades both.)

**Correction note (found during implementation):** the original version of this step didn't drop the view first and failed against the live database with `ERROR: cannot drop column city of table contractor_profiles because other objects depend on it (SQLSTATE 2BP01)` — `contractor_profiles_public` selects `city`. Supabase CLI runs a migration's statements as one implicit transaction, so the failed attempt rolled back cleanly (verified via `supabase migration list` afterward: `20260707100100` was not recorded as applied, and the `city` column was still present) — no partial state, safe to fix in place rather than needing a new migration. The corrected SQL above (with the `drop view` line added) is what actually shipped.

- [ ] **Step 2: Ask the user to apply it**

"Next migration ready: `20260707100100_contractor_profiles_city_id.sql`. Run `supabase db push` again?"

- [ ] **Step 3: Verify via script**

Create `/tmp/verify-city-fk.mjs`:

```js
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";

const env = Object.fromEntries(
  fs.readFileSync("/home/lap-68/Documents/gt-atul/melvin-build-connect-pro/.env", "utf8")
    .split("\n").filter((l) => l.includes("=") && !l.startsWith("#"))
    .map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, "")]; })
);
const url = env.VITE_SUPABASE_URL;
const key = env.VITE_SUPABASE_PUBLISHABLE_KEY;
const stamp = Date.now();

const anon = createClient(url, key, { auth: { persistSession: false } });
const authed = createClient(url, key, { auth: { persistSession: false } });

const { data: signUp, error: signUpErr } = await authed.auth.signUp({
  email: `city-fk-test-${stamp}@rahul-test-buildconnect.dev`,
  password: "TestPass123!",
});
if (signUpErr || !signUp.session) { console.log("signup failed:", signUpErr?.message ?? "no session"); process.exit(1); }

const slug = `city-fk-test-${stamp}`;
const { data: profile, error: insertErr } = await authed
  .from("contractor_profiles")
  .insert({ user_id: signUp.user.id, company_name: "City FK Test Co", slug })
  .select("id")
  .single();
if (insertErr) { console.log("profile insert failed:", insertErr.message); process.exit(1); }

const { error: badFk } = await authed
  .from("contractor_profiles")
  .update({ city_id: "00000000-0000-0000-0000-000000000000" })
  .eq("id", profile.id);
console.log("bogus city_id rejected:", badFk?.message); // expect a foreign key violation

const { data: city } = await anon.from("cities").select("id").eq("slug", "los-angeles").single();
const { error: goodFk } = await authed
  .from("contractor_profiles")
  .update({ city_id: city.id })
  .eq("id", profile.id);
console.log("real city_id accepted:", goodFk?.message ?? "ok");
```

Run: `bun run /tmp/verify-city-fk.mjs`
Expected: bogus FK rejected with a foreign-key-violation message, real FK accepted with no error.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260707100100_contractor_profiles_city_id.sql
git commit -m "Replace contractor_profiles free-text city with city_id FK"
```

---

### Task 3: Propagate `city_id` through the public view and column grants

**Files:**
- Create: `supabase/migrations/20260707100200_city_id_view_and_grants.sql`

**Interfaces:**
- Consumes: `city_id` from Task 2.
- Produces: `contractor_profiles_public` view exposing `city_id` (not `city`); `anon` and `authenticated` both have column-level SELECT on `city_id`.

- [ ] **Step 1: Write the migration**

```sql
grant select (city_id) on public.contractor_profiles to anon;
grant select (city_id) on public.contractor_profiles to authenticated;

drop view if exists public.contractor_profiles_public;

create view public.contractor_profiles_public
with (security_invoker = true) as
select
  id, user_id, slug, company_name, tagline, about,
  logo_url, cover_url, website, city_id, state, service_areas,
  year_founded, team_size, membership_tier, verification_status,
  insurance_verified, bonded, featured,
  linkedin, facebook, instagram,
  created_at, updated_at
from public.contractor_profiles;

grant select on public.contractor_profiles_public to anon, authenticated;
```

- [ ] **Step 2: Ask the user to apply it**

"Next migration ready: `20260707100200_city_id_view_and_grants.sql`. Run `supabase db push` again?"

- [ ] **Step 3: Verify via script**

Create `/tmp/verify-city-id-grants.mjs`:

```js
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";

const env = Object.fromEntries(
  fs.readFileSync("/home/lap-68/Documents/gt-atul/melvin-build-connect-pro/.env", "utf8")
    .split("\n").filter((l) => l.includes("=") && !l.startsWith("#"))
    .map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, "")]; })
);
const url = env.VITE_SUPABASE_URL;
const key = env.VITE_SUPABASE_PUBLISHABLE_KEY;
const stamp = Date.now();

const anon = createClient(url, key, { auth: { persistSession: false } });
const authed = createClient(url, key, { auth: { persistSession: false } });

const { data: signUp, error: signUpErr } = await authed.auth.signUp({
  email: `grants-test-${stamp}@rahul-test-buildconnect.dev`,
  password: "TestPass123!",
});
if (signUpErr || !signUp.session) { console.log("signup failed:", signUpErr?.message ?? "no session"); process.exit(1); }

const { data: pub, error: pubErr } = await anon.from("contractor_profiles_public").select("company_name, city_id").limit(3);
console.log("anon view read with city_id:", pub, pubErr?.message);

const { data: authedCityId, error: authedCityIdErr } = await authed.from("contractor_profiles").select("city_id").limit(1);
console.log("authenticated base-table city_id read:", authedCityId, authedCityIdErr?.message);

// sensitive columns must still be blocked — regression check against the earlier security fix
const { error: stillBlocked } = await authed.from("contractor_profiles").select("phone, email").neq("user_id", signUp.user.id);
console.log("phone/email still blocked for non-owner:", stillBlocked?.message);
```

Run: `bun run /tmp/verify-city-id-grants.mjs`
Expected: both `city_id` reads succeed with no error; the phone/email regression check still shows `permission denied for table contractor_profiles`.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260707100200_city_id_view_and_grants.sql
git commit -m "Expose city_id through contractor_profiles_public and column grants"
```

---

### Task 4: `search_contractors` RPC

**Files:**
- Create: `supabase/migrations/20260707100300_search_contractors_rpc.sql`

**Interfaces:**
- Consumes: `contractor_profiles_public` (Task 3), `contractor_trades(contractor_id, trade_id)` (existing).
- Produces: `public.search_contractors(p_trade_ids uuid[], p_city_id uuid, p_query text, p_sort text, p_page int, p_page_size int) returns table(..., total_count bigint)`, executable by `anon` and `authenticated`.

- [ ] **Step 1: Write the migration**

```sql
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
```

- [ ] **Step 2: Ask the user to apply it**

"Next migration ready: `20260707100300_search_contractors_rpc.sql`. Run `supabase db push` again?"

- [ ] **Step 3: Create a test admin account (script part 1)**

Ordering correctness (featured/verified boost) can't be tested with a plain anon-signup account, because the security-fixes trigger correctly blocks any non-admin from setting `verification_status`/`featured` — there is no way around that with the anon key, by design, and there is no admin account yet anywhere in the new project. Create `/tmp/setup-search-rpc-admin.mjs`:

```js
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";

const env = Object.fromEntries(
  fs.readFileSync("/home/lap-68/Documents/gt-atul/melvin-build-connect-pro/.env", "utf8")
    .split("\n").filter((l) => l.includes("=") && !l.startsWith("#"))
    .map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, "")]; })
);
const url = env.VITE_SUPABASE_URL;
const key = env.VITE_SUPABASE_PUBLISHABLE_KEY;

const ADMIN_EMAIL = "search-rpc-test-admin@rahul-test-buildconnect.dev";
const ADMIN_PASSWORD = "TestPass123!";

const client = createClient(url, key, { auth: { persistSession: false } });
const { data, error } = await client.auth.signUp({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
if (error || !data.session) { console.log("signup failed:", error?.message ?? "no session"); process.exit(1); }
console.log("created test user id:", data.user.id);
console.log("grant admin to this id, then continue to step 4");
```

Run: `bun run /tmp/setup-search-rpc-admin.mjs` and note the printed user id.

- [ ] **Step 4: Ask the user to grant admin (one-time manual step)**

Ask the user to run this once in the Supabase SQL editor (Studio), which connects as `postgres` directly — no JWT, so `auth.uid()` is null there and the trigger's non-admin check never fires:

```sql
insert into public.user_roles (user_id, role)
values ('<the user id printed in Step 3>', 'admin')
on conflict do nothing;
```

This creates a reusable admin test account (email `search-rpc-test-admin@rahul-test-buildconnect.dev`, password `TestPass123!`) — useful again for Week 1's verification-workflow admin panel, not just this test.

- [ ] **Step 5: Verify RPC correctness (script part 2)**

Create `/tmp/verify-search-rpc.mjs`:

```js
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";

const env = Object.fromEntries(
  fs.readFileSync("/home/lap-68/Documents/gt-atul/melvin-build-connect-pro/.env", "utf8")
    .split("\n").filter((l) => l.includes("=") && !l.startsWith("#"))
    .map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, "")]; })
);
const url = env.VITE_SUPABASE_URL;
const key = env.VITE_SUPABASE_PUBLISHABLE_KEY;
const stamp = Date.now();

const anon = createClient(url, key, { auth: { persistSession: false } });
const admin = createClient(url, key, { auth: { persistSession: false } });
const { error: signInErr } = await admin.auth.signInWithPassword({
  email: "search-rpc-test-admin@rahul-test-buildconnect.dev",
  password: "TestPass123!",
});
if (signInErr) { console.log("admin sign-in failed:", signInErr.message); process.exit(1); }

const { data: framing } = await anon.from("trades").select("id").eq("slug", "framing").single();
const { data: roofing } = await anon.from("trades").select("id").eq("slug", "roofing").single();
const { data: la } = await anon.from("cities").select("id").eq("slug", "los-angeles").single();

// Each contractor_profiles row needs its own distinct owner (user_id is UNIQUE),
// so each test profile below is created by its own throwaway signup, not the
// admin account — the admin's role is only to PROMOTE these other users' rows
// afterward (matching the real admin-review workflow), via the "Contractor
// admin all" RLS policy that already grants admin full read/write on any row.
async function makeContractorWithProfile(name, tradeId) {
  const email = `${name.toLowerCase().replace(/\s+/g, "-")}-${stamp}@rahul-test-buildconnect.dev`;
  const owner = createClient(url, key, { auth: { persistSession: false } });
  const { data: signUp, error: signUpErr } = await owner.auth.signUp({ email, password: "TestPass123!" });
  if (signUpErr || !signUp.session) { console.log(`signup for ${name} failed:`, signUpErr?.message ?? "no session"); return null; }

  const slug = `${name.toLowerCase().replace(/\s+/g, "-")}-${stamp}`;
  const { data: profile, error } = await owner
    .from("contractor_profiles")
    .insert({ user_id: signUp.user.id, company_name: name, slug, city_id: la.id })
    .select("id")
    .single();
  if (error) { console.log(`profile insert for ${name} failed:`, error.message); return null; }
  if (tradeId) await owner.from("contractor_trades").insert({ contractor_id: profile.id, trade_id: tradeId });
  return profile;
}

const plainProfile = await makeContractorWithProfile("Plain Test Co", framing.id);
const featuredProfile = await makeContractorWithProfile("Featured Verified Co", framing.id);
if (featuredProfile) {
  const { error: promoteErr } = await admin
    .from("contractor_profiles")
    .update({ verification_status: "verified", featured: true })
    .eq("id", featuredProfile.id);
  console.log("admin promotion:", promoteErr?.message ?? "ok");
}

const { data: page1, error } = await anon.rpc("search_contractors", { p_page: 1, p_page_size: 5 });
console.log("page 1, expect Featured Verified Co first among these two:", page1?.map((r) => `${r.company_name} (verified=${r.verification_status === "verified"}, featured=${r.featured})`), "total:", page1?.[0]?.total_count, error?.message);

const { data: byTrade } = await anon.rpc("search_contractors", { p_trade_ids: [framing.id, roofing.id] });
console.log("multi-trade match ids:", byTrade?.map((r) => r.id));
console.log("no duplicate ids:", new Set(byTrade?.map((r) => r.id)).size === (byTrade?.length ?? 0));

const { data: byName } = await anon.rpc("search_contractors", { p_query: "Featured" });
console.log("name search matches:", byName?.map((r) => r.company_name));

const { data: allPage1 } = await anon.rpc("search_contractors", { p_page: 1, p_page_size: 2 });
const { data: allPage2 } = await anon.rpc("search_contractors", { p_page: 2, p_page_size: 2 });
const overlap = (allPage1 ?? []).filter((a) => (allPage2 ?? []).some((b) => b.id === a.id));
console.log("no overlap between page 1 and page 2:", overlap.length === 0);
```

Run: `bun run /tmp/verify-search-rpc.mjs`
Expected: the featured+verified profile ranks first when present; multi-trade filter returns unique ids with no duplicates; name search returns only matching rows; page 1 and page 2 have zero overlapping ids.

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations/20260707100300_search_contractors_rpc.sql
git commit -m "Add search_contractors RPC for directory filtering/sort/pagination"
```

---

### Task 5: `contractors.tsx` — route, search schema, data layer

**Files:**
- Modify: `src/routes/contractors.tsx` (currently the disabled placeholder shown in full in the spec's Context section)

**Interfaces:**
- Consumes: `search_contractors` RPC (Task 4), `cities`/`trades` tables.
- Produces: `type ContractorSearchRow` (matches the RPC's return columns + `total_count`), `directorySearch` zod schema (`trades: string[]`, `city: string`, `q: string`, `sort: "relevant"|"newest"|"alphabetical"`, `page: number`) consumed by Tasks 6–8's filter/results components via `Route.useSearch()`.

- [ ] **Step 1: Write the route skeleton with data hooks**

```tsx
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

const directorySearch = z.object({
  trades: z.array(z.string()).catch([]),
  city: z.string().optional(),
  q: z.string().catch(""),
  sort: z.enum(["relevant", "newest", "alphabetical"]).catch("relevant"),
  page: z.number().int().min(1).catch(1),
});

export const Route = createFileRoute("/contractors")({
  validateSearch: directorySearch,
  head: () => ({
    meta: [
      { title: "Find Verified Contractors — BuildConnect USA" },
      {
        name: "description",
        content:
          "Search verified contractors, GCs, architects, and engineers by trade, city, and license status across America.",
      },
    ],
  }),
  component: DirectoryPage,
});

export type ContractorSearchRow = {
  id: string;
  user_id: string;
  slug: string;
  company_name: string;
  tagline: string | null;
  about: string | null;
  logo_url: string | null;
  cover_url: string | null;
  website: string | null;
  city_id: string | null;
  state: string | null;
  service_areas: string[] | null;
  year_founded: number | null;
  team_size: string | null;
  membership_tier: string;
  verification_status: string;
  insurance_verified: boolean;
  bonded: boolean;
  featured: boolean;
  linkedin: string | null;
  facebook: string | null;
  instagram: string | null;
  created_at: string;
  updated_at: string;
  total_count: number;
};

const PAGE_SIZE = 20;

function useCities() {
  return useQuery({
    queryKey: ["cities"],
    queryFn: async () => {
      const { data, error } = await supabase.from("cities").select("id, slug, name").order("sort_order");
      if (error) throw error;
      return data;
    },
    staleTime: 60 * 60 * 1000,
  });
}

function useTrades() {
  return useQuery({
    queryKey: ["trades"],
    queryFn: async () => {
      const { data, error } = await supabase.from("trades").select("id, slug, name").order("sort_order");
      if (error) throw error;
      return data;
    },
    staleTime: 60 * 60 * 1000,
  });
}

function useDirectorySearch(search: z.infer<typeof directorySearch>) {
  const { data: cities } = useCities();
  const { data: trades } = useTrades();

  return useQuery({
    queryKey: ["contractor-search", search, !!cities, !!trades],
    enabled: !!cities && !!trades,
    queryFn: async () => {
      const cityId = search.city ? cities!.find((c) => c.slug === search.city)?.id ?? null : null;
      const tradeIds = search.trades
        .map((slug) => trades!.find((t) => t.slug === slug)?.id)
        .filter((id): id is string => !!id);

      const { data, error } = await (supabase as any).rpc("search_contractors", {
        p_trade_ids: tradeIds.length ? tradeIds : null,
        p_city_id: cityId,
        p_query: search.q || null,
        p_sort: search.sort,
        p_page: search.page,
        p_page_size: PAGE_SIZE,
      });
      if (error) throw error;
      return (data ?? []) as ContractorSearchRow[];
    },
  });
}

function DirectoryPage() {
  const search = Route.useSearch();
  const { data: rows, isLoading, isError, refetch } = useDirectorySearch(search);
  const totalCount = rows?.[0]?.total_count ?? 0;

  return (
    <div className="container-app py-16">
      <h1 className="font-display text-4xl font-bold uppercase">Contractor directory</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        {totalCount > 0 ? `${totalCount} verified pros and counting.` : "Search verified pros by trade, city, and license."}
      </p>
      <div className="mt-10 flex items-center gap-3 border border-border bg-card p-4">
        <Search className="h-5 w-5 text-muted-foreground" />
        <span className="text-sm text-muted-foreground">
          {isLoading ? "Loading…" : isError ? "Failed to load." : `${rows?.length ?? 0} results on this page`}
        </span>
      </div>
    </div>
  );
}
```

This is deliberately a thin vertical slice — no filter UI or result cards yet (Tasks 6–8), just proving the data layer (search params → RPC call → typed rows) works end to end.

- [ ] **Step 2: Run the dev server and verify in the browser**

Run: `bun run dev`
Navigate to `http://localhost:8080/contractors` and to `http://localhost:8080/contractors?q=Hostile` (using test data from earlier tasks).
Expected: page renders "N results on this page" reflecting real data from the RPC (open browser dev tools Network tab, confirm a request to `.../rest/v1/rpc/search_contractors` fires with the right body and returns 200). No console errors.

- [ ] **Step 3: Type-check**

Run: `bunx tsc --noEmit`
Expected: no errors.

- [ ] **Step 4: Commit**

```bash
git add src/routes/contractors.tsx
git commit -m "Add directory search data layer (RPC-backed, URL-param-driven)"
```

---

### Task 6: Filter bar — trade multi-select, city combobox, name search, sort picker

**Files:**
- Modify: `src/routes/contractors.tsx`

**Interfaces:**
- Consumes: `directorySearch` schema, `useCities`/`useTrades` from Task 5.
- Produces: filter bar UI that updates the URL search params (consumed unchanged by Task 8's results grid and Task 9's mobile sheet, which just wrap this same JSX block differently).

- [ ] **Step 1: Add the filter bar component**

Add to `src/routes/contractors.tsx` (new imports at top: `useNavigate` from `@tanstack/react-router`, `Check, ChevronsUpDown` from `lucide-react`, `Popover, PopoverContent, PopoverTrigger` from `@/components/ui/popover`, `Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList` from `@/components/ui/command`, `Button` from `@/components/ui/button`, `Input` from `@/components/ui/input`, `Badge` from `@/components/ui/badge`, `cn` from `@/lib/utils`):

```tsx
function FilterBar({
  search,
  cities,
  trades,
}: {
  search: z.infer<typeof directorySearch>;
  cities: { id: string; slug: string; name: string }[];
  trades: { id: string; slug: string; name: string }[];
}) {
  const navigate = useNavigate({ from: Route.fullPath });
  const [cityOpen, setCityOpen] = useState(false);
  const [tradeOpen, setTradeOpen] = useState(false);
  const selectedCity = cities.find((c) => c.slug === search.city);

  function updateSearch(patch: Partial<z.infer<typeof directorySearch>>) {
    navigate({ search: (prev) => ({ ...prev, ...patch, page: 1 }) });
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Input
        placeholder="Company name"
        defaultValue={search.q}
        onChange={(e) => updateSearch({ q: e.target.value })}
        className="max-w-xs"
      />

      <Popover open={cityOpen} onOpenChange={setCityOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" role="combobox" aria-expanded={cityOpen} className="justify-between">
            {selectedCity ? selectedCity.name : "Any city"}
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-64 p-0">
          <Command>
            <CommandInput placeholder="Search city…" />
            <CommandList>
              <CommandEmpty>No city found.</CommandEmpty>
              <CommandGroup>
                <CommandItem onSelect={() => { updateSearch({ city: undefined }); setCityOpen(false); }}>
                  Any city
                </CommandItem>
                {cities.map((c) => (
                  <CommandItem
                    key={c.id}
                    value={c.name}
                    onSelect={() => { updateSearch({ city: c.slug }); setCityOpen(false); }}
                  >
                    <Check className={cn("mr-2 h-4 w-4", search.city === c.slug ? "opacity-100" : "opacity-0")} />
                    {c.name}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      <Popover open={tradeOpen} onOpenChange={setTradeOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" role="combobox" aria-expanded={tradeOpen} className="justify-between">
            {search.trades.length ? `${search.trades.length} trade${search.trades.length > 1 ? "s" : ""}` : "Any trade"}
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-64 p-0">
          <Command>
            <CommandInput placeholder="Search trade…" />
            <CommandList>
              <CommandEmpty>No trade found.</CommandEmpty>
              <CommandGroup>
                {trades.map((t) => {
                  const checked = search.trades.includes(t.slug);
                  return (
                    <CommandItem
                      key={t.id}
                      value={t.name}
                      onSelect={() =>
                        updateSearch({
                          trades: checked ? search.trades.filter((s) => s !== t.slug) : [...search.trades, t.slug],
                        })
                      }
                    >
                      <Check className={cn("mr-2 h-4 w-4", checked ? "opacity-100" : "opacity-0")} />
                      {t.name}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      <select
        className="h-9 border border-input bg-transparent px-3 text-sm"
        value={search.sort}
        onChange={(e) => updateSearch({ sort: e.target.value as typeof search.sort })}
      >
        <option value="relevant">Most relevant</option>
        <option value="newest">Newest</option>
        <option value="alphabetical">Alphabetical</option>
      </select>

      {search.trades.map((slug) => {
        const t = trades.find((tr) => tr.slug === slug);
        if (!t) return null;
        return (
          <Badge key={slug} variant="outline" className="gap-1">
            {t.name}
            <button onClick={() => updateSearch({ trades: search.trades.filter((s) => s !== slug) })}>×</button>
          </Badge>
        );
      })}
    </div>
  );
}
```

Add `import { useState } from "react";` to the top of the file. `DirectoryPage` needs its own copy of `cities`/`trades` to pass to both the query and the new `FilterBar`, so `useDirectorySearch` changes from calling `useCities()`/`useTrades()` internally to receiving them as parameters. Replace the existing `useDirectorySearch` function and `DirectoryPage` component entirely with:

```tsx
function useDirectorySearch(
  search: z.infer<typeof directorySearch>,
  cities: { id: string; slug: string }[] | undefined,
  trades: { id: string; slug: string }[] | undefined,
) {
  return useQuery({
    queryKey: ["contractor-search", search, !!cities, !!trades],
    enabled: !!cities && !!trades,
    queryFn: async () => {
      const cityId = search.city ? cities!.find((c) => c.slug === search.city)?.id ?? null : null;
      const tradeIds = search.trades
        .map((slug) => trades!.find((t) => t.slug === slug)?.id)
        .filter((id): id is string => !!id);

      const { data, error } = await (supabase as any).rpc("search_contractors", {
        p_trade_ids: tradeIds.length ? tradeIds : null,
        p_city_id: cityId,
        p_query: search.q || null,
        p_sort: search.sort,
        p_page: search.page,
        p_page_size: PAGE_SIZE,
      });
      if (error) throw error;
      return (data ?? []) as ContractorSearchRow[];
    },
  });
}

function DirectoryPage() {
  const search = Route.useSearch();
  const { data: cities } = useCities();
  const { data: trades } = useTrades();
  const { data: rows, isLoading, isError, refetch } = useDirectorySearch(search, cities, trades);
  const totalCount = rows?.[0]?.total_count ?? 0;

  return (
    <div className="container-app py-16">
      <h1 className="font-display text-4xl font-bold uppercase">Contractor directory</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        {totalCount > 0 ? `${totalCount} verified pros and counting.` : "Search verified pros by trade, city, and license."}
      </p>
      <div className="mt-6">
        <FilterBar search={search} cities={cities ?? []} trades={trades ?? []} />
      </div>
      <div className="mt-10 flex items-center gap-3 border border-border bg-card p-4">
        <Search className="h-5 w-5 text-muted-foreground" />
        <span className="text-sm text-muted-foreground">
          {isLoading ? "Loading…" : isError ? "Failed to load." : `${rows?.length ?? 0} results on this page`}
        </span>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Run the dev server and verify in the browser**

Run: `bun run dev`
Navigate to `/contractors`. Type in the name search box, pick a city, select two trades, change sort — after each interaction, confirm the URL updates (e.g. `?city=los-angeles&trades=framing,roofing&sort=newest`) and the "N results" count changes accordingly. Refresh the page with filters in the URL and confirm they're restored into the filter bar (city/trade selections show as selected, not reset).

- [ ] **Step 3: Type-check**

Run: `bunx tsc --noEmit`
Expected: no errors.

- [ ] **Step 4: Commit**

```bash
git add src/routes/contractors.tsx
git commit -m "Add directory filter bar (trade multi-select, city combobox, search, sort)"
```

---

### Task 7: Comma-separated `trades` URL param (fixes JSON-array serialization)

**Files:**
- Modify: `src/routes/contractors.tsx`

**Interfaces:**
- Changes `directorySearch.trades` from `z.array(z.string())` to `z.string()` — a comma-joined string, not an array. Every place that reads/writes `search.trades` as an array now derives it locally via `.split(",")` / rebuilds it via `.join(",")`.

**Why this task exists:** Task 5 defined `trades: z.array(z.string()).catch([])`. TanStack Router's default search serializer JSON-encodes non-primitive values, so the URL renders as `?trades=%5B%22framing%22%5D` instead of the human-readable `?trades=framing,roofing` the design spec calls for (`docs/specs/2026-07-06-directory-search-design.md`: "shareable/bookmarkable... doubles as the foundation for the SEO city/trade pages"). Found during Task 6's review. Storing `trades` as a plain string sidesteps the array-serialization problem entirely, with no router-level configuration changes (smaller blast radius than a custom `stringifySearch`/`parseSearch`).

- [ ] **Step 1: Change the schema**

Find this in `contractors.tsx`:

```tsx
const directorySearch = z.object({
  trades: z.array(z.string()).catch([]),
  city: z.string().optional(),
  q: z.string().catch(""),
  sort: z.enum(["relevant", "newest", "alphabetical"]).catch("relevant"),
  page: z.number().int().min(1).catch(1),
});
```

Replace it with:

```tsx
const directorySearch = z.object({
  trades: z.string().catch(""),
  city: z.string().optional(),
  q: z.string().catch(""),
  sort: z.enum(["relevant", "newest", "alphabetical"]).catch("relevant"),
  page: z.number().int().min(1).catch(1),
});
```

- [ ] **Step 2: Update `FilterBar` to derive the array locally**

Find this at the top of `FilterBar`'s body (right after the `selectedCity` line):

```tsx
  const selectedCity = cities.find((c) => c.slug === search.city);

  function updateSearch(patch: Partial<z.infer<typeof directorySearch>>) {
    navigate({ search: (prev) => ({ ...prev, ...patch, page: 1 }) });
  }
```

Replace it with:

```tsx
  const selectedCity = cities.find((c) => c.slug === search.city);
  const selectedTrades = search.trades ? search.trades.split(",") : [];

  function updateSearch(patch: Partial<z.infer<typeof directorySearch>>) {
    navigate({ search: (prev) => ({ ...prev, ...patch, page: 1 }) });
  }
```

Find the trade-count button label:

```tsx
            {search.trades.length ? `${search.trades.length} trade${search.trades.length > 1 ? "s" : ""}` : "Any trade"}
```

Replace it with:

```tsx
            {selectedTrades.length ? `${selectedTrades.length} trade${selectedTrades.length > 1 ? "s" : ""}` : "Any trade"}
```

Find the trade `CommandItem` mapping:

```tsx
                {trades.map((t) => {
                  const checked = search.trades.includes(t.slug);
                  return (
                    <CommandItem
                      key={t.id}
                      value={t.name}
                      onSelect={() =>
                        updateSearch({
                          trades: checked ? search.trades.filter((s) => s !== t.slug) : [...search.trades, t.slug],
                        })
                      }
                    >
                      <Check className={cn("mr-2 h-4 w-4", checked ? "opacity-100" : "opacity-0")} />
                      {t.name}
                    </CommandItem>
                  );
                })}
```

Replace it with:

```tsx
                {trades.map((t) => {
                  const checked = selectedTrades.includes(t.slug);
                  return (
                    <CommandItem
                      key={t.id}
                      value={t.name}
                      onSelect={() =>
                        updateSearch({
                          trades: (checked
                            ? selectedTrades.filter((s) => s !== t.slug)
                            : [...selectedTrades, t.slug]
                          ).join(","),
                        })
                      }
                    >
                      <Check className={cn("mr-2 h-4 w-4", checked ? "opacity-100" : "opacity-0")} />
                      {t.name}
                    </CommandItem>
                  );
                })}
```

Find the selected-trade badges:

```tsx
      {search.trades.map((slug) => {
        const t = trades.find((tr) => tr.slug === slug);
        if (!t) return null;
        return (
          <Badge key={slug} variant="outline" className="gap-1">
            {t.name}
            <button onClick={() => updateSearch({ trades: search.trades.filter((s) => s !== slug) })}>×</button>
          </Badge>
        );
      })}
```

Replace it with:

```tsx
      {selectedTrades.map((slug) => {
        const t = trades.find((tr) => tr.slug === slug);
        if (!t) return null;
        return (
          <Badge key={slug} variant="outline" className="gap-1">
            {t.name}
            <button onClick={() => updateSearch({ trades: selectedTrades.filter((s) => s !== slug).join(",") })}>×</button>
          </Badge>
        );
      })}
```

- [ ] **Step 3: Update `useDirectorySearch` to derive the array locally**

Find this in `useDirectorySearch`'s `queryFn`:

```tsx
      const cityId = search.city ? cities!.find((c) => c.slug === search.city)?.id ?? null : null;
      const tradeIds = search.trades
        .map((slug) => trades!.find((t) => t.slug === slug)?.id)
        .filter((id): id is string => !!id);
```

Replace it with:

```tsx
      const cityId = search.city ? cities!.find((c) => c.slug === search.city)?.id ?? null : null;
      const selectedTrades = search.trades ? search.trades.split(",") : [];
      const tradeIds = selectedTrades
        .map((slug) => trades!.find((t) => t.slug === slug)?.id)
        .filter((id): id is string => !!id);
```

- [ ] **Step 4: Run the dev server and verify in the browser**

Run: `bun run dev`. Navigate to `/contractors`, select two trades, and confirm the URL now reads `?trades=framing,roofing` (comma-separated, human-readable — not URL-encoded JSON). Confirm removing a trade (via the popover checkbox or the badge's × button) updates the URL correctly, and that refreshing the page with `?trades=framing,roofing` already in the URL restores both trades as selected in the filter bar. Confirm the results count still changes correctly when trades are selected (the RPC call still receives the right trade ids).

- [ ] **Step 5: Type-check**

Run: `bunx tsc --noEmit`
Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add src/routes/contractors.tsx
git commit -m "Serialize trades filter as a comma-separated URL param, not JSON"
```

---

### Task 8: Results grid, pagination, loading/empty/error states

**Files:**
- Modify: `src/routes/contractors.tsx`

**Interfaces:**
- Consumes: `ContractorSearchRow[]` from Task 5's query, `PAGE_SIZE` constant.

- [ ] **Step 1: Add the results grid, card, and pagination**

Add imports: `Link` from `@tanstack/react-router`, `BadgeCheck` from `lucide-react`, `Skeleton` from `@/components/ui/skeleton`, `Card` from `@/components/ui/card`, `Pagination, PaginationContent, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious` from `@/components/ui/pagination`.

```tsx
function ContractorCard({ row, cityName }: { row: ContractorSearchRow; cityName?: string }) {
  return (
    <Link to="/contractor/$slug" params={{ slug: row.slug }}>
      <Card className="p-5 transition-shadow hover:shadow-md">
        <div className="flex items-center gap-3">
          <div className="h-12 w-12 shrink-0 border border-border bg-muted">
            {row.logo_url ? (
              <img src={row.logo_url} alt={row.company_name} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-lg font-bold text-gold">
                {row.company_name.charAt(0)}
              </div>
            )}
          </div>
          <div>
            <div className="flex items-center gap-1">
              <span className="font-display font-bold">{row.company_name}</span>
              {row.verification_status === "verified" && <BadgeCheck className="h-4 w-4 text-gold" />}
            </div>
            {cityName && <span className="text-xs text-muted-foreground">{cityName}, {row.state}</span>}
          </div>
        </div>
        {row.tagline && <p className="mt-3 text-sm text-muted-foreground">{row.tagline}</p>}
      </Card>
    </Link>
  );
}

function ResultsGrid({
  rows,
  isLoading,
  isError,
  onRetry,
  cities,
}: {
  rows: ContractorSearchRow[] | undefined;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  cities: { id: string; name: string }[];
}) {
  if (isLoading) {
    return (
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-28" />
        ))}
      </div>
    );
  }
  if (isError) {
    return (
      <div className="mt-8 border border-border bg-card p-8 text-center">
        <p className="text-sm text-destructive">Couldn't load contractors.</p>
        <Button variant="outline" className="mt-3" onClick={onRetry}>Retry</Button>
      </div>
    );
  }
  if (!rows || rows.length === 0) {
    return (
      <div className="mt-8 border border-border bg-card p-8 text-center text-muted-foreground">
        No contractors match your filters.
      </div>
    );
  }
  return (
    <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map((row) => (
        <ContractorCard key={row.id} row={row} cityName={cities.find((c) => c.id === row.city_id)?.name} />
      ))}
    </div>
  );
}

function DirectoryPagination({ page, totalCount }: { page: number; totalCount: number }) {
  const navigate = useNavigate({ from: Route.fullPath });
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  if (totalPages <= 1) return null;
  return (
    <Pagination className="mt-8">
      <PaginationContent>
        <PaginationItem>
          <PaginationPrevious
            href="#"
            onClick={(e) => { e.preventDefault(); if (page > 1) navigate({ search: (p) => ({ ...p, page: page - 1 }) }); }}
          />
        </PaginationItem>
        {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
          <PaginationItem key={p}>
            <PaginationLink
              href="#"
              isActive={p === page}
              onClick={(e) => { e.preventDefault(); navigate({ search: (prev) => ({ ...prev, page: p }) }); }}
            >
              {p}
            </PaginationLink>
          </PaginationItem>
        ))}
        <PaginationItem>
          <PaginationNext
            href="#"
            onClick={(e) => { e.preventDefault(); if (page < totalPages) navigate({ search: (p) => ({ ...p, page: page + 1 }) }); }}
          />
        </PaginationItem>
      </PaginationContent>
    </Pagination>
  );
}
```

Replace `DirectoryPage`'s placeholder result-count `<div>` with `<ResultsGrid rows={rows} isLoading={isLoading} isError={isError} onRetry={refetch} cities={cities ?? []} />` followed by `<DirectoryPagination page={search.page} totalCount={totalCount} />`.

- [ ] **Step 2: Run the dev server and verify in the browser**

Run: `bun run dev`
Navigate to `/contractors`: confirm skeleton cards show briefly, then real cards render (logo/initial, company name, verified badge where applicable, city). Set a filter that matches nothing (e.g. an obscure city + a trade no test contractor has) and confirm the empty state renders. Click page 2 (if enough test data exists) and confirm different results load with the URL's `page` param updating and no duplicate cards vs. page 1.

- [ ] **Step 3: Type-check**

Run: `bunx tsc --noEmit`
Expected: no errors.

- [ ] **Step 4: Commit**

```bash
git add src/routes/contractors.tsx
git commit -m "Add directory results grid, pagination, loading/empty/error states"
```

---

### Task 9: Mobile filter sheet

**Files:**
- Modify: `src/routes/contractors.tsx`

**Interfaces:**
- Consumes: `FilterBar` from Task 6 (reused unchanged inside the sheet).

- [ ] **Step 1: Wrap the filter bar in a responsive sheet on small screens**

Add imports: `SlidersHorizontal` from `lucide-react`, `Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger` from `@/components/ui/sheet`.

```tsx
function ResponsiveFilters(props: React.ComponentProps<typeof FilterBar>) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="hidden md:block">
        <FilterBar {...props} />
      </div>
      <div className="md:hidden">
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>
            <Button variant="outline"><SlidersHorizontal className="mr-2 h-4 w-4" />Filters</Button>
          </SheetTrigger>
          <SheetContent side="bottom" className="max-h-[80vh] overflow-y-auto">
            <SheetHeader>
              <SheetTitle>Filters</SheetTitle>
            </SheetHeader>
            <div className="mt-4">
              <FilterBar {...props} />
            </div>
          </SheetContent>
        </Sheet>
      </div>
    </>
  );
}
```

Replace the direct `<FilterBar ... />` usage in `DirectoryPage` with `<ResponsiveFilters search={search} cities={cities ?? []} trades={trades ?? []} />`.

- [ ] **Step 2: Run the dev server and verify in the browser**

Run: `bun run dev`. Resize the browser to a mobile width (or use dev tools device toolbar). Confirm the desktop filter bar is hidden and a "Filters" button opens a bottom sheet containing the same working filters; changing a filter inside the sheet updates results the same way as desktop.

- [ ] **Step 3: Type-check**

Run: `bunx tsc --noEmit`
Expected: no errors.

- [ ] **Step 4: Commit**

```bash
git add src/routes/contractors.tsx
git commit -m "Add mobile filter sheet for directory page"
```

---

### Task 10: `dashboard.tsx` — city input becomes a combobox against `cities`

**Files:**
- Modify: `src/routes/_authenticated/dashboard.tsx:55-105` (form state + effect), `:126-148` (`handleSave` payload), `:260-261` (the city field)

**Interfaces:**
- Consumes: `cities` table (Task 1), writes `city_id` instead of `city` in the save payload (Task 2 dropped the old column).

- [ ] **Step 1: Update form state, load effect, and save payload**

In the `form` state object (`dashboard.tsx:62`), replace `city: "",` with `city_id: "" as string,`. In the `useEffect` that populates the form from `profile` (`dashboard.tsx:88`), replace `city: profile.city ?? "",` with `city_id: profile.city_id ?? "",`. In `handleSave`'s `payload` object (`dashboard.tsx:139`), replace `city: form.city || null,` with `city_id: form.city_id || null,`.

Add a `useQuery` for the cities list near the existing `trades` query:

```tsx
const { data: cities } = useQuery({
  queryKey: ["cities"],
  queryFn: async () => {
    const { data, error } = await supabase.from("cities").select("id, slug, name").order("sort_order");
    if (error) throw error;
    return data;
  },
});
```

- [ ] **Step 2: Replace the city text input with a combobox**

Add these imports to the top of `dashboard.tsx`: `Check, ChevronsUpDown` from `lucide-react`, `Popover, PopoverContent, PopoverTrigger` from `@/components/ui/popover`, `Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList` from `@/components/ui/command`, `cn` from `@/lib/utils`. Add `const [cityOpen, setCityOpen] = useState(false);` alongside the existing `useState` calls (`useState` is already imported in this file).

Find this block at `dashboard.tsx:260-261`:

```tsx
              <Label>City</Label>
              <Input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
```

Replace it with:

```tsx
              <Label>City</Label>
              <Popover open={cityOpen} onOpenChange={setCityOpen}>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    role="combobox"
                    aria-expanded={cityOpen}
                    className="w-full justify-between font-normal"
                  >
                    {cities?.find((c) => c.id === form.city_id)?.name ?? "Select a city"}
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-64 p-0">
                  <Command>
                    <CommandInput placeholder="Search city…" />
                    <CommandList>
                      <CommandEmpty>No city found.</CommandEmpty>
                      <CommandGroup>
                        {(cities ?? []).map((c) => (
                          <CommandItem
                            key={c.id}
                            value={c.name}
                            onSelect={() => { setForm({ ...form, city_id: c.id }); setCityOpen(false); }}
                          >
                            <Check className={cn("mr-2 h-4 w-4", form.city_id === c.id ? "opacity-100" : "opacity-0")} />
                            {c.name}
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
```

- [ ] **Step 3: Run the dev server and verify in the browser**

Run: `bun run dev`, sign in as a test contractor, go to `/dashboard`. Confirm the city field now shows a searchable combobox, selecting a city and saving persists it (reload the page, confirm the selection is restored), and the profile's public page (`/contractor/$slug`) still renders without crashing.

- [ ] **Step 4: Type-check**

Run: `bunx tsc --noEmit`
Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add src/routes/_authenticated/dashboard.tsx
git commit -m "Change dashboard city field to a combobox against the cities table"
```

---

### Task 11: `contractor.$slug.tsx` — resolve `city_id` to a display name

**Files:**
- Modify: `src/routes/contractor.$slug.tsx`

**Interfaces:**
- Consumes: `cities` table.

- [ ] **Step 1: Fetch the city name and use it in place of `c.city`**

Add this inside `ContractorPage`, alongside its existing `useSuspenseQuery`/`useAuth` calls:

```tsx
const { data: cities } = useQuery({
  queryKey: ["cities"],
  queryFn: async () => {
    const { data, error } = await supabase.from("cities").select("id, name");
    if (error) throw error;
    return data;
  },
});
const cityName = cities?.find((city) => city.id === c.city_id)?.name;
```

Find this at `contractor.$slug.tsx:91-92`:

```tsx
                {(c.city || c.state) && (
                  <span className="flex items-center gap-1"><MapPin className="h-4 w-4" />{[c.city, c.state].filter(Boolean).join(", ")}</span>
```

Replace it with:

```tsx
                {(cityName || c.state) && (
                  <span className="flex items-center gap-1"><MapPin className="h-4 w-4" />{[cityName, c.state].filter(Boolean).join(", ")}</span>
```

`useQuery` is not currently imported in this file. Change line 2 from:

```tsx
import { useSuspenseQuery, queryOptions } from "@tanstack/react-query";
```

to:

```tsx
import { useSuspenseQuery, useQuery, queryOptions } from "@tanstack/react-query";
```

- [ ] **Step 2: Run the dev server and verify in the browser**

Run: `bun run dev`, visit a test contractor's public profile page (e.g. `/contractor/hostile-a-<stamp>` from earlier test data, after giving it a `city_id` via the dashboard or a script). Confirm the city name renders correctly instead of blank or a raw UUID.

- [ ] **Step 3: Type-check**

Run: `bunx tsc --noEmit`
Expected: no errors.

- [ ] **Step 4: Commit**

```bash
git add "src/routes/contractor.\$slug.tsx"
git commit -m "Resolve city_id to a display name on the public profile page"
```

---

### Task 12: Full end-to-end verification and cleanup

**Files:** none (verification only)

- [ ] **Step 1: Run the full build**

```bash
bunx tsc --noEmit
bun run build
```
Expected: both succeed with no errors.

- [ ] **Step 2: Browser click-through as signed-out**

`bun run dev`, visit `/contractors` signed out: filters work, cards link to real profile pages, pagination works, mobile sheet works.

- [ ] **Step 3: Browser click-through as signed-in**

Sign in as a test contractor, repeat the same click-through, and additionally verify `/dashboard`'s city combobox and `/contractor/$slug`'s city display both still work (Tasks 9–10 regressions).

- [ ] **Step 4: Update `TODO.md`**

In `/home/lap-68/Documents/gt-atul/melvin-build-connect-pro/TODO.md`, remove this line from the "Todo — Week 1" section:

```
- [ ] Directory + search (California cities): filters by trade/city, verified-first ranking
```

and add this line to the "Done" section (with the actual completion date in place of `YYYY-MM-DD`):

```
- [x] **Directory + search** — trade multi-select, normalized city filter, company-name search, featured-verified-first sort, numbered pagination. (YYYY-MM-DD, `docs/superpowers/plans/2026-07-06-directory-search.md`)
```

- [ ] **Step 5: Commit**

```bash
git add TODO.md
git commit -m "Mark directory + search done in TODO.md"
```
