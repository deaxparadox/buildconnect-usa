# Forgot Password Flow — Design Spec

**Branch:** `feature/forgot-password` (base: `master`)

## Problem

No forgot-password flow exists anywhere in the app (external issue report ISSUE-04, logged 2026-07-15). `supabase.auth.resetPasswordForEmail()` is never called in the codebase (confirmed via grep). A user who forgets their password has no way to recover their account.

## Goal

- A "Forgot password?" link on the sign-in form.
- A request-email step (enter email, receive a reset link).
- A confirmation step (click the link, set a new password).

## Non-Goals

- No custom Supabase Auth email template — the default "Reset Password" template is used as-is; branding customization is a separate, later concern.
- No account-enumeration hardening beyond generic confirmation copy — Supabase's own API behavior for unregistered emails is out of scope to audit here; this spec only ensures the app's own copy doesn't reveal registration status.
- No change to `signInWithPassword`/`signUp`/`signInWithOAuth` — untouched.
- No RLS/database changes — this is entirely Supabase Auth API + frontend routing, no new tables.

## Design

### 1. `src/routes/auth.tsx` — add a `forgot` mode

Current `authSearch` schema:
```tsx
const authSearch = z.object({
  mode: z.enum(["signin", "signup"]).optional().default("signin"),
});
```
Changes to:
```tsx
const authSearch = z.object({
  mode: z.enum(["signin", "signup", "forgot"]).optional().default("signin"),
});
```

A new `handleForgotPassword` submit handler:
```tsx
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
```
(`resetEmailSent` is a new `useState(false)` alongside the existing `email`/`password`/etc. state.)

When `mode === "forgot"`, the component renders (instead of the existing signin/signup form):
- If `!resetEmailSent`: heading "Reset your password", a single Email field, a "Send reset link" submit button (calling `handleForgotPassword`), and a "Back to sign in" link (`to="/auth"`, `search={{ mode: "signin" }}`).
- If `resetEmailSent`: a static confirmation message — "If an account exists for that email, we've sent a password reset link. Check your inbox." — and the same "Back to sign in" link.

The Google button, the `OR` divider, and the full signin/signup form are NOT rendered when `mode === "forgot"` — this mode has its own minimal form only.

On the existing `mode === "signin"` form, add directly below the password field:
```tsx
<div className="text-right">
  <Link
    to="/auth"
    search={{ mode: "forgot" }}
    className="text-sm text-muted-foreground underline hover:text-foreground"
  >
    Forgot password?
  </Link>
</div>
```
This link does NOT render when `isSignup` is true (signup mode has no password-recovery need).

### 2. New route: `src/routes/auth.reset-password.tsx`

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

Note on the `status` state machine: `"checking"` → `"ready"` (valid recovery session found, either via the `PASSWORD_RECOVERY` event or the 1.5s-delayed session-check fallback) or `"checking"` → `"invalid"` (no session found after the fallback delay). The 1.5-second delay is a pragmatic balance — long enough for supabase-js's synchronous-on-init URL parsing to complete, short enough not to feel broken to a real user landing here from a real email link.

## Testing

Real browser click-through, no mocking:

1. Visit `/auth`, confirm "Forgot password?" appears below the password field on sign-in mode, and does NOT appear on sign-up mode.
2. Click it, confirm it navigates to `/auth?mode=forgot` showing only the email field + button (no Google button, no password field).
3. Submit a real test account's email, confirm the confirmation message replaces the form.
4. Retrieve the actual reset email (via Supabase's dashboard auth logs in dev, or a real inbox), click the link, confirm it lands on `/auth/reset-password` showing the new-password form (not the "invalid" state).
5. Submit a new password, confirm success toast + redirect to `/dashboard`.
6. Sign out, confirm sign-in fails with the OLD password and succeeds with the NEW one.
7. Visit `/auth/reset-password` directly with no token (e.g. after clearing cookies/localStorage), confirm the "Link expired or invalid" state renders, and its "Request a new link" button navigates to `/auth?mode=forgot`.

## Global Constraints

- **Human-run, required before step 4 above can work at all**: add `<origin>/auth/reset-password` to Supabase Dashboard → Authentication → URL Configuration → Redirect URLs, for every origin being tested (dev server, and later the production domain). This is a live-dashboard-only setting, not something committable to this repo — same category as the email-confirmation toggle discovered earlier this session.
- No RLS/grant/migration changes — this spec is Supabase Auth API + frontend routing only.
- Secrets unaffected — no new Edge Functions, no server-only secrets involved.
- `docs/FLOWS.md` §1 already has a row for this flow ("Forgot password / reset flow", currently ❌) — update it to ✅ with the new implementation detail in the same commit, rather than adding a duplicate row.
