# Navigation Consolidation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an admin-only "Admin" link to the site header and a persistent sub-nav bar across the 4 authenticated-contractor dashboard pages, fixing a real discoverability gap (admin panel and dashboard sub-pages are currently URL-only), and bundle in a fix for `SiteHeader`'s known auth-loading-race bug since this task edits the exact lines involved.

**Architecture:** `SiteHeader` (`src/routes/__root.tsx`) gains an `isAdmin`-gated link via the already-existing `useIsAdmin()` hook, and its `user`/loading destructure is corrected to prevent a signed-out UI flash. A new pathless TanStack Router layout route (`src/routes/_authenticated/dashboard/route.tsx`) wraps the 4 existing dashboard sub-pages with a shared sub-nav bar — file-based routing means this requires no changes to those 4 files themselves.

**Tech Stack:** TanStack Start/React 19, TanStack Router (file-based routing, pathless layout routes), existing `useAuth()`/`useIsAdmin()` hooks.

## Global Constraints

- No RLS/grant changes — `useIsAdmin()`'s existing query and the RLS policy it depends on (`user_roles`' `"User views own roles"` SELECT policy) are unchanged; this plan only calls the existing hook.
- The admin route guard (`src/routes/admin/route.tsx`) remains the actual security boundary — the header link is discoverability only, never a substitute for the guard, and this plan does not touch the guard.
- No changes to any of the 4 dashboard sub-pages' own file contents (`dashboard/index.tsx`, `verification.tsx`, `portfolio.tsx`, `messages/index.tsx`, `messages/$conversationId.tsx`).
- `docs/FLOWS.md` must be updated in the same commit that fixes the nav gap it documents (per this project's standing rule that FLOWS.md must never drift more than one commit behind reality).

---

### Task 1: `SiteHeader` — Admin link + auth-loading-race fix

**Files:**
- Modify: `src/routes/__root.tsx:1-21` (imports), `:133-304` (`SiteHeader` function)

**Interfaces:**
- Consumes: `useIsAdmin()` from `@/hooks/use-is-admin` (existing, unchanged — returns `{ isAdmin: boolean, isLoading: boolean }`; only `isAdmin` is used here).
- Produces: nothing new consumed elsewhere — this is the top of the render tree for this feature.

The full current file is 376 lines. Only the import block (lines 1-21) and the `SiteHeader` function (lines 133-304) change. `NotFoundComponent`, `ErrorComponent`, the `Route` export, `RootShell`, `SiteFooter`, and `RootComponent` are completely unchanged and must be preserved verbatim — do not reformat or touch them.

- [ ] **Step 1: Add the `useIsAdmin` import**

Current import block (lines 16-19):
```tsx
import { reportLovableError } from "../lib/lovable-error-reporting";
import { useAuth } from "@/hooks/use-auth";
import { useTotalUnreadCount } from "@/hooks/use-unread-count";
import { supabase } from "@/integrations/supabase/client";
```

Change to:
```tsx
import { reportLovableError } from "../lib/lovable-error-reporting";
import { useAuth } from "@/hooks/use-auth";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { useTotalUnreadCount } from "@/hooks/use-unread-count";
import { supabase } from "@/integrations/supabase/client";
```

- [ ] **Step 2: Fix the `user`/`loading` destructure and add `isAdmin`**

Current (lines 133-138):
```tsx
function SiteHeader() {
  const [open, setOpen] = useState(false);
  const { user } = useAuth();
  const { count: unreadCount } = useTotalUnreadCount();
  const navigate = useNavigate();
  const qc = useQueryClient();
```

Change to:
```tsx
function SiteHeader() {
  const [open, setOpen] = useState(false);
  const { user, loading } = useAuth();
  const { isAdmin } = useIsAdmin();
  const { count: unreadCount } = useTotalUnreadCount();
  const navigate = useNavigate();
  const qc = useQueryClient();
```

- [ ] **Step 3: Gate the desktop nav on `loading`, add the desktop Admin link**

Current (lines 182-226):
```tsx
        <div className="hidden items-center gap-3 md:flex">
          {user ? (
            <>
              <Link
                to="/dashboard"
                className="text-sm font-medium text-foreground/80 hover:text-foreground"
              >
                Dashboard
              </Link>
              <Link
                to="/dashboard/messages"
                className="relative text-sm font-medium text-foreground/80 hover:text-foreground"
              >
                Messages
                {unreadCount > 0 && (
                  <span className="absolute -right-3 -top-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-gold px-1 text-[10px] font-bold text-gold-foreground">
                    {unreadCount}
                  </span>
                )}
              </Link>
              <button
                onClick={handleSignOut}
                className="inline-flex items-center justify-center bg-gold px-4 py-2 text-sm font-semibold text-gold-foreground transition-transform hover:-translate-y-0.5"
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              <Link
                to="/auth"
                className="text-sm font-medium text-foreground/80 hover:text-foreground"
              >
                Sign in
              </Link>
              <Link
                to="/auth"
                search={{ mode: "signup" }}
                className="inline-flex items-center justify-center bg-gold px-4 py-2 text-sm font-semibold text-gold-foreground transition-transform hover:-translate-y-0.5"
              >
                Join the Network
              </Link>
            </>
          )}
        </div>
```

Change to:
```tsx
        <div className="hidden items-center gap-3 md:flex">
          {loading ? null : user ? (
            <>
              <Link
                to="/dashboard"
                className="text-sm font-medium text-foreground/80 hover:text-foreground"
              >
                Dashboard
              </Link>
              {isAdmin && (
                <Link
                  to="/admin/verification"
                  className="text-sm font-medium text-foreground/80 hover:text-foreground"
                >
                  Admin
                </Link>
              )}
              <Link
                to="/dashboard/messages"
                className="relative text-sm font-medium text-foreground/80 hover:text-foreground"
              >
                Messages
                {unreadCount > 0 && (
                  <span className="absolute -right-3 -top-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-gold px-1 text-[10px] font-bold text-gold-foreground">
                    {unreadCount}
                  </span>
                )}
              </Link>
              <button
                onClick={handleSignOut}
                className="inline-flex items-center justify-center bg-gold px-4 py-2 text-sm font-semibold text-gold-foreground transition-transform hover:-translate-y-0.5"
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              <Link
                to="/auth"
                className="text-sm font-medium text-foreground/80 hover:text-foreground"
              >
                Sign in
              </Link>
              <Link
                to="/auth"
                search={{ mode: "signup" }}
                className="inline-flex items-center justify-center bg-gold px-4 py-2 text-sm font-semibold text-gold-foreground transition-transform hover:-translate-y-0.5"
              >
                Join the Network
              </Link>
            </>
          )}
        </div>
```

- [ ] **Step 4: Gate the mobile menu on `loading`, add the mobile Admin link**

Current (lines 250-298):
```tsx
            <div className="mt-2 flex gap-2 border-t border-border pt-3">
              {user ? (
                <>
                  <Link
                    to="/dashboard"
                    onClick={() => setOpen(false)}
                    className="flex-1 border border-border px-4 py-2 text-center text-sm font-medium"
                  >
                    Dashboard
                  </Link>
                  <Link
                    to="/dashboard/messages"
                    onClick={() => setOpen(false)}
                    className="relative flex-1 border border-border px-4 py-2 text-center text-sm font-medium"
                  >
                    Messages
                    {unreadCount > 0 && (
                      <span className="absolute -right-1 -top-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-gold px-1 text-[10px] font-bold text-gold-foreground">
                        {unreadCount}
                      </span>
                    )}
                  </Link>
                  <button
                    onClick={() => { handleSignOut(); setOpen(false); }}
                    className="flex-1 bg-gold px-4 py-2 text-center text-sm font-semibold text-gold-foreground"
                  >
                    Sign out
                  </button>
                </>
              ) : (
                <>
                  <Link
                    to="/auth"
                    onClick={() => setOpen(false)}
                    className="flex-1 border border-border px-4 py-2 text-center text-sm font-medium"
                  >
                    Sign in
                  </Link>
                  <Link
                    to="/auth"
                    search={{ mode: "signup" }}
                    onClick={() => setOpen(false)}
                    className="flex-1 bg-gold px-4 py-2 text-center text-sm font-semibold text-gold-foreground"
                  >
                    Join
                  </Link>
                </>
              )}
            </div>
```

Change to:
```tsx
            <div className="mt-2 flex gap-2 border-t border-border pt-3">
              {loading ? null : user ? (
                <>
                  <Link
                    to="/dashboard"
                    onClick={() => setOpen(false)}
                    className="flex-1 border border-border px-4 py-2 text-center text-sm font-medium"
                  >
                    Dashboard
                  </Link>
                  {isAdmin && (
                    <Link
                      to="/admin/verification"
                      onClick={() => setOpen(false)}
                      className="flex-1 border border-border px-4 py-2 text-center text-sm font-medium"
                    >
                      Admin
                    </Link>
                  )}
                  <Link
                    to="/dashboard/messages"
                    onClick={() => setOpen(false)}
                    className="relative flex-1 border border-border px-4 py-2 text-center text-sm font-medium"
                  >
                    Messages
                    {unreadCount > 0 && (
                      <span className="absolute -right-1 -top-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-gold px-1 text-[10px] font-bold text-gold-foreground">
                        {unreadCount}
                      </span>
                    )}
                  </Link>
                  <button
                    onClick={() => { handleSignOut(); setOpen(false); }}
                    className="flex-1 bg-gold px-4 py-2 text-center text-sm font-semibold text-gold-foreground"
                  >
                    Sign out
                  </button>
                </>
              ) : (
                <>
                  <Link
                    to="/auth"
                    onClick={() => setOpen(false)}
                    className="flex-1 border border-border px-4 py-2 text-center text-sm font-medium"
                  >
                    Sign in
                  </Link>
                  <Link
                    to="/auth"
                    search={{ mode: "signup" }}
                    onClick={() => setOpen(false)}
                    className="flex-1 bg-gold px-4 py-2 text-center text-sm font-semibold text-gold-foreground"
                  >
                    Join
                  </Link>
                </>
              )}
            </div>
```

- [ ] **Step 5: Type-check**

Run: `bunx tsc --noEmit`
Expected: no errors referencing `__root.tsx`.

- [ ] **Step 6: Commit**

```bash
git add src/routes/__root.tsx
git commit -m "SiteHeader: add admin-gated Admin link, fix auth-loading race"
```

---

### Task 2: Dashboard sub-nav layout route + FLOWS.md update

**Files:**
- Create: `src/routes/_authenticated/dashboard/route.tsx`
- Modify: `docs/FLOWS.md:82`, `docs/FLOWS.md:142`

**Interfaces:**
- Consumes: nothing from Task 1 (independent file).
- Produces: nothing consumed by Task 1 — these two tasks touch disjoint files and have no code dependency on each other, only a shared testing checklist (Task 3).

- [ ] **Step 1: Create the layout route**

Create `src/routes/_authenticated/dashboard/route.tsx` with this exact content:

```tsx
import { createFileRoute, Link, Outlet } from "@tanstack/react-router";

const SUB_NAV_LINKS = [
  { to: "/dashboard", label: "Profile" },
  { to: "/dashboard/verification", label: "Verification" },
  { to: "/dashboard/portfolio", label: "Portfolio" },
  { to: "/dashboard/messages", label: "Messages" },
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

No `beforeLoad` is needed — this route is a child of `_authenticated/route.tsx`, whose `beforeLoad` (auth check, redirect to `/auth` if signed out) already runs first and is inherited automatically.

- [ ] **Step 2: Regenerate the TanStack Router route tree**

This project's `vite.config.ts` uses `@lovable.dev/vite-tanstack-config`'s bundled `tanstackStart` plugin, which auto-generates `src/routeTree.gen.ts` from the files under `src/routes/` as a Vite build step — there is no separate manual CLI command in this project (confirmed: `src/routeTree.gen.ts` is git-tracked, and every prior route-file addition this session regenerated it in the same commit as the new route, e.g. commit `2f65767` added both `dashboard/portfolio.tsx` and the corresponding `routeTree.gen.ts` update).

Run: `bun run build`

This triggers the plugin's route-tree generation as part of the build. Expected: the build completes, and `src/routeTree.gen.ts` now contains a match for `/_authenticated/dashboard` — confirm with `grep -n "_authenticated/dashboard" src/routeTree.gen.ts` before proceeding.

- [ ] **Step 3: Update `docs/FLOWS.md`'s stale "no nav link" notes**

In `docs/FLOWS.md`, the Admin review panel row (§5, line 82) currently ends with:
```
To test: sign in as `search-rpc-test-admin@rahul-test-buildconnect.dev`, navigate to `/admin/verification`. No nav link exists yet (URL-only for V1, by design).
```
Change the final sentence to:
```
To test: sign in as an admin, click "Admin" in the header nav (visible only to admins).
```

The §11 "Admin login / access" row (line 142) currently reads:
```
| Admin login / access | ⚠️ | `/admin/*` | The `admin` role and `has_role()` check work at the DB/RLS level, and now also gate a real route group — `src/routes/admin/route.tsx`'s `beforeLoad` checks `user_roles` for `admin`, not just that the user is signed in. Still no way to *grant* the admin role from the app itself — that remains a direct SQL statement (see `TODO.md`). **Caveat confirmed 2026-07-15 (external issue report):** there is no "Admin" link anywhere in `__root.tsx`'s header — an admin must manually type `/admin/verification` every time; `useIsAdmin()` exists and works but was never wired into the nav. See `TODO.md`'s consolidated nav-gap item. |
```
Change to:
```
| Admin login / access | ✅ | `/admin/*` | The `admin` role and `has_role()` check work at the DB/RLS level, and gate a real route group — `src/routes/admin/route.tsx`'s `beforeLoad` checks `user_roles` for `admin`, not just that the user is signed in. `SiteHeader` now shows an "Admin" link (via `useIsAdmin()`) when signed in as an admin — fixed 2026-07-16 (`docs/specs/2026-07-16-nav-consolidation.md`). Still no way to *grant* the admin role from the app itself — that remains a direct SQL statement (see `TODO.md`). |
```

- [ ] **Step 4: Type-check**

Run: `bunx tsc --noEmit`
Expected: no errors referencing the new `route.tsx`.

- [ ] **Step 5: Commit**

```bash
git add src/routes/_authenticated/dashboard/route.tsx src/routeTree.gen.ts docs/FLOWS.md
git commit -m "Add persistent dashboard sub-nav (Profile | Verification | Portfolio | Messages)"
```

---

### Task 3: Real browser verification

This task is the spec's 4-point testing checklist, exercised together since the sub-nav (Task 2) and the Admin link (Task 1) are both needed to meaningfully test as an admin navigating the dashboard.

**Try this first, if a real dev server + browser tool is available in this session:**
- [ ] Start the dev server (`bun run dev`) and open it in a real browser (not just curl — this needs to observe rendered UI and click-through behavior).
- [ ] **Signed out**: visit `/`. Confirm no `Admin` link renders anywhere (there's no signed-in nav at all). Visit `/dashboard` directly, confirm the existing redirect-to-`/auth` behavior still works (the new layout route must not interfere with the parent `_authenticated` guard).
- [ ] **Signed in, non-admin contractor**: sign in as a non-admin test account. Confirm no `Admin` link renders in header (desktop and, if testable, the mobile menu). Visit all 4 dashboard pages (`/dashboard`, `/dashboard/verification`, `/dashboard/portfolio`, `/dashboard/messages`) and confirm the sub-nav bar renders on all 4, clicking each link navigates correctly, and only the current page's link is highlighted (specifically: confirm `/dashboard/verification` does NOT also highlight "Profile").
- [ ] **Signed in, admin**: sign in as an admin test account (see `TODO.md` for how one was created this session, or create/grant one following the same pattern). Confirm the `Admin` link renders in the header, confirm clicking it navigates to `/admin/verification`.
- [ ] **Auth-loading-race regression check**: hard-refresh (full page reload, not client-side navigation) while signed in. Confirm the header never visibly flashes the signed-out nav ("Sign in" / "Join the Network") before correctly showing the signed-in nav.

**If no live browser/dev-server access is available in this session:** report which of the above could not be run, and hand back to the human with this exact checklist to run themselves.

Once this passes (either via this session or the human), the plan is complete and ready for the final whole-branch review.
