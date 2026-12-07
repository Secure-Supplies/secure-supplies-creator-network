-- Read-only catalog audit. Missing expected tables remain visible as table_exists = false.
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
  (c.oid IS NOT NULL) AS table_exists,
  t.tgname AS trigger_name,
  t.tgenabled AS enabled_code,
  pg_get_triggerdef(t.oid) AS trigger_definition
FROM expected_tables e
LEFT JOIN pg_namespace ns
  ON ns.nspname = 'public'
LEFT JOIN pg_class c
  ON c.relnamespace = ns.oid
 AND c.relname = e.table_name
 AND c.relkind IN ('r', 'p')
LEFT JOIN pg_trigger t
  ON t.tgrelid = c.oid
 AND NOT t.tgisinternal
ORDER BY e.table_name, t.tgname;
