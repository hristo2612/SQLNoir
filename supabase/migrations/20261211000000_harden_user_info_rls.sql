-- Harden public.user_info against client-side privilege escalation (self-granting
-- has_license, forging Stripe or revocation columns, or tampering with xp and
-- completed_cases).
--
-- Every legitimate write to public.user_info runs server-side through service_role
-- (Stripe webhook, claim-license, migrate-progress, license-revoke) or through
-- SECURITY DEFINER database functions (handle_new_user trigger on auth.users and
-- increment_user_xp RPC). Browser clients only read their own row.

-- 1. Keep Row Level Security enabled on public.user_info.
ALTER TABLE public.user_info ENABLE ROW LEVEL SECURITY;

-- 2. Drop permissive client INSERT and UPDATE policies on public.user_info.
DROP POLICY IF EXISTS "Users can update own info" ON public.user_info;
DROP POLICY IF EXISTS "Users can create their own info" ON public.user_info;

-- 3. Keep the read-only own-row policy for authenticated users, wrapping
--    auth.uid() in a scalar subselect so Postgres evaluates it once per query.
DROP POLICY IF EXISTS "Users can read own info" ON public.user_info;
CREATE POLICY "Users can read own info"
  ON public.user_info
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = id);

-- 4. Apply least-privilege table grants alongside RLS (defense in depth):
--    - PUBLIC and anon have no privileges on public.user_info.
--    - authenticated has SELECT only (no INSERT, UPDATE, DELETE, TRUNCATE,
--      REFERENCES, or TRIGGER).
--    - service_role retains full table privileges for server routes.
REVOKE ALL ON TABLE public.user_info FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.user_info TO authenticated;
GRANT ALL ON TABLE public.user_info TO service_role;

-- 5. Reinforce least-privilege on public.pending_licenses (server-only table).
ALTER TABLE public.pending_licenses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pending_licenses FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.pending_licenses TO service_role;

-- 6. Tighten function search_path and execute grants on public functions.
ALTER FUNCTION public.update_updated_at() SET search_path = public;
REVOKE EXECUTE ON FUNCTION public.update_updated_at() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_updated_at() TO service_role;

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO service_role;

REVOKE EXECUTE ON FUNCTION public.increment_user_xp(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.increment_user_xp(uuid, text) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.increment_user_xp(uuid, integer, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.increment_user_xp(uuid, integer, text, jsonb) TO authenticated, service_role;

-- Ask PostgREST to reload its schema cache immediately when running on Supabase.
NOTIFY pgrst, 'reload schema';
