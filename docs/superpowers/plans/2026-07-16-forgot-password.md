# Forgot Password Flow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a working forgot-password flow — a "Forgot password?" link on sign-in, a request-email step, and a confirmation step that lets the user set a new password.

**Architecture:** `/auth` gains a third `mode=forgot` alongside its existing `signin`/`signup` toggle, rendering a minimal email-only form that calls `supabase.auth.resetPasswordForEmail()`. A new route, `/auth/reset-password`, handles the email link's redirect target — it listens for Supabase's `PASSWORD_RECOVERY` auth event and lets the user set a new password via `supabase.auth.updateUser()`.

**Tech Stack:** TanStack Start/React 19, TanStack Router, Supabase Auth (`resetPasswordForEmail`, `updateUser`, `onAuthStateChange`).

## Global Constraints

- No RLS/grant/migration changes — this is Supabase Auth API + frontend routing only.
- No new Edge Functions or secrets.
- **Human-run, required before Task 3 can work at all**: add `<origin>/auth/reset-password` to Supabase Dashboard → Authentication → URL Configuration → Redirect URLs, for every origin being tested. No agent in this session has dashboard access to do this.
- `docs/FLOWS.md`'s existing ❌ row for this flow (§1, line 33) must be updated to ✅ in the same commit as Task 2 — not a separate commit.

---

### Task 1: `/auth` — add the "forgot" mode

**Files:**
- Modify: `src/routes/auth.tsx` (full file, 204 lines)

**Interfaces:**
- Produces: a `mode=forgot` search-param state on the existing `/auth` route. Task 2's new route links back to `/auth` with `search={{ mode: "forgot" }}` on its "invalid link" error state — Task 2 depends on this mode existing, so Task 1 must land first.

The current file's full content, in this session's own read of it, is 204 lines. Only the `authSearch` schema and the `AuthPage` component change — the `ROLES` array and the `Route` export's `head()`/`validateSearch` wiring are unchanged (`validateSearch: authSearch` still works unmodified since it references the schema by name, not by its literal contents).

- [ ] **Step 1: Update the search schema**

Current:
```tsx
const authSearch = z.object({
  mode: z.enum(["signin", "signup"]).optional().default("signin"),
});
```

Change to:
```tsx
const authSearch = z.object({
  mode: z.enum(["signin", "signup", "forgot"]).optional().default("signin"),
});
```

- [ ] **Step 2: Replace the entire `AuthPage` function**

Replace the whole `function AuthPage() { ... }` block (currently lines 43-204) with:

```tsx
function AuthPage() {
  const { mode } = Route.useSearch();
  const navigate = useNavigate();
  const isSignup = mode === "signup";
  const isForgot = mode === "forgot";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState("contractor");
  const [loading, setLoading] = useState(false);
  const [resetEmailSent, setResetEmailSent] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) navigate({ to: "/dashboard" });
    });
  }, [navigate]);

  async function handleEmail(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      if (isSignup) {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: window.location.origin,
            data: { full_name: fullName, role },
          },
        });
        if (error) throw error;
        toast.success("Account created. Welcome aboard.");
        navigate({ to: "/dashboard" });
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        toast.success("Welcome back.");
        navigate({ to: "/dashboard" });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotPassword(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/auth/reset-password`,
      });
      if (error) throw error;
      setResetEmailSent(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send reset link");
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogle() {
    setLoading(true);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/dashboard` },
      });
      if (error) {
        toast.error(error.message || "Google sign-in failed");
        setLoading(false);
      }
      // On success, Supabase redirects the browser to Google and back — nothing more to do here.
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Google sign-in failed");
      setLoading(false);
    }
  }

  if (isForgot) {
    return (
      <div className="container-app flex min-h-[80vh] items-center justify-center py-16">
        <div className="w-full max-w-md border border-border bg-card p-8">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center bg-gold text-gold-foreground">
              <HardHat className="h-5 w-5" />
            </div>
            <span className="font-display text-lg font-bold uppercase tracking-tight">
              Build<span className="text-gold">Connect</span>
            </span>
          </div>
          <h1 className="mt-6 font-display text-3xl font-bold uppercase">Reset your password</h1>

          {resetEmailSent ? (
            <p className="mt-4 text-sm text-muted-foreground">
              If an account exists for that email, we've sent a password reset link. Check your inbox.
            </p>
          ) : (
            <>
              <p className="mt-2 text-sm text-muted-foreground">
                Enter your email and we'll send you a link to reset your password.
              </p>
              <form onSubmit={handleForgotPassword} className="mt-6 space-y-4">
                <div>
                  <Label htmlFor="email">Email</Label>
                  <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
                </div>
                <Button type="submit" className="w-full bg-gold text-gold-foreground hover:bg-gold/90" disabled={loading}>
                  {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Send reset link
                </Button>
              </form>
            </>
          )}

          <p className="mt-6 text-center text-sm text-muted-foreground">
            <Link to="/auth" search={{ mode: "signin" }} className="font-medium text-foreground underline">
              Back to sign in
            </Link>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="container-app flex min-h-[80vh] items-center justify-center py-16">
      <div className="w-full max-w-md border border-border bg-card p-8">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center bg-gold text-gold-foreground">
            <HardHat className="h-5 w-5" />
          </div>
          <span className="font-display text-lg font-bold uppercase tracking-tight">
            Build<span className="text-gold">Connect</span>
          </span>
        </div>
        <h1 className="mt-6 font-display text-3xl font-bold uppercase">
          {isSignup ? "Join the network" : "Welcome back"}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {isSignup
            ? "Create your professional profile in minutes."
            : "Sign in to your BuildConnect account."}
        </p>

        <Button
          type="button"
          variant="outline"
          className="mt-6 w-full"
          onClick={handleGoogle}
          disabled={loading}
        >
          <svg className="mr-2 h-4 w-4" viewBox="0 0 24 24">
            <path fill="#4285f4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
            <path fill="#34a853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
            <path fill="#fbbc04" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
            <path fill="#ea4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
          </svg>
          Continue with Google
        </Button>

        <div className="my-6 flex items-center gap-3 text-xs text-muted-foreground">
          <div className="h-px flex-1 bg-border" />
          <span>OR</span>
          <div className="h-px flex-1 bg-border" />
        </div>

        <form onSubmit={handleEmail} className="space-y-4">
          {isSignup && (
            <>
              <div>
                <Label htmlFor="name">Full name</Label>
                <Input id="name" autoComplete="name" required value={fullName} onChange={(e) => setFullName(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="role">I am a…</Label>
                <Select value={role} onValueChange={setRole}>
                  <SelectTrigger id="role"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {ROLES.map((r) => (
                      <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </>
          )}
          <div>
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              type="password"
              autoComplete={isSignup ? "new-password" : "current-password"}
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          {!isSignup && (
            <div className="text-right">
              <Link
                to="/auth"
                search={{ mode: "forgot" }}
                className="text-sm text-muted-foreground underline hover:text-foreground"
              >
                Forgot password?
              </Link>
            </div>
          )}
          <Button type="submit" className="w-full bg-gold text-gold-foreground hover:bg-gold/90" disabled={loading}>
            {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {isSignup ? "Create account" : "Sign in"}
          </Button>
        </form>

        <p className="mt-6 text-center text-sm text-muted-foreground">
          {isSignup ? "Already have an account?" : "New to BuildConnect?"}{" "}
          <Link
            to="/auth"
            search={{ mode: isSignup ? "signin" : "signup" }}
            className="font-medium text-foreground underline"
          >
            {isSignup ? "Sign in" : "Join the network"}
          </Link>
        </p>
      </div>
    </div>
  );
}
```

Note: the `email`/`password`/`fullName`/`role`/`loading` state and the `handleEmail`/`handleGoogle` functions are otherwise byte-identical to the current file — only `isForgot`, `resetEmailSent`, `handleForgotPassword`, the early `isForgot` return block, and the `{!isSignup && (...)}` "Forgot password?" link are new. No other route file, import, or component in this codebase references `AuthPage` or `authSearch` directly, so this is a self-contained change.

- [ ] **Step 3: Type-check**

Run: `bunx tsc --noEmit`
Expected: no errors referencing `auth.tsx`.

- [ ] **Step 4: Commit**

```bash
git add src/routes/auth.tsx
git commit -m "auth.tsx: add forgot-password request mode"
```

---

### Task 2: New reset-password route + FLOWS.md update

**Files:**
- Create: `src/routes/auth.reset-password.tsx`
- Modify: `docs/FLOWS.md:33`

**Interfaces:**
- Consumes: `/auth?mode=forgot` (Task 1's new mode) as the link target on this route's "invalid link" error state.
- Produces: nothing consumed elsewhere — this is a terminal route (the end of the flow).

- [ ] **Step 1: Create the reset-password route**

Create `src/routes/auth.reset-password.tsx` with this exact content:

```tsx
import { useEffect, useState } from "react";
import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/auth/reset-password")({
  ssr: false,
  head: () => ({
    meta: [{ title: "Reset password — BuildConnect USA" }],
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const [status, setStatus] = useState<"checking" | "ready" | "invalid">("checking");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setStatus("ready");
    });
    // The recovery link's session may already be established by the time this
    // component mounts (supabase-js parses the URL fragment synchronously on
    // client init) -- if so, the PASSWORD_RECOVERY event above already fired
    // before this listener was attached, so a plain session check is also
    // needed as a fallback, not just the event.
    const timeout = setTimeout(() => {
      supabase.auth.getSession().then(({ data }) => {
        setStatus((current) => (current === "checking" ? (data.session ? "ready" : "invalid") : current));
      });
    }, 1500);
    return () => {
      sub.subscription.unsubscribe();
      clearTimeout(timeout);
    };
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirmPassword) {
      toast.error("Passwords don't match");
      return;
    }
    setSubmitting(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      toast.success("Password updated");
      navigate({ to: "/dashboard" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update password");
    } finally {
      setSubmitting(false);
    }
  }

  if (status === "checking") {
    return (
      <div className="container-app flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (status === "invalid") {
    return (
      <div className="container-app flex min-h-[60vh] flex-col items-center justify-center text-center">
        <h1 className="font-display text-2xl font-bold uppercase">Link expired or invalid</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This password reset link no longer works. Request a new one below.
        </p>
        <Link
          to="/auth"
          search={{ mode: "forgot" }}
          className="mt-6 inline-flex items-center justify-center bg-gold px-4 py-2 text-sm font-semibold text-gold-foreground"
        >
          Request a new link
        </Link>
      </div>
    );
  }

  return (
    <div className="container-app flex min-h-[80vh] items-center justify-center py-16">
      <div className="w-full max-w-md border border-border bg-card p-8">
        <h1 className="font-display text-3xl font-bold uppercase">Set a new password</h1>
        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <Label htmlFor="password">New password</Label>
            <Input
              id="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="confirmPassword">Confirm password</Label>
            <Input
              id="confirmPassword"
              type="password"
              autoComplete="new-password"
              required
              minLength={6}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </div>
          <Button type="submit" className="w-full bg-gold text-gold-foreground hover:bg-gold/90" disabled={submitting}>
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Update password
          </Button>
        </form>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Regenerate the TanStack Router route tree**

Same approach already established and working in this session's nav-consolidation plan (`docs/superpowers/plans/2026-07-16-nav-consolidation.md` Task 2, Step 2) — this project's `tanstackStart` Vite plugin auto-generates `src/routeTree.gen.ts` as a build step; there is no separate manual CLI command.

Run: `bun run build`

Expected: the build completes, and `src/routeTree.gen.ts` now contains a match for `/auth/reset-password` — confirm with `grep -n "auth/reset-password" src/routeTree.gen.ts` before proceeding.

- [ ] **Step 3: Update `docs/FLOWS.md`'s stale ❌ row**

Current (line 33):
```
| Forgot password / reset flow | ❌ | — | Confirmed 2026-07-15 (external issue report): `supabase.auth.resetPasswordForEmail()` is never called anywhere in the app, and there's no "Forgot password?" link, route, or form. A real user who forgets their password today has no self-service recovery path. See `TODO.md`. |
```

Change to:
```
| Forgot password / reset flow | ✅ | `/auth?mode=forgot`, `/auth/reset-password` | Fixed 2026-07-16 (`docs/specs/2026-07-16-forgot-password.md`). "Forgot password?" link on sign-in leads to a minimal email-only form (`resetPasswordForEmail()`), which emails a link to `/auth/reset-password` — that route listens for Supabase's `PASSWORD_RECOVERY` auth event and lets the user set a new password via `updateUser()`. Requires the redirect URL to be allowlisted in Supabase Dashboard → Authentication → URL Configuration for whichever origin is in use. |
```

- [ ] **Step 4: Type-check**

Run: `bunx tsc --noEmit`
Expected: no errors referencing `auth.reset-password.tsx`.

- [ ] **Step 5: Commit**

```bash
git add src/routes/auth.reset-password.tsx src/routeTree.gen.ts docs/FLOWS.md
git commit -m "Add reset-password route, mark forgot-password flow done in FLOWS.md"
```

---

### Task 3: Human-run live verification (not a subagent task)

This task cannot be executed by any agent this session — it requires a human to (1) add the redirect URL to the Supabase Dashboard first, and (2) read a real email that arrives in an inbox. Neither is available to an agent here. Present this checklist to the human once Tasks 1-2 are complete and reviewed:

- [ ] Add `<origin>/auth/reset-password` to Supabase Dashboard → Authentication → URL Configuration → Redirect URLs, for whichever origin you're testing against.
- [ ] Visit `/auth`, confirm "Forgot password?" appears below the password field on sign-in mode, and does NOT appear on sign-up mode.
- [ ] Click it, confirm it navigates to `/auth?mode=forgot` showing only the email field + button (no Google button, no password field).
- [ ] Submit a real test account's email, confirm the confirmation message replaces the form.
- [ ] Retrieve the actual reset email (via Supabase's dashboard auth logs in dev, or a real inbox), click the link, confirm it lands on `/auth/reset-password` showing the new-password form (not the "invalid" state).
- [ ] Submit a new password, confirm success toast + redirect to `/dashboard`.
- [ ] Sign out, confirm sign-in fails with the OLD password and succeeds with the NEW one.
- [ ] Visit `/auth/reset-password` directly with no token (e.g. after clearing cookies/localStorage), confirm the "Link expired or invalid" state renders, and its "Request a new link" button navigates to `/auth?mode=forgot`.

Once this passes, the plan is complete and ready for the final whole-branch review.
