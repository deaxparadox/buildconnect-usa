# Admin AI-Result Readability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace raw flag codes and raw JSON in the admin verification detail page with plain-English text.

**Architecture:** A small `FLAG_LABELS` lookup map (matching this file's existing `SLOT_LABELS` local-const convention) translates the 3 known flag codes into phrases; the extracted-fields JSON dump is replaced with two labeled lines for its 2 known keys.

**Tech Stack:** TanStack Start/React 19, TypeScript.

## Global Constraints

- No RLS/grant/migration changes — reads the same `verification_document_ai_results` data already displayed, unchanged.
- No changes to the Edge Function or any admin RPC — presentation-only.
- `docs/FLOWS.md` does not need an update — this is a readability fix to an already-documented flow, not a status change.

---

### Task 1: Plain-English flags + extracted-fields rendering

**Files:**
- Modify: `src/routes/admin/verification/$contractorId.tsx`

**Interfaces:**
- Produces: nothing consumed elsewhere — this is a leaf UI change.

Current file structure around the relevant lines:

```tsx
const SLOT_LABELS: Record<DocType, string> = {
  cslb_license: "CSLB contractor's license",
  qualifying_person_id: "Qualifying person's government ID",
  contractor_bond: "Contractor's bond certificate",
  workers_comp: "Workers' compensation certificate",
  workers_comp_exemption: "Workers' comp exemption declaration",
  general_liability: "General liability certificate",
  business_license: "Local business license",
};

function docLabel(filePath: string) {
  const basename = filePath.split("/").pop() ?? filePath;
  const dashIndex = basename.indexOf("-");
  return dashIndex === -1 ? basename : basename.slice(dashIndex + 1);
}
```

And further down, inside `DocumentRow`'s render (the `aiResult?.status === "done"` block):

```tsx
        {aiResult?.status === "done" && (
          <div>
            {aiResult.flags.length > 0 && (
              <p className="font-medium text-destructive">
                Flags: {aiResult.flags.join(", ")}
              </p>
            )}
            {aiResult.extracted && (
              <p className="mt-1 text-muted-foreground">
                Extracted: {JSON.stringify(aiResult.extracted)}
              </p>
            )}
          </div>
        )}
```

- [ ] **Step 1: Add the `FLAG_LABELS` const**

Add, directly after the existing `SLOT_LABELS` const (before the `docLabel` function):

```tsx
const FLAG_LABELS: Record<string, string> = {
  doc_type_mismatch: "This document doesn't look like the expected type",
  license_number_mismatch: "License number on the document doesn't match what you typed",
  expired: "This document appears to be expired",
};
```

- [ ] **Step 2: Replace the flags rendering**

Change:
```tsx
            {aiResult.flags.length > 0 && (
              <p className="font-medium text-destructive">
                Flags: {aiResult.flags.join(", ")}
              </p>
            )}
```
to:
```tsx
            {aiResult.flags.length > 0 && (
              <ul className="list-disc pl-4 font-medium text-destructive">
                {aiResult.flags.map((flag) => (
                  <li key={flag}>{FLAG_LABELS[flag] ?? flag}</li>
                ))}
              </ul>
            )}
```

- [ ] **Step 3: Replace the extracted-fields rendering**

Change:
```tsx
            {aiResult.extracted && (
              <p className="mt-1 text-muted-foreground">
                Extracted: {JSON.stringify(aiResult.extracted)}
              </p>
            )}
```
to:
```tsx
            {aiResult.extracted && (
              <div className="mt-1 text-muted-foreground">
                <p>Name found on document: {(aiResult.extracted.name as string | null) ?? "Not found"}</p>
                <p>License number found on document: {(aiResult.extracted.license_number as string | null) ?? "Not found"}</p>
              </div>
            )}
```

`aiResult`'s type (`DocumentRow`'s props, declared a few lines above this block) already declares `extracted: Record<string, unknown> | null` — the `as string | null` casts on `.name`/`.license_number` are required by this existing type (both fields are `unknown` until cast) and introduce no new type error.

Nothing else in this file changes — the re-run button logic, the `"in progress"`/`"failed"` branches above this block, the document image/signed-URL rendering, and every other part of `DocumentRow` and `AdminVerificationDetail` stay exactly as they are.

- [ ] **Step 4: Type-check**

Run: `bunx tsc --noEmit`
Expected: no errors referencing `$contractorId.tsx`.

- [ ] **Step 5: Commit**

```bash
git add src/routes/admin/verification/\$contractorId.tsx
git commit -m "Admin verification detail: plain-English flags and extracted fields"
```

---

### Task 2: Real browser verification

The spec's 5-point testing checklist. Be honest about what's actually independently testable here: viewing the admin detail page (regardless of which submission — Mel's real one, or a fresh test submission) requires an authenticated admin session. Creating a NEW test submission (signup, upload documents, submit for review) does NOT require admin auth — but confirming the fix's rendering always does, since that only happens on the admin-only detail page. So this verification realistically needs an admin session either way; there is no path that avoids it entirely.

- [ ] **If an admin session/cookie is somehow already active in this session's browser context, or a live dev server + browser tool is available and admin credentials can be used:**
  1. Open the admin verification detail page for a submission with real AI-check results already present (Mel's real submission is the ideal case — already confirmed this session to have `doc_type_mismatch` flags, a real extracted `name`, and a `null` `license_number`, exercising both the flags list and the "Not found" fallback in one place).
  2. Confirm flags render as plain-English bullet points (e.g. "This document doesn't look like the expected type"), not raw codes like `doc_type_mismatch`.
  3. Confirm the extracted fields render as labeled lines ("Name found on document: ...", "License number found on document: Not found"), not raw JSON.
  4. Confirm a document with zero flags shows no flags section at all.
  5. Confirm the `null` `license_number` case specifically shows "Not found", not the literal word `null` or a blank line.

- [ ] **If no admin session/credentials are available in this session:** report this precondition explicitly rather than skipping silently, and hand back to the human with the exact 5-point checklist above (they can view either Mel's real submission or any other pending/reviewed one they have admin access to).

Once this passes (either via this session or the human), the plan is complete and ready for the final whole-branch review.
