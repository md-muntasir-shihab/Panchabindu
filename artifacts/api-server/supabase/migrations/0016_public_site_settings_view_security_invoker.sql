-- ============================================================================
-- 0016_public_site_settings_view_security_invoker.sql
-- Enforces security_invoker = true on public.v_public_site_settings to resolve
-- the Supabase Security Definer View linter finding, and revokes direct
-- PostgREST SELECT grants from anon/authenticated (storefront settings are
-- served through the backend API sanitized DTO via service_role).
-- ============================================================================
BEGIN;

ALTER VIEW IF EXISTS public.v_public_site_settings SET (security_invoker = true);

REVOKE ALL ON public.v_public_site_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.site_settings TO service_role;
GRANT SELECT ON public.v_public_site_settings TO service_role;

COMMIT;

-- ============================================================================
-- ROLLBACK SCRIPT (Manual only)
-- ============================================================================
-- BEGIN;
-- ALTER VIEW IF EXISTS public.v_public_site_settings SET (security_invoker = false);
-- GRANT SELECT ON public.v_public_site_settings TO anon, authenticated, service_role;
-- COMMIT;
