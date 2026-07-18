# Project Feed — Saves — Design Spec

**Branch:** `feature/project-feed-saves` (base: `master`)

## Problem

Sub-project 4 of 4, the final piece of the Project Feed series (core browsing, likes, and comments already shipped and merged to master). Users should be able to save a project shown in `/feed` to view later.

## Goal

A private, per-user save toggle on each feed card, plus a page to view your currently-saved projects. Unlike likes, a save has no visible count — it's a personal "read later" action, not a public signal.

## Non-Goals

- No save count visible to anyone, including the saver — private-only, confirmed with the user (matches the Instagram/Pocket "bookmark" mental model, not the Yelp/Houzz "like" mental model).
- No notes, collections, or folders on saves — a flat saved-projects list only.
- No pagination on the saved-projects list — YAGNI. Unlike the public feed (which grows across every contractor's projects), one person's saved list is bounded by how much they personally save; matches Reviews' "no pagination in V1, revisit if it ever matters" precedent.
- No saves on the contractor profile page's own Projects section (`ContractorProjectsSection`) — feed-only for this sub-project, same precedent as likes/comments.
- No optimistic UI — same convention as every other write action in this feature: disable while the RPC round-trips, then update from the real response.

## Design

### 1. New table: `project_saves`

Zero direct grants — RPC-only, **with the explicit revoke from day one** (see "Lesson applied" below):

```sql
create table public.project_saves (
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (project_id, user_id)
);

alter table public.project_saves enable row level security;
revoke all on public.project_saves from anon, authenticated;
```

**Lesson applied from this session's grant-lockdown finding:** `project_likes` and `project_comments` originally shipped with only a comment claiming "zero direct grants," never an actual `revoke` — Supabase auto-grants `anon`/`authenticated` on new public-schema tables by default, so both tables silently carried a live grant until a follow-up migration fixed it. `project_saves` includes the explicit `revoke all ... from anon, authenticated` in its original migration, matching `reviews`' correct original pattern, so there's no gap to retrofit here.

Composite PK (`project_id`, `user_id`) naturally prevents saving the same project twice — same shape as `project_likes`, not `project_comments` (a save is a toggle, not an append-only thread).

### 2. New RPC: `toggle_project_save`

Identical shape to `toggle_project_like`:

```sql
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
```

Not granted to `anon` — same double-guard as every other write RPC in this feature (grant-layer AND explicit null check).

### 3. Extend `get_project_feed`'s return shape

`project_feed_item` gains one more attribute:

```sql
alter type public.project_feed_item add attribute saved_by_me boolean;
```

`get_project_feed()`'s function body (unchanged signature, `create or replace`) adds one new select-list expression:

```sql
    exists (select 1 from public.project_saves ps where ps.project_id = p.id and ps.user_id = auth.uid()) as saved_by_me,
```

No `save_count` — per the Non-Goals, saves are private. A signed-out caller gets `false` naturally (`auth.uid()` is null).

### 4. New RPC: `get_saved_projects`

```sql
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
```

Reuses `project_feed_item` — same card data as the main feed (photos, likes, comments, saved_by_me), so the frontend can render both lists with the same component. `saved_by_me` is hardcoded `true` in the select list (every row returned by this RPC is, by construction, a project the caller has saved) rather than a redundant `exists(...)` subquery. Ordered by *when saved* (`ps.created_at desc`, most recently saved first) — not the project's own `created_at`, which stays in the result purely for display ("posted 3 days ago"). `authenticated`-only: this is inherently the caller's own private list; there's no scenario where `anon` needs to call it.

### 5. Frontend: extract `ProjectFeedCard`

New file `src/components/project-feed-card.tsx`. Everything currently inline per-card in `feed.tsx` — photo grid, like button, comment thread (expand/load/post/delete), and the new save toggle — moves into this component. Props:

```tsx
interface ProjectFeedCardProps {
  item: FeedItem; // FeedItem interface, defined once and shared (see below)
  user: { id: string } | null;
  authLoading: boolean;
  isAdmin: boolean;
  onItemChange: (updated: FeedItem) => void;
}
```

`FeedItem` (currently defined inline in `feed.tsx`) moves to `src/components/project-feed-card.tsx` as well and is exported from there, so both `feed.tsx` and the new saved-projects page import the same type instead of redefining it:

```tsx
export interface FeedItem {
  id: string;
  title: string;
  description: string | null;
  created_at: string;
  photos: { id: string; photo_url: string; created_at: string }[];
  contractor_id: string;
  company_name: string;
  logo_url: string | null;
  slug: string;
  like_count: number;
  liked_by_me: boolean;
  comment_count: number;
  saved_by_me: boolean;
}
```

The comment-thread's local state (expanded/loading/cached comments/composer text/posting/deleting ids) moves from `feed.tsx`'s parent-level `Record<string, ...>`/`Set<string>` maps into `ProjectFeedCard`'s own `useState` calls — each card manages its own thread state independently, since it was always logically per-card, never shared across cards. The like and save toggles call their RPCs and then call `onItemChange({ ...item, ...changed fields })` so the parent list stays in sync; the comment count similarly updates via `onItemChange` after posting/deleting (the comment list itself stays local to the card, same as today).

`feed.tsx` becomes: fetch logic (initial load + infinite scroll, unchanged) + `items.map((item) => <ProjectFeedCard item={item} ... onItemChange={(updated) => setItems(prev => prev.map(i => i.id === updated.id ? updated : i))} />)`.

### 6. New page: `src/routes/_authenticated/dashboard/saved.tsx`

```tsx
function SavedProjects() {
  const { user, loading: authLoading } = useAuth();
  const { isAdmin } = useIsAdmin();
  const [items, setItems] = useState<FeedItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (supabase as any).rpc("get_saved_projects").then(({ data, error }) => {
      if (!error) setItems((data ?? []) as FeedItem[]);
      setLoading(false);
    });
  }, []);

  function handleItemChange(updated: FeedItem) {
    if (!updated.saved_by_me) {
      setItems((prev) => prev.filter((i) => i.id !== updated.id));
    } else {
      setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
    }
  }

  // renders items.map(item => <ProjectFeedCard item={item} user={user} authLoading={authLoading} isAdmin={isAdmin} onItemChange={handleItemChange} />)
  // with a "You haven't saved any projects yet." empty state and a loading spinner, matching feed.tsx's existing conventions
}
```

This is the one place `onItemChange` behaves differently from `feed.tsx`: unsaving here removes the card from the list entirely (this page's whole purpose is "projects you currently have saved"), where on `/feed` the card stays visible either way.

Added as a 5th tab in the existing dashboard sub-nav (`src/routes/_authenticated/dashboard/route.tsx`'s `SUB_NAV_LINKS` array): `{ to: "/dashboard/saved", label: "Saved" }`.

## Testing

Hostile-client checks:
- `toggle_project_save` rejected with no session; accepted for a real signed-in user.
- `get_saved_projects` rejected with no session (it's `authenticated`-only, unlike the ungated `get_project_feed`).
- Direct `SELECT`/`INSERT`/`UPDATE`/`DELETE` on `public.project_saves` from `anon`/`authenticated` all rejected (explicit revoke, not just RLS-default-deny — confirm this one actually has the grant absent from the start, not just blocked by RLS).

Real-browser checks (matching this project's established pattern):
1. Visit `/feed` signed out. Confirm no save toggle is clickable (sign-in prompt instead), same gating as like/comment.
2. Sign in. Save a project. Confirm the icon fills in immediately, no reload.
3. Visit `/dashboard/saved`. Confirm the saved project appears.
4. Unsave it from `/dashboard/saved` directly. Confirm it disappears from that page's list.
5. Reload `/feed`. Confirm that same project's save icon is now empty (state genuinely round-tripped through the server, not stale).
6. Save 2-3 different projects from `/feed`, confirm all appear on `/dashboard/saved`, most-recently-saved first.
7. Sign in as a second account. Confirm their saved list is independent (empty, or whatever they've separately saved) — not shared with the first account's.
8. Regression: confirm likes, comments, infinite scroll, and contractor-link navigation are all unaffected by the `ProjectFeedCard` extraction — this refactor touches the most code in this sub-project, so this check matters more than usual.

## Global Constraints

- `toggle_project_save`/`get_saved_projects` must reject a signed-out caller server-side, not just hide the UI client-side.
- `project_saves` must have an explicit `revoke all ... from anon, authenticated` in its original migration — not deferred to a follow-up fix.
- No save count exposed anywhere — private-only.
- No changes to `get_projects_for_contractor()` or `ContractorProjectsSection` — feed-only for this sub-project.
- The `ProjectFeedCard` extraction must not change `feed.tsx`'s existing behavior (infinite scroll, pagination, likes, comments) — this is a refactor, not a rewrite; the regression check in Testing point 8 is the gate for this.
