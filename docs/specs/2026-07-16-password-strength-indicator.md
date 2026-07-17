# Password Strength Indicator — Design Spec

**Branch:** `feature/password-strength-indicator` (base: `master`)

## Problem

The signup form (`src/routes/auth.tsx`) has no password strength feedback — only `minLength={6}` as a hard constraint, no visual guidance toward a stronger password (external issue report ISSUE-19, logged 2026-07-15, explicitly flagged low priority/cosmetic).

## Goal

A small, text-only strength indicator below the password field on signup, computed client-side with no new dependency.

## Non-Goals

- No new dependency (e.g. `zxcvbn`) — confirmed via exploration that no password-strength library is currently installed; a simple heuristic is sufficient given this is explicitly low-priority/cosmetic per the external review.
- No change to the actual `minLength={6}` validation or any server-side password policy — purely additive visual feedback.
- No indicator on sign-in or forgot-password modes — only relevant when creating a new password (signup).
- No indicator on the reset-password page's new-password field (`auth_.reset-password.tsx`) — out of scope for this pass; could be a natural follow-up later but isn't part of this fix.

## Design

### `src/routes/auth.tsx`

Add a helper function (module-level, alongside `ROLES`):

```tsx
type PasswordStrength = "weak" | "fair" | "good" | "strong";

const STRENGTH_LABELS: Record<PasswordStrength, string> = {
  weak: "Weak",
  fair: "Fair",
  good: "Good",
  strong: "Strong",
};

const STRENGTH_COLORS: Record<PasswordStrength, string> = {
  weak: "text-red-600",
  fair: "text-orange-600",
  good: "text-yellow-600",
  strong: "text-green-600",
};

function getPasswordStrength(password: string): PasswordStrength {
  let score = 0;
  if (password.length >= 8) score++;
  if (/[a-z]/.test(password)) score++;
  if (/[A-Z]/.test(password)) score++;
  if (/[0-9]/.test(password)) score++;
  if (/[^a-zA-Z0-9]/.test(password)) score++;

  if (score <= 2) return "weak";
  if (score === 3) return "fair";
  if (score === 4) return "good";
  return "strong";
}
```

In `AuthPage`'s main (non-forgot) return, directly below the existing password `<Input>` (and above the "Forgot password?" link, which only renders on sign-in — the strength indicator renders only on signup, so the two never appear together):

```tsx
{isSignup && password.length > 0 && (
  <p className={`text-xs ${STRENGTH_COLORS[getPasswordStrength(password)]}`}>
    Password strength: {STRENGTH_LABELS[getPasswordStrength(password)]}
  </p>
)}
```

No new state needed — `password` is already tracked via existing `useState`, and `getPasswordStrength` is a pure function called directly in the render, recomputed on every keystroke (cheap — 5 regex tests on a short string, no performance concern).

## Testing

Real browser click-through, no mocking:

1. Go to `/auth?mode=signup`. Confirm no strength indicator shows while the password field is empty.
2. Type a short, all-lowercase password (e.g. `abc`). Confirm it shows "Password strength: Weak" in red.
3. Type a longer password with more character variety (e.g. `Abc12345`). Confirm the label updates live as characters are typed, progressing through Fair/Good.
4. Type a password meeting all 5 criteria (e.g. `Abc123!@#456`). Confirm it shows "Password strength: Strong" in green.
5. Switch to sign-in mode (`/auth?mode=signin`). Confirm no strength indicator ever appears, regardless of what's typed in the password field.
6. Confirm the existing `minLength={6}` constraint and actual signup submission behavior are completely unaffected — a "Weak" password can still be submitted successfully as long as it meets the 6-character minimum (this is feedback only, not a new hard requirement).

## Global Constraints

- No new dependency — pure client-side heuristic, no library.
- No change to `minLength={6}` or any Supabase Auth password policy — cosmetic feedback only.
- `docs/FLOWS.md` does not need an update — this is a minor UX addition to an already-documented signup flow, not a status change.
