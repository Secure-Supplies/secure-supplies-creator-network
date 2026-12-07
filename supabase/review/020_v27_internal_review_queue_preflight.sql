-- V27 schema preflight only. READ-ONLY: no GRANT, REVOKE, DDL or data access.
-- Run against the Creator Network project before designing any lead-queue migration.
WITH required_objects AS (
    SELECT 'table'::text AS object_type, 'public.verified_commercial_leads'::text AS object_name,
           to_regclass('public.verified_commercial_leads') IS NOT NULL AS object_exists
    UNION ALL
    SELECT 'table', 'public.agent_signals',
           to_regclass('public.agent_signals') IS NOT NULL
    UNION ALL
    SELECT 'table', 'public.ge_lead_records',
           to_regclass('public.ge_lead_records') IS NOT NULL
    UNION ALL
    SELECT 'role', 'procurement_reviewer',
           EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'procurement_reviewer')
    UNION ALL
    SELECT 'role', 'service_role',
           EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role')
),
expected_columns AS (
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'verified_commercial_leads'
      AND column_name IN (
          'verified_lead_id', 'qualification_status', 'qualification_score',
          'company_name', 'buyer_authority', 'contact_route', 'region_status',
          'volume_evidence', 'evidence_provenance', 'authenticated_agent_id',
          'source_signal_id', 'created_at', 'updated_at'
      )
),
lead_table_security AS (
    SELECT c.relrowsecurity AS rls_enabled
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'verified_commercial_leads'
)
SELECT 'required_object' AS check_type, object_type || ':' || object_name AS check_name,
       CASE WHEN object_exists THEN 'present' ELSE 'missing' END AS result
FROM required_objects
UNION ALL
SELECT 'expected_column', column_name, 'present'
FROM expected_columns
UNION ALL
SELECT 'expected_column', expected.column_name, 'missing'
FROM (VALUES
    ('verified_lead_id'), ('qualification_status'), ('qualification_score'),
    ('company_name'), ('buyer_authority'), ('contact_route'), ('region_status'),
    ('volume_evidence'), ('evidence_provenance'), ('authenticated_agent_id'),
    ('source_signal_id'), ('created_at'), ('updated_at')
) AS expected(column_name)
WHERE NOT EXISTS (SELECT 1 FROM expected_columns actual WHERE actual.column_name = expected.column_name)
UNION ALL
SELECT 'rls', 'public.verified_commercial_leads',
       CASE WHEN rls_enabled THEN 'enabled' ELSE 'disabled' END
FROM lead_table_security
UNION ALL
SELECT 'rls', 'public.verified_commercial_leads', 'table_missing'
WHERE NOT EXISTS (SELECT 1 FROM lead_table_security)
UNION ALL
SELECT 'policy', policyname, cmd || ':' || roles::text
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename = 'verified_commercial_leads'
ORDER BY check_type, check_name;
