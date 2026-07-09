-- Same defense-in-depth consistency fix as
-- 20260709100050_revoke_conversation_trigger_execute.sql: SECURITY DEFINER
-- trigger functions in this codebase get EXECUTE explicitly revoked from
-- PUBLIC/anon/authenticated, matching the hardened pattern in
-- 20260706120100_security_fixes.sql. Not independently exploitable here
-- either (the function returns `trigger`, so PostgREST never exposes it as
-- an RPC target), but closes the grant at the Postgres level rather than
-- relying on that incidental fact.
revoke execute on function public.update_conversation_last_message_at() from public, anon, authenticated;
