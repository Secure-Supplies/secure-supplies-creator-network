-- Read-only schema/security preflight for the proposed unverified-agent audit.
-- The proposed row audit expects public.agent_signals.is_verified_agent.
-- Do not select from the target table until its existence, columns, RLS and access
-- controls have been verified. This script makes no schema or privilege changes.

WITH expected_roles(role_name) AS (
    VALUES ('procurement_reviewer'), ('service_role'), ('anon'), ('authenticated')
),
table_state AS (
    SELECT
        to_regclass('public.agent_signals') AS relation_oid,
        EXISTS (
            SELECT 1
            FROM information_schema.columns c
            WHERE c.table_schema = 'public'
              AND c.table_name = 'agent_signals'
              AND c.column_name = 'is_verified_agent'
        ) AS has_is_verified_agent_column
),
role_state AS (
    SELECT e.role_name, (r.oid IS NOT NULL) AS role_exists
    FROM expected_roles e
    LEFT JOIN pg_roles r ON r.rolname = e.role_name
),
policy_state AS (
    SELECT
        COUNT(*)::bigint AS policy_count,
        COALESCE(BOOL_OR(cmd IN ('SELECT', 'ALL')), FALSE) AS has_select_policy
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'agent_signals'
),
privilege_state AS (
    SELECT
        COALESCE(BOOL_OR(grantee = 'procurement_reviewer'), FALSE) AS reviewer_select_grant,
        COALESCE(BOOL_OR(grantee = 'service_role'), FALSE) AS service_select_grant
    FROM information_schema.role_table_grants
    WHERE table_schema = 'public'
      AND table_name = 'agent_signals'
      AND privilege_type = 'SELECT'
)
SELECT
    'public.agent_signals' AS target_object,
    (t.relation_oid IS NOT NULL) AS table_exists,
    t.has_is_verified_agent_column,
    p.policy_count,
    p.has_select_policy,
    g.reviewer_select_grant,
    g.service_select_grant,
    (SELECT role_exists FROM role_state WHERE role_name = 'procurement_reviewer') AS reviewer_role_exists,
    (SELECT role_exists FROM role_state WHERE role_name = 'service_role') AS service_role_exists,
    (SELECT role_exists FROM role_state WHERE role_name = 'anon') AS anon_role_exists,
    (SELECT role_exists FROM role_state WHERE role_name = 'authenticated') AS authenticated_role_exists,
    'ROW_AUDIT_HELD_PENDING_SCHEMA_AND_RLS_VERIFICATION' AS audit_disposition
FROM table_state t
CROSS JOIN policy_state p
CROSS JOIN privilege_state g;
