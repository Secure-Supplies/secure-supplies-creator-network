-- Read-only RLS policy catalog audit. Missing tables/policies remain visible.
WITH expected_tables(table_name) AS (
  VALUES
    ('audit_logs'),
    ('profiles'),
    ('referral_links'),
    ('conversions'),
    ('affiliate_profiles'),
    ('ge_lead_records'),
    ('verified_commercial_leads'),
    ('lead_status_transitions'),
    ('swarm_invitations'),
    ('affiliate_links'),
    ('affiliate_conversions')
)
SELECT
  e.table_name,
  (p.tablename IS NOT NULL) AS policy_exists,
  p.policyname,
  p.permissive,
  p.roles,
  p.cmd,
  p.qual AS using_expression,
  p.with_check AS with_check_expression
FROM expected_tables e
LEFT JOIN pg_policies p
  ON p.schemaname = 'public'
 AND p.tablename = e.table_name
ORDER BY e.table_name, p.policyname;
