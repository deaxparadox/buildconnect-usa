-- This project is on Supabase's pre-cutover "auto-expose new tables"
-- default: every new public-schema table silently gets a table-level
-- GRANT to anon/authenticated regardless of what the migration says.
-- verification_document_ai_results was designed for zero access at the
-- grant layer (not merely zero RLS policies) -- close that gap for real.
revoke all on public.verification_document_ai_results from anon, authenticated;
