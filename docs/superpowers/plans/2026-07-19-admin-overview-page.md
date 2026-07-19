# Admin Overview Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a bare `/admin` landing page showing directory health counts, with the pending-verification queue front and center, plus a small admin sub-nav now that there are two real admin pages.

**Architecture:** One new read-only aggregate RPC (`admin_get_overview_stats`), one new route (`src/routes/admin/index.tsx`), and a small addition to the existing admin layout (`src/routes/admin/route.tsx`) mirroring the dashboard's already-established sub-nav pattern.

**Tech Stack:** Supabase Postgres (SQL migration, `plpgsql`, `SECURITY DEFINER`), React 19 + TanStack Router, `@supabase/supabase-js` via `(supabase as any).rpc(...)`.

**Spec:** `docs/specs/2026-07-19-admin-overview-page.md` (approved, no changes requested).

## Global Constraints

- `admin_get_overview_stats` must reject a non-admin caller server-side (in the RPC body), not just rely on the frontend not showing the page to non-admins.
- No changes to any existing table's grants — this is a read-only aggregate RPC over existing data.
- No changes to `/admin/verification`'s own page logic — only the shared layout (`admin/route.tsx`) gains the sub-nav.
- **Never run `supabase db push` yourself, under any circumstance.** This project's database migrations are applied only by a human.

---

## Task 1: Migration — `admin_get_overview_stats` RPC

**Files:**
- Create: `supabase/migrations/20260719100000_admin_overview_stats.sql`

**Interfaces:**
- Produces: `public.admin_get_overview_stats() returns table (pending_verification_count bigint, unverified_count bigint, verified_count bigint, rejected_count bigint, free_tier_count bigint, pro_tier_count bigint, elite_tier_count bigint, total_reviews bigint, total_projects bigint)`.
- Consumes: `public.contractor_profiles` (`verification_status`, `membership_tier` columns), `public.reviews`, `public.projects`, `public.has_role(uuid, text)` — all already exist, unmodified.

This is a database-only task. **You must never run `supabase db push` or connect to any live database.** Verify your SQL by careful reading and by direct comparison against `supabase/migrations/20260707140200_admin_read_rpcs.sql` (`admin_list_verification_queue`/`admin_get_verification_detail` — the precedent for the `has_role`-check-in-body + `authenticated`-only-grant pattern this new RPC must follow).

- [ ] **Step 1: Write the migration file**

Create `supabase/migrations/20260719100000_admin_overview_stats.sql` with exactly this content:

```sql
-- Admin overview page. See docs/specs/2026-07-19-admin-overview-page.md.

create or replace function public.admin_get_overview_stats()
returns table (
  pending_verification_count bigint,
  unverified_count bigint,
  verified_count bigint,
  rejected_count bigint,
  free_tier_count bigint,
  pro_tier_count bigint,
  elite_tier_count bigint,
  total_reviews bigint,
  total_projects bigint
)
language plpgsql security definer set search_path=public stable as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'only an admin can view overview stats';
  end if;

  return query
  select
    (select count(*) from public.contractor_profiles where verification_status = 'pending'),
    (select count(*) from public.contractor_profiles where verification_status = 'unverified'),
    (select count(*) from public.contractor_profiles where verification_status = 'verified'),
    (select count(*) from public.contractor_profiles where verification_status = 'rejected'),
    (select count(*) from public.contractor_profiles where membership_tier = 'free'),
    (select count(*) from public.contractor_profiles where membership_tier = 'pro'),
    (select count(*) from public.contractor_profiles where membership_tier = 'elite'),
    (select count(*) from public.reviews),
    (select count(*) from public.projects);
end;
$$;

revoke execute on function public.admin_get_overview_stats() from public, anon;
grant execute on function public.admin_get_overview_stats() to authenticated;
```

- [ ] **Step 2: Self-review against precedent (no live database available)**

Read `supabase/migrations/20260707140200_admin_read_rpcs.sql` side-by-side with your new file. Confirm:
- The `has_role` check is the first statement inside `begin`, raising an exception for a non-admin caller — matching `admin_list_verification_queue`'s exact structure (`if not public.has_role(auth.uid(), 'admin') then raise exception ...; end if;` before any data is queried).
- The execute grant is `authenticated` only, with `public`/`anon` explicitly revoked — matching both precedent RPCs.
- Each of the 9 select-list expressions is a scalar subquery (`select count(*) from ... where ...`), guaranteeing this always returns exactly one row (a `count(*)` over zero matching rows is `0`, not an absent row) — no composite-null footgun here, unlike a lookup-by-id RPC.

- [ ] **Step 3: Commit**

```bash
git add supabase/migrations/20260719100000_admin_overview_stats.sql
git commit -m "Add admin_get_overview_stats RPC"
```

- [ ] **Step 4: STOP — do not push this migration yourself**

Report back that Task 1 is complete and committed, but **not applied to any database**. A human must run `supabase db push` before Task 3 (live verification) can happen.

---

## Task 2: Frontend — new overview page + admin sub-nav

**Files:**
- Create: `src/routes/admin/index.tsx`
- Modify: `src/routes/admin/route.tsx`

**Interfaces:**
- Consumes: `admin_get_overview_stats()` from Task 1.

Before writing any code, **read the actual current content of `src/routes/admin/route.tsx` yourself** (don't rely solely on the copy below) to confirm it matches what's given here — this is live production code and a small trust-but-verify step is worth it. The current content, as of this plan being written, is:

```tsx
import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/admin")({
  ssr: false,
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/auth" });

    const { data: roles } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", data.user.id)
      .eq("role", "admin");
    if (!roles?.length) throw redirect({ to: "/" });

    return { user: data.user };
  },
  component: () => <Outlet />,
});
```

The dashboard's existing sub-nav pattern to mirror (`src/routes/_authenticated/dashboard/route.tsx`, do not modify this file):

```tsx
import { createFileRoute, Link, Outlet } from "@tanstack/react-router";

const SUB_NAV_LINKS = [
  { to: "/dashboard", label: "Profile" },
  { to: "/dashboard/verification", label: "Verification" },
  { to: "/dashboard/portfolio", label: "Portfolio" },
  { to: "/dashboard/messages", label: "Messages" },
  { to: "/dashboard/saved", label: "Saved" },
] as const;

export const Route = createFileRoute("/_authenticated/dashboard")({
  component: DashboardLayout,
});

function DashboardLayout() {
  return (
    <>
      <div className="border-b border-border bg-background">
        <div className="container-app flex flex-wrap gap-1 py-2">
          {SUB_NAV_LINKS.map((l) => (
            <Link
              key={l.to}
              to={l.to}
              className="px-3 py-1.5 text-sm font-medium text-foreground/70 hover:text-foreground"
              activeProps={{ className: "text-foreground border-b-2 border-gold" }}
              activeOptions={{ exact: l.to === "/dashboard" }}
            >
              {l.label}
            </Link>
          ))}
        </div>
      </div>
      <Outlet />
    </>
  );
}
```

- [ ] **Step 1: Update `src/routes/admin/route.tsx`**

Replace its content with exactly this — the `beforeLoad` role-check and `ssr: false` are preserved byte-identical; only the `component` changes, from a bare `<Outlet/>` to a layout with a sub-nav around the `<Outlet/>`:

```tsx
import { createFileRoute, Link, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";

const SUB_NAV_LINKS = [
  { to: "/admin", label: "Overview" },
  { to: "/admin/verification", label: "Verification" },
] as const;

export const Route = createFileRoute("/admin")({
  ssr: false,
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/auth" });

    const { data: roles } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", data.user.id)
      .eq("role", "admin");
    if (!roles?.length) throw redirect({ to: "/" });

    return { user: data.user };
  },
  component: AdminLayout,
});

function AdminLayout() {
  return (
    <>
      <div className="border-b border-border bg-background">
        <div className="container-app flex flex-wrap gap-1 py-2">
          {SUB_NAV_LINKS.map((l) => (
            <Link
              key={l.to}
              to={l.to}
              className="px-3 py-1.5 text-sm font-medium text-foreground/70 hover:text-foreground"
              activeProps={{ className: "text-foreground border-b-2 border-gold" }}
              activeOptions={{ exact: l.to === "/admin" }}
            >
              {l.label}
            </Link>
          ))}
        </div>
      </div>
      <Outlet />
    </>
  );
}
```

- [ ] **Step 2: Create `src/routes/admin/index.tsx`**

Write this exact content:

```tsx
import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/admin/")({
  head: () => ({ meta: [{ title: "Admin Overview — BuildConnect USA" }] }),
  component: AdminOverview,
});

interface OverviewStats {
  pending_verification_count: number;
  unverified_count: number;
  verified_count: number;
  rejected_count: number;
  free_tier_count: number;
  pro_tier_count: number;
  elite_tier_count: number;
  total_reviews: number;
  total_projects: number;
}

function AdminOverview() {
  const [stats, setStats] = useState<OverviewStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (supabase as any)
      .rpc("admin_get_overview_stats")
      .then(({ data, error }: { data: OverviewStats[] | null; error: unknown }) => {
        if (!error && data && data.length > 0) setStats(data[0]);
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="container-app flex min-h-[40vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!stats) {
    return (
      <div className="container-app py-12 max-w-3xl">
        <p className="mt-8 text-destructive">Something went wrong loading the overview.</p>
      </div>
    );
  }

  return (
    <div className="container-app py-12 max-w-3xl">
      <h1 className="mt-4 font-display text-3xl font-bold uppercase">Admin Overview</h1>

      <Link
        to="/admin/verification"
        className="mt-8 block border border-border bg-card p-4 hover:bg-accent"
      >
        <p className="text-sm text-muted-foreground">Pending verification</p>
        <p className="font-display text-3xl font-bold">{stats.pending_verification_count}</p>
      </Link>

      <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3">
        <div className="border border-border p-4">
          <p className="text-sm text-muted-foreground">Unverified</p>
          <p className="text-xl font-bold">{stats.unverified_count}</p>
        </div>
        <div className="border border-border p-4">
          <p className="text-sm text-muted-foreground">Verified</p>
          <p className="text-xl font-bold">{stats.verified_count}</p>
        </div>
        <div className="border border-border p-4">
          <p className="text-sm text-muted-foreground">Rejected</p>
          <p className="text-xl font-bold">{stats.rejected_count}</p>
        </div>
        <div className="border border-border p-4">
          <p className="text-sm text-muted-foreground">Free tier</p>
          <p className="text-xl font-bold">{stats.free_tier_count}</p>
        </div>
        <div className="border border-border p-4">
          <p className="text-sm text-muted-foreground">Pro tier</p>
          <p className="text-xl font-bold">{stats.pro_tier_count}</p>
        </div>
        <div className="border border-border p-4">
          <p className="text-sm text-muted-foreground">Elite tier</p>
          <p className="text-xl font-bold">{stats.elite_tier_count}</p>
        </div>
        <div className="border border-border p-4">
          <p className="text-sm text-muted-foreground">Total reviews</p>
          <p className="text-xl font-bold">{stats.total_reviews}</p>
        </div>
        <div className="border border-border p-4">
          <p className="text-sm text-muted-foreground">Total projects</p>
          <p className="text-xl font-bold">{stats.total_projects}</p>
        </div>
      </div>
    </div>
  );
}
```

Note the route path is `/admin/` (trailing slash, TanStack Router's file-based convention for an index route inside a directory) — this is what makes it the bare `/admin` landing page rather than conflicting with the `/admin` layout route in `admin/route.tsx`.

- [ ] **Step 3: Typecheck**

Run: `bunx tsc --noEmit`
Expected: no new errors.

- [ ] **Step 4: Commit**

```bash
git add src/routes/admin/route.tsx src/routes/admin/index.tsx
git commit -m "Add admin overview page + admin sub-nav"
```

Note: if the dev server is running, TanStack Router's plugin will auto-regenerate `src/routeTree.gen.ts` to register the new `/admin/` route — commit that regenerated file alongside these changes in the same commit (the project-feed-saves sub-project's final review caught a real bug where this was missed once already; don't repeat it). If the dev server isn't running when you commit, note this in your report so the reviewer knows to check for it.

---

## Task 3: Live verification (human-gated)

This task has no code changes. Before attempting anything in this task:

1. **Ask the human whether Task 1's migration (`20260719100000_admin_overview_stats.sql`) has actually been applied via `supabase db push`.** Do not assume — confirm explicitly. If it hasn't been pushed yet, stop and wait.
2. Once confirmed live, run the spec's testing checklist (`docs/specs/2026-07-19-admin-overview-page.md`, "Testing" section):
   - Hostile-client: `admin_get_overview_stats` rejected for a non-admin `authenticated` caller, and rejected for a signed-out caller.
   - Real-browser: a non-admin visiting `/admin` still gets redirected away (unchanged `beforeLoad` behavior); an admin visiting `/admin` sees real counts that plausibly match the database (spot-check the pending-verification count against the actual `/admin/verification` queue list); the sub-nav shows both tabs with the correct one highlighted on each page; clicking the pending-verification card navigates to `/admin/verification`.
3. **Ask the human whether to reuse the admin test account created during the project-feed-comments sub-project's live verification** (a fresh account signed up and manually granted the admin role via direct SQL at that time), or whether to create a new one. Do not assume either way.
4. Report each checklist point as PASS/FAIL with what was observed. Do not claim success without having actually run the check.
