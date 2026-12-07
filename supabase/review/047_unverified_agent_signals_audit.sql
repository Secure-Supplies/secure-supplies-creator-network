-- Read-only schema/security preflight for the proposed unverified-agent audit.
-- This query intentionally does not select from public.agent_signals because that
-- table has not been established in the verified Creator Network schema.
-- No grants, revokes, DDL, row changes, or fabricated signal records are created.

WITH expected_roles(role_name) AS (
    VALUES ('procurement_reviewer'), ('service_role'), ('anon'), ('authenticated')
),
table_state AS (
    SELECT to_regclass('public.agent_signals') AS relation_oid
),
role_state AS (
    SELECT
        e.role_name,
        (r.oid IS NOT NULL) AS role_exists
    FROM expected_roles e
    LEFT JOIN pg_roles r ON r.rolname = e.role_name
),
policy_state AS (
    SELECT
        COUNT(*)::bigint AS policy_count,
        COALESCE(BOOL_OR(cmd IN ('SELECT', 'ALL')), FALSE) AS has_select_policy
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'agent_signals'
),
privilege_state AS (
    SELECT
        COALESCE(BOOL_OR(grantee = 'procurement_reviewer'), FALSE) AS reviewer_grant_recorded,
        COALESCE(BOOL_OR(grantee = 'service_role'), FALSE) AS service_role_grant_recorded
    FROM information_schema.role_table_grants
    WHERE table_schema = 'public'
      AND table_name = 'agent_signals'
      AND privilege_type = 'SELECT'
)
SELECT
    'public.agent_signals' AS target_object,
    (t.relation_oid IS NOT NULL) AS table_exists,
    p.policy_count,
    p.has_select_policy,
    ps.reviewer_grant_recorded,
    ps.service_role_grant_recorded,
    (SELECT role_exists FROM role_state WHERE role_name = 'procurement_reviewer') AS reviewer_role_exists,
    (SELECT role_exists FROM role_state WHERE role_name = 'service_role') AS service_role_exists,
    (SELECT role_exists FROM role_state WHERE role_name = 'anon') AS anon_role_exists,
    (SELECT role_exists FROM role_state WHERE role_name = 'authenticated') AS authenticated_role_exists,
    'NOT_EXECUTED: row-level unverified-agent listing is held until table, columns, RLS and access are verified' AS audit_status
FROM table_state t
CROSS JOIN policy_state p
CROSS JOIN privilege_state ps;
