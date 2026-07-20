# Admin User Search/Management Screen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an admin page listing every contractor, with a company-name/email filter, and the ability for an admin to manually set membership tier and featured status — the last remaining piece of ISSUE-17.

**Architecture:** Three new admin-only RPCs (`admin_list_contractors`, `admin_set_membership_tier`, `admin_set_featured`), one new page (`src/routes/admin/users.tsx`), and a fourth tab on the existing admin sub-nav.

**Tech Stack:** Supabase Postgres (SQL migration, `plpgsql`, `SECURITY DEFINER`), React 19 + TanStack Router, `@supabase/supabase-js` via `(supabase as any).rpc(...)`.

**Spec:** `docs/specs/2026-07-20-admin-user-management.md` (approved, no changes requested).

## Global Constraints

- All three RPCs must reject a non-admin caller server-side (in the RPC body), not just rely on the frontend not showing the page to non-admins.
- No changes to the `protect_contractor_status_columns` trigger, `sync_membership_from_stripe()`, or any Stripe Edge Function — this plan only adds new admin-only RPCs that the trigger's existing admin-exemption already permits.
- No changes to `/admin` (overview), `/admin/verification`, or `/admin/moderation`'s own page logic — only the shared layout (`admin/route.tsx`) gains the fourth sub-nav tab.
- No role-granting UI — stays out of scope per `docs/FLOWS.md` §11.
- **Never run `supabase db push` yourself, under any circumstance.** This project's database migrations are applied only by a human.

---

## Task 1: Migration — `admin_list_contractors` + `admin_set_membership_tier` + `admin_set_featured` RPCs

**Files:**
- Create: `supabase/migrations/20260720100000_admin_user_management.sql`

**Interfaces:**
- Produces: `public.admin_contractor_row` composite type + `public.admin_list_contractors() returns setof public.admin_contractor_row`; `public.admin_set_membership_tier(p_contractor_id uuid, p_tier public.membership_tier) returns void`; `public.admin_set_featured(p_contractor_id uuid, p_featured boolean) returns void`.
- Consumes: `public.contractor_profiles`, `auth.users`, `public.has_role(uuid, text)` — all already exist, unmodified. Also relies on (but does not modify) `public.protect_contractor_status_columns()` (`supabase/migrations/20260706120100_security_fixes.sql`), the trigger that must let an admin's `UPDATE` through.

This is a database-only task. **You must never run `supabase db push` or connect to any live database.** Verify your SQL by careful reading and by direct comparison against `supabase/migrations/20260719100100_admin_moderation_rpcs.sql` (`admin_list_all_reviews`/`admin_list_all_projects` — the precedent for the `has_role`-check-in-body + `authenticated`-only-grant pattern). You must ALSO read `supabase/migrations/20260706120100_security_fixes.sql`'s `protect_contractor_status_columns()` trigger function in full and confirm — don't assume — that its logic genuinely lets `admin_set_membership_tier`/`admin_set_featured` succeed for a real admin caller.

- [ ] **Step 1: Read and confirm the trigger's admin exemption**

Read `supabase/migrations/20260706120100_security_fixes.sql`. Find `protect_contractor_status_columns()`. Confirm its `UPDATE` branch is:

```sql
ELSIF TG_OP = 'UPDATE' THEN
  IF NEW.verification_status IS DISTINCT FROM OLD.verification_status
     OR NEW.membership_tier IS DISTINCT FROM OLD.membership_tier
     OR NEW.featured IS DISTINCT FROM OLD.featured THEN
    RAISE EXCEPTION 'verification_status, membership_tier, and featured can only be changed by an admin or service role';
  END IF;
END IF;
```

wrapped in an outer `IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin') THEN`. This means: the exception only raises when the calling session is a non-null, non-admin `auth.uid()`. `auth.uid()` reads the real caller's session claim regardless of which function's privileges the statement is running under (a `SECURITY DEFINER` function's *privileges* change, but `auth.uid()` itself does not) — so when `admin_set_membership_tier`/`admin_set_featured` run their own `UPDATE` on behalf of a genuine admin caller, the trigger sees that same admin's real `auth.uid()`, `has_role(auth.uid(), 'admin')` is `true`, the outer `IF` is `false`, and the trigger lets the `UPDATE` through untouched. Do not proceed to Step 2 until you've confirmed this by reading the actual trigger text, not from this summary alone.

- [ ] **Step 2: Write the migration file**

Create `supabase/migrations/20260720100000_admin_user_management.sql` with exactly this content:

```sql
-- Admin user search/management screen. See
-- docs/specs/2026-07-20-admin-user-management.md.

create type public.admin_contractor_row as (
  id uuid,
  user_id uuid,
  company_name text,
  contact_email text,
  login_email text,
  slug text,
  city text,
  state text,
  verification_status public.verification_status,
  membership_tier public.membership_tier,
  featured boolean,
  created_at timestamptz
);

create or replace function public.admin_list_contractors()
returns setof public.admin_contractor_row
language plpgsql security definer set search_path=public stable as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'only an admin can list contractors';
  end if;

  return query
  select cp.id, cp.user_id, cp.company_name, cp.email, u.email, cp.slug, cp.city, cp.state,
         cp.verification_status, cp.membership_tier, cp.featured, cp.created_at
  from public.contractor_profiles cp
  join auth.users u on u.id = cp.user_id
  order by cp.created_at desc;
end;
$$;

revoke execute on function public.admin_list_contractors() from public, anon;
grant execute on function public.admin_list_contractors() to authenticated;

create or replace function public.admin_set_membership_tier(p_contractor_id uuid, p_tier public.membership_tier)
returns void
language plpgsql security definer set search_path=public as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'only an admin can set membership tier';
  end if;

  update public.contractor_profiles set membership_tier = p_tier where id = p_contractor_id;
end;
$$;

revoke execute on function public.admin_set_membership_tier(uuid, public.membership_tier) from public, anon;
grant execute on function public.admin_set_membership_tier(uuid, public.membership_tier) to authenticated;

create or replace function public.admin_set_featured(p_contractor_id uuid, p_featured boolean)
returns void
language plpgsql security definer set search_path=public as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'only an admin can set featured status';
  end if;

  update public.contractor_profiles set featured = p_featured where id = p_contractor_id;
end;
$$;

revoke execute on function public.admin_set_featured(uuid, boolean) from public, anon;
grant execute on function public.admin_set_featured(uuid, boolean) to authenticated;
```

- [ ] **Step 3: Self-review against precedent (no live database available)**

Read `supabase/migrations/20260719100100_admin_moderation_rpcs.sql` side-by-side with your new file. Confirm:
- All three new functions' `has_role` check is the first statement inside `begin`, raising an exception for a non-admin caller.
- All three execute grants are `authenticated` only, with `public`/`anon` explicitly revoked.
- `admin_list_contractors` joins `auth.users` correctly (`u.id = cp.user_id`) and selects `u.email` as the composite type's `login_email` field (the 5th column, matching `admin_contractor_row`'s field order: `id, user_id, company_name, contact_email, login_email, slug, city, state, verification_status, membership_tier, featured, created_at`).
- `admin_set_membership_tier`/`admin_set_featured` each contain only a `has_role` check followed by a single `update` statement — no additional logic, no bypassing the trigger (they rely on the trigger's own admin exemption confirmed in Step 1, not on suppressing the trigger).
- No changes anywhere in this migration to `protect_contractor_status_columns()`, `sync_membership_from_stripe()`, or any table-level grant.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260720100000_admin_user_management.sql
git commit -m "Add admin_list_contractors, admin_set_membership_tier, admin_set_featured RPCs"
```

- [ ] **Step 5: STOP — do not push this migration yourself**

Report back that Task 1 is complete and committed, but **not applied to any database**. A human must run `supabase db push` before Task 3 (live verification) can happen.

---

## Task 2: Frontend — users page + 4th admin sub-nav tab

**Files:**
- Create: `src/routes/admin/users.tsx`
- Modify: `src/routes/admin/route.tsx`

**Interfaces:**
- Consumes: `admin_list_contractors()`, `admin_set_membership_tier(p_contractor_id uuid, p_tier public.membership_tier)`, `admin_set_featured(p_contractor_id uuid, p_featured boolean)` — all from Task 1.

Before writing any code, **read the actual current content of `src/routes/admin/route.tsx` yourself** (don't rely solely on the copy below) to confirm it matches what's given here — this is live production code gating every admin page. The current content, as of this plan being written, is:

```tsx
import { createFileRoute, Link, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";

const SUB_NAV_LINKS = [
  { to: "/admin", label: "Overview" },
  { to: "/admin/verification", label: "Verification" },
  { to: "/admin/moderation", label: "Moderation" },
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

- [ ] **Step 1: Add the fourth sub-nav tab**

Change only the `SUB_NAV_LINKS` array to:

```tsx
const SUB_NAV_LINKS = [
  { to: "/admin", label: "Overview" },
  { to: "/admin/verification", label: "Verification" },
  { to: "/admin/moderation", label: "Moderation" },
  { to: "/admin/users", label: "Users" },
] as const;
```

Nothing else in `route.tsx` changes — the `beforeLoad` role-check, `ssr: false`, and `AdminLayout`'s JSX structure are all preserved byte-identical.

- [ ] **Step 2: Create `src/routes/admin/users.tsx`**

Write this exact content:

```tsx
import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/admin/users")({
  head: () => ({ meta: [{ title: "Users — Admin — BuildConnect USA" }] }),
  component: AdminUsers,
});

type MembershipTier = "free" | "pro" | "elite";

interface ContractorRow {
  id: string;
  user_id: string;
  company_name: string;
  contact_email: string | null;
  login_email: string;
  slug: string;
  city: string | null;
  state: string | null;
  verification_status: "unverified" | "pending" | "verified" | "rejected";
  membership_tier: MembershipTier;
  featured: boolean;
  created_at: string;
}

function AdminUsers() {
  const [contractors, setContractors] = useState<ContractorRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [savingTierId, setSavingTierId] = useState<string | null>(null);
  const [savingFeaturedId, setSavingFeaturedId] = useState<string | null>(null);

  useEffect(() => {
    (supabase as any)
      .rpc("admin_list_contractors")
      .then(({ data, error }: { data: ContractorRow[] | null; error: unknown }) => {
        if (!error) setContractors((data ?? []) as ContractorRow[]);
      })
      .finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return contractors;
    return contractors.filter(
      (c) =>
        c.company_name.toLowerCase().includes(q) ||
        (c.contact_email ?? "").toLowerCase().includes(q) ||
        c.login_email.toLowerCase().includes(q),
    );
  }, [contractors, search]);

  async function handleTierChange(contractorId: string, tier: MembershipTier) {
    const prev = contractors.find((c) => c.id === contractorId)?.membership_tier;
    setSavingTierId(contractorId);
    setContractors((cs) => cs.map((c) => (c.id === contractorId ? { ...c, membership_tier: tier } : c)));
    try {
      const { error } = await (supabase as any).rpc("admin_set_membership_tier", {
        p_contractor_id: contractorId,
        p_tier: tier,
      });
      if (error) throw error;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update membership tier");
      if (prev) {
        setContractors((cs) => cs.map((c) => (c.id === contractorId ? { ...c, membership_tier: prev } : c)));
      }
    } finally {
      setSavingTierId(null);
    }
  }

  async function handleFeaturedToggle(contractorId: string, featured: boolean) {
    const prev = contractors.find((c) => c.id === contractorId)?.featured;
    setSavingFeaturedId(contractorId);
    setContractors((cs) => cs.map((c) => (c.id === contractorId ? { ...c, featured } : c)));
    try {
      const { error } = await (supabase as any).rpc("admin_set_featured", {
        p_contractor_id: contractorId,
        p_featured: featured,
      });
      if (error) throw error;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update featured status");
      if (prev !== undefined) {
        setContractors((cs) => cs.map((c) => (c.id === contractorId ? { ...c, featured: prev } : c)));
      }
    } finally {
      setSavingFeaturedId(null);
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
    <div className="container-app py-12 max-w-4xl">
      <h1 className="mt-4 font-display text-3xl font-bold uppercase">Users ({filtered.length})</h1>

      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Filter by company name or email…"
        className="mt-6 w-full border border-border bg-background p-2 text-sm"
      />

      {filtered.length === 0 ? (
        <p className="mt-8 text-muted-foreground">No contractors match.</p>
      ) : (
        <div className="mt-6 divide-y divide-border border border-border">
          {filtered.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center gap-4 p-4">
              <div className="min-w-[200px] flex-1">
                <Link to="/contractor/$slug" params={{ slug: c.slug }} className="font-medium hover:underline">
                  {c.company_name}
                </Link>
                <p className="text-sm text-muted-foreground">{c.login_email}</p>
                <p className="text-sm text-muted-foreground">
                  {c.city}
                  {c.city && c.state ? ", " : ""}
                  {c.state}
                </p>
              </div>
              <span className="text-xs uppercase text-muted-foreground">{c.verification_status}</span>
              <select
                value={c.membership_tier}
                onChange={(e) => handleTierChange(c.id, e.target.value as MembershipTier)}
                disabled={savingTierId === c.id}
                className="border border-border bg-background p-1.5 text-sm"
              >
                <option value="free">Free</option>
                <option value="pro">Pro</option>
                <option value="elite">Elite</option>
              </select>
              <label className="flex items-center gap-1.5 text-sm">
                <input
                  type="checkbox"
                  checked={c.featured}
                  disabled={savingFeaturedId === c.id}
                  onChange={(e) => handleFeaturedToggle(c.id, e.target.checked)}
                />
                Featured
              </label>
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

Check whether this project's dev container is running: `docker ps --filter name=melvin-build-connect-pro-app-1 --format "{{.Names}}\t{{.Status}}"`. If it's up, a running dev server auto-regenerates `src/routeTree.gen.ts` to register the new `/admin/users` route — check `git status` for changes to that file and commit it alongside your other changes if present.

**If the container is NOT running** (this has happened at least once this session — the container was found fully stopped, not just serving stale code), run a local build to trigger the codegen directly instead: `bunx vite build --mode development` from the project root (no Docker needed, `node_modules` is already present locally). This regenerates `src/routeTree.gen.ts` as a side effect. After it completes, re-run `bunx tsc --noEmit` to confirm it's now clean, then commit the regenerated file.

If neither path is available for some reason, note this clearly in your report so the reviewer knows to check for it themselves.

- [ ] **Step 5: Commit**

```bash
git add src/routes/admin/route.tsx src/routes/admin/users.tsx
git commit -m "Add admin user search/management screen + 4th admin sub-nav tab"
```

(If `routeTree.gen.ts` needed staging per Step 4 and wasn't already included, add it to this same commit.)

---

## Task 3: Live verification (human-gated)

This task has no code changes. Before attempting anything in this task:

1. **Ask the human whether Task 1's migration (`20260720100000_admin_user_management.sql`) has actually been applied via `supabase db push`.** Do not assume — confirm explicitly. If it hasn't been pushed yet, stop and wait.
2. **Ask the human whether the existing admin test account can be reused** (`feed-comments-admin-test-115769@rahul-test-buildconnect.dev` / `TestPass123!`, already granted the admin role in a prior sub-project), or whether a different account should be used. Do not assume either way.
3. Once confirmed live, run the spec's testing checklist (`docs/specs/2026-07-20-admin-user-management.md`, "Testing" section):
   - Hostile-client: all three RPCs rejected for a non-admin `authenticated` caller, and rejected for a signed-out caller.
   - Real-browser: admin visits `/admin/users`, sees real contractors matching the database, total count spot-checked against the overview page's verification-status breakdown (unverified + verified + rejected + pending should sum to the same total). Search by a known company name, a known account/login email, and a known public contact email — all three should correctly filter.
   - **The critical end-to-end check**: change a real test contractor's membership tier via the dropdown (e.g. Free → Pro). Confirm it updates immediately in the UI. Then, separately, have that SAME contractor's own account attempt a tier-gated action (e.g. browsing/searching the directory, which requires Pro/Elite) and confirm the override genuinely took effect for them — not just that the admin's screen shows the new value.
   - Toggle a test contractor's featured checkbox. Reload the page and confirm it persisted.
   - Confirm the sub-nav shows all four tabs with the correct one active on `/admin/users`.
4. Report each checklist point as PASS/FAIL with what was observed. Do not claim success without having actually run the check.
