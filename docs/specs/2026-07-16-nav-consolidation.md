# Navigation Consolidation — Design Spec

**Branch:** `feature/nav-consolidation` (base: `master`)

## Problem

Two related navigation gaps, both logged in `TODO.md` from the 2026-07-15 external issue report (ISSUE-01/02/11/20):

1. **No link to the admin panel anywhere in the app.** An admin has to know and type `/admin/verification` directly — confirmed repeatedly this session (every admin-panel test this session navigated there by typed URL).
2. **The 4 authenticated-contractor pages** (`/dashboard`, `/dashboard/verification`, `/dashboard/portfolio`, `/dashboard/messages`) **have no way to reach each other directly** — a contractor has to go back through `/dashboard` (or the header's own `Dashboard`/`Messages` links) to move between them, or type a URL.

## Additional, related bug found during design

`src/routes/__root.tsx:135`'s `SiteHeader` calls `const { user } = useAuth()`, destructuring only `user`, not `loading`. This is an already-documented recurring bug class in this codebase (an auth-loading race that flashes/sticks on the wrong signed-in/out UI during session hydration, previously fixed in `contractor.$slug.tsx` and `contractors.tsx`, but never fixed in `__root.tsx` itself). Since this task edits these exact lines to add the Admin link, the fix is bundled in here rather than left as a separate, still-open TODO item.

## Goal

- An `Admin` link in the header, visible only to users with the `admin` role, when signed in.
- A persistent sub-nav bar (`Profile | Verification | Portfolio | Messages`) visible across all 4 authenticated-contractor pages, letting a contractor move between them directly.
- Fix `SiteHeader`'s auth-loading race in the same edit.

## Non-Goals

- No change to the admin route guard itself (`src/routes/admin/route.tsx`) — it already correctly checks the `admin` role server-side (well, client-side against Postgres) on every load; the new header link is a discoverability aid, not a security boundary (the guard is what actually protects the route).
- No new database tables, RLS policies, or grants — `useIsAdmin()` (`src/hooks/use-is-admin.ts`) already exists and already reads `user_roles` under the same RLS the admin guard itself relies on (`"User views own roles" ON user_roles FOR SELECT USING (auth.uid()=user_id)`) — this task only calls an existing hook, it doesn't touch its query or grants.
- No separate mobile-specific sub-nav implementation — the same sub-nav bar wraps/scrolls on narrow viewports rather than a second, dedicated mobile layout.
- No changes to any of the 4 dashboard sub-pages' own file contents (`dashboard/index.tsx`, `verification.tsx`, `portfolio.tsx`, `messages/index.tsx`, `messages/$conversationId.tsx`) — the sub-nav is added purely via a new parent layout route, per TanStack Router's file-based routing convention.

## Design

### 1. `src/routes/__root.tsx` — `SiteHeader`

Current (relevant lines):
```tsx
function SiteHeader() {
  const [open, setOpen] = useState(false);
  const { user } = useAuth();
  const { count: unreadCount } = useTotalUnreadCount();
  ...
```

Changes:
- `const { user } = useAuth();` → `const { user, loading } = useAuth();`
- Add `const { isAdmin } = useIsAdmin();` (new import: `import { useIsAdmin } from "@/hooks/use-is-admin";`)
- The desktop nav's `{user ? (...) : (...)}` block (currently lines 183-225) becomes `{loading ? null : user ? (...) : (...)}` — while loading, render neither branch (matches the fixed pattern in `contractor.$slug.tsx`/`contractors.tsx`, which render `null` during the loading window rather than guessing).
- Inside the `user ? (...)` branch, insert an `Admin` link between the existing `Dashboard` and `Messages` links, rendered only `{isAdmin && (...)}`:
  ```tsx
  {isAdmin && (
    <Link
      to="/admin/verification"
      className="text-sm font-medium text-foreground/80 hover:text-foreground"
    >
      Admin
    </Link>
  )}
  ```
- Same change mirrored in the mobile menu's signed-in block (currently lines 251-278), using the mobile menu's existing button/link styling (`flex-1 border border-border px-4 py-2 text-center text-sm font-medium`) for consistency with `Dashboard`/`Messages` there, and wrapped in the same `loading ? null : user ? (...) : (...)` gating.

`useIsAdmin()` already has its own `enabled: !!userId` gate internally, so it naturally returns `isAdmin: false` while `user` is still resolving — no additional loading-state handling needed for the Admin link specifically beyond the outer `loading` gate already added for the user/signed-out split.

### 2. New file: `src/routes/_authenticated/dashboard/route.tsx`

A pathless layout route. TanStack Router's file-based routing means any file directly under `_authenticated/dashboard/` (the existing `index.tsx`, `verification.tsx`, `portfolio.tsx`, and the `messages/` subtree) automatically renders as this new route's `<Outlet/>` — no changes needed to those files.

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

Note on `activeOptions={{ exact: l.to === "/dashboard" }}`: without `exact`, `/dashboard`'s link would match as "active" on every sub-page too (since `/dashboard/verification` starts with `/dashboard`), permanently highlighting `Profile` everywhere. Only the `/dashboard` link needs `exact: true` — the other three are already maximally specific leaf paths.

No `beforeLoad` is needed on this new route — auth is already enforced by the parent `_authenticated/route.tsx`'s `beforeLoad`, which this layout route inherits automatically as a child of `_authenticated`.

## Testing

Real browser click-through, no mocking, at each relevant access level (per this project's standing "test at each access level" rule):

1. **Signed out**: visit `/`, confirm no `Admin` link ever renders (there's no signed-in nav at all). Visit `/dashboard` directly, confirm the existing redirect-to-`/auth` behavior is unaffected by the new layout route.
2. **Signed in, non-admin contractor**: confirm no `Admin` link renders in header (desktop + mobile). Visit each of the 4 dashboard pages, confirm the sub-nav bar renders on all 4, confirm clicking each sub-nav link navigates correctly and highlights the correct active link (and only one at a time — specifically confirm `/dashboard/verification` does NOT also highlight `Profile`).
3. **Signed in, admin**: confirm the `Admin` link renders in both desktop and mobile header nav, confirm clicking it navigates to `/admin/verification`.
4. **Auth-loading race regression check**: hard-refresh (not client-side navigation) on a page while signed in, confirm the header never flashes the signed-out nav (Sign in / Join the Network) before correctly showing the signed-in nav — this is the specific race this task fixes.

## Global Constraints

- No RLS/grant changes — `useIsAdmin()`'s existing query and the RLS policy it depends on are unchanged.
- The admin route guard (`src/routes/admin/route.tsx`) remains the actual security boundary; the header link is discoverability only, never a substitute for the guard.
- `docs/FLOWS.md` should be updated in the same commit that adds this (per this project's standing rule that FLOWS.md must never drift more than one commit behind reality) — specifically the existing "Admin login/access" row (currently ⚠️, noting the missing nav link) and any dashboard-navigation row.
