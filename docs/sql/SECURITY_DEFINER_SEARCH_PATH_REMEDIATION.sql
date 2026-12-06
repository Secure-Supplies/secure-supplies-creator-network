-- REVIEW-ONLY REMEDIATION PATCH — DO NOT APPLY TO PRODUCTION YET.
-- First reconcile supabase_migrations.schema_migrations with the live schema,
-- establish a reproducible staging baseline, and test the change there.
--
-- Pin pg_temp LAST. PostgreSQL may search the temporary schema first for
-- relation names when pg_temp is omitted from search_path.

ALTER FUNCTION public.current_app_role()
  SET search_path = pg_catalog, public, auth, pg_temp;

ALTER FUNCTION public.is_admin()
  SET search_path = pg_catalog, public, auth, pg_temp;

ALTER FUNCTION public.is_staff()
  SET search_path = pg_catalog, public, auth, pg_temp;

ALTER FUNCTION public.my_affiliate_id()
  SET search_path = pg_catalog, public, auth, pg_temp;

ALTER FUNCTION public.ge_is_tenant_member(uuid)
  SET search_path = pg_catalog, public, auth, pg_temp;

ALTER FUNCTION public.ge_my_tenant_ids()
  SET search_path = pg_catalog, public, auth, pg_temp;

ALTER FUNCTION public.set_updated_at()
  SET search_path = pg_catalog, public, pg_temp;

ALTER FUNCTION public.enforce_single_level_override()
  SET search_path = pg_catalog, public, pg_temp;

-- Post-apply verification (run as a privileged audit role):
-- SELECT p.proname, p.proconfig
-- FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
-- WHERE n.nspname='public' AND p.proname IN
-- ('current_app_role','is_admin','is_staff','my_affiliate_id',
--  'ge_is_tenant_member','ge_my_tenant_ids')
-- ORDER BY p.proname;
-- Confirm each row contains search_path=pg_catalog, public, auth, pg_temp.
