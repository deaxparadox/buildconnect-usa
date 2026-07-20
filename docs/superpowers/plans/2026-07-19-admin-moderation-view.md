# Admin Moderation View Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a cross-contractor admin moderation page listing every review and every project on the platform, with a client-side company-name filter and delete actions reusing the existing delete RPCs.

**Architecture:** Two new read-only aggregate RPCs (`admin_list_all_reviews`, `admin_list_all_projects`), one new page (`src/routes/admin/moderation.tsx`), and a third tab on the existing admin sub-nav.

**Tech Stack:** Supabase Postgres (SQL migration, `plpgsql`, `SECURITY DEFINER`), React 19 + TanStack Router, `@supabase/supabase-js` via `(supabase as any).rpc(...)`.

**Spec:** `docs/specs/2026-07-19-admin-moderation-view.md` (approved, no changes requested).

## Global Constraints

- Both RPCs must reject a non-admin caller server-side (in the RPC body), not just rely on the frontend not showing the page to non-admins.
- No changes to any existing table's grants — both are read-only aggregate RPCs over existing data.
- No changes to `delete_review()`'s or `delete_project()`'s own logic — reused as-is.
- No changes to `/admin` (overview) or `/admin/verification`'s own page logic — only the shared layout (`admin/route.tsx`) gains the third sub-nav tab.
- **Never run `supabase db push` yourself, under any circumstance.** This project's database migrations are applied only by a human.

---

## Task 1: Migration — `admin_list_all_reviews` + `admin_list_all_projects` RPCs

**Files:**
- Create: `supabase/migrations/20260719100100_admin_moderation_rpcs.sql`

**Interfaces:**
- Produces: `public.admin_review_row` composite type + `public.admin_list_all_reviews() returns setof public.admin_review_row`; `public.admin_project_row` composite type + `public.admin_list_all_projects() returns setof public.admin_project_row`.
- Consumes: `public.reviews`, `public.projects`, `public.project_photos`, `public.contractor_profiles`, `public.has_role(uuid, text)` — all already exist, unmodified.

This is a database-only task. **You must never run `supabase db push` or connect to any live database.** Verify your SQL by careful reading and by direct comparison against `supabase/migrations/20260719100000_admin_overview_stats.sql` (`admin_get_overview_stats`) and `supabase/migrations/20260707140200_admin_read_rpcs.sql` (`admin_list_verification_queue`) — the precedent for the `has_role`-check-in-body + `authenticated`-only-grant pattern both new RPCs must follow.

- [ ] **Step 1: Write the migration file**

Create `supabase/migrations/20260719100100_admin_moderation_rpcs.sql` with exactly this content:

```sql
-- Admin moderation view. See docs/specs/2026-07-19-admin-moderation-view.md.

create type public.admin_review_row as (
  id uuid,
  rating smallint,
  comment text,
  created_at timestamptz,
  reviewer_company_name text,
  reviewer_slug text,
  reviewee_company_name text,
  reviewee_slug text
);

create or replace function public.admin_list_all_reviews()
returns setof public.admin_review_row
language plpgsql security definer set search_path=public stable as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'only an admin can list all reviews';
  end if;

  return query
  select
    r.id, r.rating, r.comment, r.created_at,
    reviewer.company_name, reviewer.slug,
    reviewee.company_name, reviewee.slug
  from public.reviews r
  left join public.contractor_profiles reviewer on reviewer.user_id = r.reviewer_id
  left join public.contractor_profiles reviewee on reviewee.user_id = r.reviewee_id
  order by r.created_at desc;
end;
$$;

revoke execute on function public.admin_list_all_reviews() from public, anon;
grant execute on function public.admin_list_all_reviews() to authenticated;

create type public.admin_project_row as (
  id uuid,
  title text,
  description text,
  created_at timestamptz,
  contractor_company_name text,
  contractor_slug text,
  photo_count bigint
);

create or replace function public.admin_list_all_projects()
returns setof public.admin_project_row
language plpgsql security definer set search_path=public stable as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'only an admin can list all projects';
  end if;

  return query
  select
    p.id, p.title, p.description, p.created_at,
    cp.company_name, cp.slug,
    (select count(*) from public.project_photos ph where ph.project_id = p.id)
  from public.projects p
  join public.contractor_profiles cp on cp.id = p.contractor_id
  order by p.created_at desc;
end;
$$;

revoke execute on function public.admin_list_all_projects() from public, anon;
grant execute on function public.admin_list_all_projects() to authenticated;
```

- [ ] **Step 2: Self-review against precedent (no live database available)**

Read `supabase/migrations/20260719100000_admin_overview_stats.sql` and `supabase/migrations/20260707140200_admin_read_rpcs.sql` side-by-side with your new file. Confirm:
- Both new functions' `has_role` check is the first statement inside `begin`, raising an exception for a non-admin caller — matching the precedent exactly.
- Both execute grants are `authenticated` only, with `public`/`anon` explicitly revoked.
- `admin_list_all_reviews` uses `LEFT JOIN` on both `reviewer`/`reviewee` (a review's author or subject might have no `contractor_profiles` row — same reasoning as the existing public `get_reviews_for_contractor`).
- `admin_list_all_projects` uses an inner `JOIN` to `contractor_profiles` (a project cannot exist without its owning contractor — enforced by the existing foreign key).
- Neither function takes any parameters (no server-side search — the spec deliberately keeps filtering client-side since the full list loads unpaginated anyway).

- [ ] **Step 3: Commit**

```bash
git add supabase/migrations/20260719100100_admin_moderation_rpcs.sql
git commit -m "Add admin_list_all_reviews and admin_list_all_projects RPCs"
```

- [ ] **Step 4: STOP — do not push this migration yourself**

Report back that Task 1 is complete and committed, but **not applied to any database**. A human must run `supabase db push` before Task 3 (live verification) can happen.

---

## Task 2: Frontend — moderation page + 3rd admin sub-nav tab

**Files:**
- Create: `src/routes/admin/moderation.tsx`
- Modify: `src/routes/admin/route.tsx`

**Interfaces:**
- Consumes: `admin_list_all_reviews()`, `admin_list_all_projects()` from Task 1; the existing `delete_review(p_review_id uuid)` and `delete_project(p_project_id uuid)` RPCs (already admin-capable, no changes needed).

Before writing any code, **read the actual current content of `src/routes/admin/route.tsx` yourself** (don't rely solely on the copy below) to confirm it matches what's given here — this is live production code gating every admin page. The current content, as of this plan being written, is:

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

- [ ] **Step 1: Add the third sub-nav tab**

Change only the `SUB_NAV_LINKS` array to:

```tsx
const SUB_NAV_LINKS = [
  { to: "/admin", label: "Overview" },
  { to: "/admin/verification", label: "Verification" },
  { to: "/admin/moderation", label: "Moderation" },
] as const;
```

Nothing else in `route.tsx` changes — the `beforeLoad` role-check, `ssr: false`, and `AdminLayout`'s JSX structure are all preserved byte-identical.

- [ ] **Step 2: Create `src/routes/admin/moderation.tsx`**

Write this exact content:

```tsx
import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/admin/moderation")({
  head: () => ({ meta: [{ title: "Moderation — Admin — BuildConnect USA" }] }),
  component: AdminModeration,
});

interface ReviewRow {
  id: string;
  rating: number;
  comment: string;
  created_at: string;
  reviewer_company_name: string | null;
  reviewer_slug: string | null;
  reviewee_company_name: string | null;
  reviewee_slug: string | null;
}

interface ProjectRow {
  id: string;
  title: string;
  description: string | null;
  created_at: string;
  contractor_company_name: string;
  contractor_slug: string;
  photo_count: number;
}

function AdminModeration() {
  const [reviews, setReviews] = useState<ReviewRow[]>([]);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [deletingReviewId, setDeletingReviewId] = useState<string | null>(null);
  const [deletingProjectId, setDeletingProjectId] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      (supabase as any).rpc("admin_list_all_reviews"),
      (supabase as any).rpc("admin_list_all_projects"),
    ])
      .then(([reviewsRes, projectsRes]) => {
        if (!reviewsRes.error) setReviews((reviewsRes.data ?? []) as ReviewRow[]);
        if (!projectsRes.error) setProjects((projectsRes.data ?? []) as ProjectRow[]);
      })
      .finally(() => setLoading(false));
  }, []);

  const filteredReviews = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return reviews;
    return reviews.filter(
      (r) =>
        (r.reviewer_company_name ?? "").toLowerCase().includes(q) ||
        (r.reviewee_company_name ?? "").toLowerCase().includes(q),
    );
  }, [reviews, search]);

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((p) => p.contractor_company_name.toLowerCase().includes(q));
  }, [projects, search]);

  async function handleDeleteReview(reviewId: string) {
    setDeletingReviewId(reviewId);
    try {
      const { error } = await (supabase as any).rpc("delete_review", { p_review_id: reviewId });
      if (error) throw error;
      setReviews((prev) => prev.filter((r) => r.id !== reviewId));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete review");
    } finally {
      setDeletingReviewId(null);
    }
  }

  async function handleDeleteProject(projectId: string) {
    setDeletingProjectId(projectId);
    try {
      const { error } = await (supabase as any).rpc("delete_project", { p_project_id: projectId });
      if (error) throw error;
      setProjects((prev) => prev.filter((p) => p.id !== projectId));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete project");
    } finally {
      setDeletingProjectId(null);
    }
  }

  if (loading) {
    return (
      <div className="container-app flex min-h-[40vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="container-app py-12 max-w-3xl">
      <h1 className="mt-4 font-display text-3xl font-bold uppercase">Moderation</h1>

      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Filter by company name…"
        className="mt-6 w-full border border-border bg-background p-2 text-sm"
      />

      <h2 className="mt-8 font-display text-xl font-bold uppercase">
        Reviews ({filteredReviews.length})
      </h2>
      {filteredReviews.length === 0 ? (
        <p className="mt-4 text-muted-foreground">No reviews match.</p>
      ) : (
        <div className="mt-4 divide-y divide-border border border-border">
          {filteredReviews.map((r) => (
            <div key={r.id} className="flex items-start justify-between gap-4 p-4">
              <div>
                <p className="text-sm text-muted-foreground">
                  {r.reviewer_slug ? (
                    <Link to="/contractor/$slug" params={{ slug: r.reviewer_slug }} className="hover:underline">
                      {r.reviewer_company_name ?? "A BuildConnect member"}
                    </Link>
                  ) : (
                    <span>A BuildConnect member</span>
                  )}
                  {" → "}
                  {r.reviewee_slug ? (
                    <Link to="/contractor/$slug" params={{ slug: r.reviewee_slug }} className="hover:underline">
                      {r.reviewee_company_name ?? "A BuildConnect member"}
                    </Link>
                  ) : (
                    <span>A BuildConnect member</span>
                  )}
                </p>
                <p className="mt-1 font-medium">{"★".repeat(r.rating)}</p>
                <p className="mt-1 text-sm">{r.comment}</p>
              </div>
              <button
                onClick={() => handleDeleteReview(r.id)}
                disabled={deletingReviewId === r.id}
                className="shrink-0 text-xs text-muted-foreground hover:text-destructive"
              >
                Delete
              </button>
            </div>
          ))}
        </div>
      )}

      <h2 className="mt-8 font-display text-xl font-bold uppercase">
        Projects ({filteredProjects.length})
      </h2>
      {filteredProjects.length === 0 ? (
        <p className="mt-4 text-muted-foreground">No projects match.</p>
      ) : (
        <div className="mt-4 divide-y divide-border border border-border">
          {filteredProjects.map((p) => (
            <div key={p.id} className="flex items-start justify-between gap-4 p-4">
              <div>
                <Link
                  to="/contractor/$slug"
                  params={{ slug: p.contractor_slug }}
                  className="text-sm text-muted-foreground hover:underline"
                >
                  {p.contractor_company_name}
                </Link>
                <p className="mt-1 font-medium">{p.title}</p>
                <p className="mt-1 text-sm text-muted-foreground">{p.photo_count} photo(s)</p>
              </div>
              <button
                onClick={() => handleDeleteProject(p.id)}
                disabled={deletingProjectId === p.id}
                className="shrink-0 text-xs text-muted-foreground hover:text-destructive"
              >
                Delete
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 3: Typecheck**

Run: `bunx tsc --noEmit`
Expected: no new errors.

- [ ] **Step 4: Check and commit the regenerated route tree**

If a dev server is running, TanStack Router's plugin will auto-regenerate `src/routeTree.gen.ts` to register the new `/admin/moderation` route. Check `git status` for changes to that file — if present, commit it alongside your other changes in the same commit. This exact step was missed once in an earlier sub-project (project-feed-saves) and caught only in final review; don't repeat it. If no dev server is running and the file isn't regenerated, note this clearly in your report so the reviewer knows to check for it.

- [ ] **Step 5: Commit**

```bash
git add src/routes/admin/route.tsx src/routes/admin/moderation.tsx
git commit -m "Add admin moderation view + 3rd admin sub-nav tab"
```

(If `routeTree.gen.ts` needed staging per Step 4 and wasn't already included, add it to this same commit.)

---

## Task 3: Live verification (human-gated)

This task has no code changes. Before attempting anything in this task:

1. **Ask the human whether Task 1's migration (`20260719100100_admin_moderation_rpcs.sql`) has actually been applied via `supabase db push`.** Do not assume — confirm explicitly. If it hasn't been pushed yet, stop and wait.
2. **Ask the human whether the existing admin test account can be reused** (`feed-comments-admin-test-115769@rahul-test-buildconnect.dev`, already granted the admin role in a prior sub-project), or whether a different account should be used. Do not assume either way.
3. Once confirmed live, run the spec's testing checklist (`docs/specs/2026-07-19-admin-moderation-view.md`, "Testing" section):
   - Hostile-client: both RPCs rejected for a non-admin `authenticated` caller, and rejected for a signed-out caller.
   - Real-browser: admin visits `/admin/moderation`, both sections show real data matching the database; typing into the search box filters both sections with no network request per keystroke; deleting a review from this page removes it here AND is confirmed gone from the reviewed contractor's public profile when revisited separately; deleting a project from this page removes it here AND is confirmed gone from that contractor's public Projects section when revisited separately; the sub-nav shows all three tabs with the correct one active on each page.
4. Report each checklist point as PASS/FAIL with what was observed. Do not claim success without having actually run the check.
