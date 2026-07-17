# Admin AI-Result Readability — Design Spec

**Branch:** `feature/admin-ai-result-readability` (base: `master`)

## Problem

`src/routes/admin/verification/$contractorId.tsx`'s `DocumentRow` renders the AI first-pass check's results verbatim as developer-facing strings: `aiResult.flags.join(", ")` produces raw codes like `doc_type_mismatch`, and `JSON.stringify(aiResult.extracted)` produces raw JSON like `{"name":"MEL'S BUILDERS & DESIGN INC.","license_number":null}`. Found 2026-07-16 during real live verification of the AI-check-per-document fix. This is readable to a developer but looks like broken code to a non-technical admin (Melvin) reviewing real verification submissions.

## Goal

Render the same information as plain English.

## Non-Goals

- No change to the Edge Function (`verify-documents-ai`) that produces these flags/extracted fields — this is a frontend presentation-only fix.
- No change to the underlying data shape stored in `verification_document_ai_results` — untouched.
- No new component or shared constants file — the flag-label map lives directly in `$contractorId.tsx`, matching this file's existing local convention (it already has `SLOT_LABELS` for doc-type labels in the same style).

## Design

Confirmed via direct exploration of `supabase/functions/verify-documents-ai/index.ts`:
- Exactly 3 possible flag values exist (grepped every `flags.push(...)` call): `doc_type_mismatch`, `expired`, `license_number_mismatch`.
- `extracted` (stored as `extraction.extracted_fields`) has exactly 2 keys, both flat nullable strings: `name`, `license_number`. No nesting, no other shape possible (confirmed via the Gemini response schema and the DB insert statement).

### `src/routes/admin/verification/$contractorId.tsx`

Add, near the existing `SLOT_LABELS` const:
```tsx
const FLAG_LABELS: Record<string, string> = {
  doc_type_mismatch: "This document doesn't look like the expected type",
  license_number_mismatch: "License number on the document doesn't match what you typed",
  expired: "This document appears to be expired",
};
```

Change the flags rendering (currently `<p>Flags: {aiResult.flags.join(", ")}</p>`) to a bulleted list of plain-English phrases, falling back to the raw code itself for any flag value not yet in the map (so a future new flag never silently disappears from the UI — it just shows as its raw code until this map is updated, same as today's behavior, rather than crashing or vanishing):
```tsx
{aiResult.flags.length > 0 && (
  <ul className="list-disc pl-4 font-medium text-destructive">
    {aiResult.flags.map((flag) => (
      <li key={flag}>{FLAG_LABELS[flag] ?? flag}</li>
    ))}
  </ul>
)}
```

Change the extracted-fields rendering (currently `<p>Extracted: {JSON.stringify(aiResult.extracted)}</p>`) to:
```tsx
{aiResult.extracted && (
  <div className="mt-1 text-muted-foreground">
    <p>Name found on document: {(aiResult.extracted.name as string | null) ?? "Not found"}</p>
    <p>License number found on document: {(aiResult.extracted.license_number as string | null) ?? "Not found"}</p>
  </div>
)}
```

## Testing

Real browser click-through, no mocking:

1. Open an admin verification detail page for a submission whose AI check has already run and produced flags/extracted data (e.g. re-use Mel's real submission, already confirmed to have `doc_type_mismatch` flags and a real extracted `name`).
2. Confirm the flags render as plain-English bullet points, not raw codes.
3. Confirm the extracted name/license-number render as labeled lines, not raw JSON.
4. Confirm a document with zero flags shows no flags section at all (unchanged existing behavior — `aiResult.flags.length > 0` gate untouched).
5. Confirm a document where `license_number` is `null` (real case, confirmed present in Mel's submission) shows "Not found" rather than the literal word `null` or a blank.

## Global Constraints

- No RLS/grant/migration changes — this reads the same `verification_document_ai_results` data already displayed, unchanged.
- No changes to the Edge Function or the admin RPCs (`admin_get_verification_detail`, etc.) — presentation-only.
- `docs/FLOWS.md` does not need an update — this is a readability fix to an already-documented flow (AI first-pass check), not a change to what's built or its status.
