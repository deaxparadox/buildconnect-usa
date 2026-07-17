# Password Strength Indicator Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a small, text-only password strength indicator to the signup form, no new dependency.

**Architecture:** A pure client-side heuristic function (`getPasswordStrength`) scores the typed password against 5 criteria and maps the score to a Weak/Fair/Good/Strong label, rendered below the password field only on signup.

**Tech Stack:** React 19, TypeScript, Tailwind (standard color utilities, e.g. `text-green-600`, already used elsewhere in this codebase).

## Global Constraints

- No new dependency — pure client-side heuristic, no library (e.g. no `zxcvbn`).
- No change to `minLength={6}` or any Supabase Auth password policy — cosmetic feedback only.
- `docs/FLOWS.md` does not need an update — minor UX addition to an already-documented signup flow.

---

### Task 1: Strength heuristic + indicator UI

**Files:**
- Modify: `src/routes/auth.tsx`

**Interfaces:**
- Produces: nothing consumed elsewhere — this is a leaf UI addition.

The current file is 280 lines. Only two additions are needed: (1) new module-level type/consts/function alongside the existing `ROLES` const (lines 33-41), and (2) a new JSX block inside `AuthPage`'s main (non-forgot) return, directly below the existing password `<Input>` (lines 237-248). Nothing else in the file changes — `authSearch`, the `Route` export, `handleEmail`/`handleForgotPassword`/`handleGoogle`, the `isForgot` early-return block (lines 125-169), and everything else in the main return stay exactly as they are.

- [ ] **Step 1: Add the strength type, labels, colors, and heuristic function**

Directly after the existing `ROLES` const (ends line 41, before `function AuthPage() {` at line 43), add:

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

- [ ] **Step 2: Add the indicator JSX below the password field**

Current (lines 237-248, inside the main return's `<form onSubmit={handleEmail}>`):
```tsx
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
```

Change to (adding the strength-indicator block between the password field's closing `</div>` and the existing `{!isSignup && (` block — the two never render together since one requires `isSignup` true and the other requires it false):
```tsx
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
          {isSignup && password.length > 0 && (
            <p className={`text-xs ${STRENGTH_COLORS[getPasswordStrength(password)]}`}>
              Password strength: {STRENGTH_LABELS[getPasswordStrength(password)]}
            </p>
          )}
          {!isSignup && (
```

- [ ] **Step 3: Type-check**

Run: `bunx tsc --noEmit`
Expected: no errors referencing `auth.tsx`.

- [ ] **Step 4: Commit**

```bash
git add src/routes/auth.tsx
git commit -m "auth.tsx: add password strength indicator on signup"
```

---

### Task 2: Real browser verification

The spec's 6-point testing checklist. This does NOT require any human-only precondition (no admin credentials, no Supabase dashboard config, no real email) — it's purely testing typed input on the public signup form, so this should be fully attemptable if a live dev server + browser tool is available in this session.

- [ ] **If a live dev server + browser tool is available:**
  1. Go to `/auth?mode=signup`. Confirm no strength indicator shows while the password field is empty.
  2. Type a short, all-lowercase password (e.g. `abc`). Confirm it shows "Password strength: Weak" in red.
  3. Type a longer password with more character variety (e.g. `Abc12345`). Confirm the label updates live as characters are typed, progressing through Fair/Good.
  4. Type a password meeting all 5 criteria (e.g. `Abc123!@#456`). Confirm it shows "Password strength: Strong" in green.
  5. Switch to sign-in mode (`/auth?mode=signin`). Confirm no strength indicator ever appears, regardless of what's typed in the password field.
  6. Confirm the existing `minLength={6}` constraint and actual signup submission are unaffected — a weak-but-6+-character password can still be submitted successfully.

- [ ] **If no live browser/dev-server access is available in this session:** report which of the above could not be run, and hand back to the human with this exact checklist.

Once this passes (either via this session or the human), the plan is complete and ready for the final whole-branch review.
