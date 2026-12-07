-- V32 read-only schema/access preflight for swarm invitation reporting.
-- SELECT-only: no GRANT, REVOKE, migration, or row mutation.
-- The status aggregation is a separate follow-up query, shown below as a comment.

WITH expected_columns(column_name) AS (
  VALUES ('status'), ('target_agent_id'), ('target_channel'), ('updated_at')
),
table_check AS (
  SELECT to_regclass('public.swarm_invitations') AS relation_oid
),
column_check AS (
  SELECT e.column_name,
         EXISTS (
           SELECT 1 FROM information_schema.columns c
           WHERE c.table_schema = 'public'
             AND c.table_name = 'swarm_invitations'
             AND c.column_name = e.column_name
         ) AS present
  FROM expected_columns e
),
role_check AS (
  SELECT r.rolname,
         CASE
           WHEN t.relation_oid IS NULL THEN false
           ELSE has_table_privilege(r.rolname, t.relation_oid, 'SELECT')
         END AS can_select
  FROM pg_roles r CROSS JOIN table_check t
  WHERE r.rolname IN ('procurement_reviewer', 'service_role')
),
policy_check AS (
  SELECT policyname, cmd, roles
  FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'swarm_invitations'
)
SELECT 'table' AS check_type, 'public.swarm_invitations' AS check_name,
       CASE WHEN relation_oid IS NULL THEN 'missing' ELSE 'present' END AS result
FROM table_check
UNION ALL
SELECT 'column', column_name, CASE WHEN present THEN 'present' ELSE 'missing' END
FROM column_check
UNION ALL
SELECT 'role_select', rolname, CASE WHEN can_select THEN 'granted' ELSE 'not_granted' END
FROM role_check
UNION ALL
SELECT 'rls', 'public.swarm_invitations',
       CASE WHEN c.relrowsecurity THEN 'enabled' ELSE 'disabled' END
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname = 'swarm_invitations'
UNION ALL
SELECT 'policy', policyname, cmd || ':' || roles::text
FROM policy_check
ORDER BY check_type, check_name;

-- Run only after table/columns, role privileges, RLS and policies are verified:
-- SELECT status, COUNT(*)::bigint AS invite_count,
--        COUNT(DISTINCT target_agent_id)::bigint AS distinct_target_agents,
--        COUNT(DISTINCT target_channel)::integer AS distinct_channels,
--        MAX(updated_at) AS latest_updated_at
-- FROM public.swarm_invitations
-- GROUP BY status
-- ORDER BY invite_count DESC, latest_updated_at DESC;
