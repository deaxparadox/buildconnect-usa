-- Lock down direct grants on project_likes and project_comments to match
-- reviews' explicit revoke (20260712100000_reviews_table.sql:26). Both
-- tables' original migrations claimed "zero direct grants" in their own
-- comments but never actually issued a revoke -- Supabase auto-grants
-- anon/authenticated on new public-schema tables by default regardless of
-- a migration's own intent (the exact reason reviews' migration added this
-- explicit revoke in the first place). RLS-enabled-with-zero-policies was
-- already blocking every real access path (confirmed via live hostile-
-- client testing against project_comments: direct select/insert/update/
-- delete from anon and from an unrelated authenticated caller all
-- correctly failed) -- so this is not closing a live exploit, it's closing
-- the gap between documented intent ("zero grant") and actual grant-layer
-- state, so the security model this project relies on is actually true,
-- not just incidentally true today.

revoke all on public.project_likes from anon, authenticated;
revoke all on public.project_comments from anon, authenticated;
