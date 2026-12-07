-- Read-only schema/security preflight for evidence-pending provenance review.
-- Intentionally does not expose lead identities, contacts, evidence values, or scores.
WITH expected_columns(column_name) AS (
  VALUES ('verified_lead_id'), ('updated_at'), ('qualification_score'),
         ('qualification_status'), ('next_action'), ('vertical'),
         ('company_name'), ('region_status'), ('evidence_provenance'),
         ('authenticated_agent_id')
),
table_state AS (
  SELECT to_regclass('public.verified_commercial_leads') AS relation_oid
),
column_state AS (
  SELECT c.column_name
  FROM information_schema.columns c
  WHERE c.table_schema = 'public' AND c.table_name = 'verified_commercial_leads'
),
policy_state AS (
  SELECT COUNT(*)::bigint AS policy_count,
         COALESCE(BOOL_OR(cmd IN ('SELECT', 'ALL')), FALSE) AS has_select_policy,
         string_agg(policyname, ', ' ORDER BY policyname) AS policy_names
  FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'verified_commercial_leads'
),
role_state AS (
  SELECT role_name, (r.oid IS NOT NULL) AS role_exists
  FROM (VALUES ('procurement_reviewer'), ('service_role'), ('anon'), ('authenticated')) e(role_name)
  LEFT JOIN pg_roles r ON r.rolname = e.role_name
),
grant_state AS (
  SELECT grantee, bool_or(privilege_type = 'SELECT') AS has_select
  FROM information_schema.role_table_grants
  WHERE table_schema = 'public' AND table_name = 'verified_commercial_leads'
  GROUP BY grantee
)
SELECT
  'public.verified_commercial_leads' AS target_object,
  t.relation_oid IS NOT NULL AS table_exists,
  COALESCE((SELECT array_agg(e.column_name ORDER BY e.column_name)
            FROM expected_columns e
            WHERE NOT EXISTS (SELECT 1 FROM column_state c WHERE c.column_name = e.column_name)),
           ARRAY[]::text[]) AS missing_expected_columns,
  COALESCE((SELECT relrowsecurity FROM pg_class WHERE oid = t.relation_oid), FALSE) AS rls_enabled,
  p.policy_count, p.has_select_policy, p.policy_names,
  (SELECT jsonb_object_agg(role_name, role_exists) FROM role_state) AS expected_roles,
  (SELECT jsonb_object_agg(grantee, has_select) FROM grant_state) AS select_grants,
  'ROW_LEVEL_AUDIT_HELD_PENDING_SCHEMA_RLS_AND_GRANT_VERIFICATION' AS audit_disposition
FROM table_state t CROSS JOIN policy_state p;
