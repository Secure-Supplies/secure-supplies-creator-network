-- Read-only catalog verification for commercial and attribution objects.
-- Reports actual objects, columns, constraints, triggers and RLS state.
WITH target_tables(table_name) AS (
  VALUES
    ('profiles'), ('affiliate_profiles'), ('referral_links'), ('click_events'),
    ('attributions'), ('conversions'), ('commission_entries'),
    ('verified_commercial_leads'), ('lead_status_transitions'), ('swarm_invitations')
),
table_state AS (
  SELECT
    t.table_name,
    to_regclass(format('public.%I', t.table_name)) IS NOT NULL AS exists_now,
    COALESCE(c.relrowsecurity, false) AS rls_enabled,
    COALESCE(c.relforcerowsecurity, false) AS rls_forced
  FROM target_tables t
  LEFT JOIN pg_class c ON c.oid = to_regclass(format('public.%I', t.table_name))
),
column_state AS (
  SELECT table_name, string_agg(column_name, ', ' ORDER BY ordinal_position) AS columns
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name IN (SELECT table_name FROM target_tables)
  GROUP BY table_name
),
constraint_state AS (
  SELECT cl.relname AS table_name,
         string_agg(con.conname || ':' || con.contype, ', ' ORDER BY con.conname) AS constraints
  FROM pg_constraint con
  JOIN pg_class cl ON cl.oid = con.conrelid
  JOIN pg_namespace ns ON ns.oid = cl.relnamespace
  WHERE ns.nspname = 'public'
    AND cl.relname IN (SELECT table_name FROM target_tables)
  GROUP BY cl.relname
),
trigger_state AS (
  SELECT cl.relname AS table_name,
         string_agg(trg.tgname, ', ' ORDER BY trg.tgname) AS triggers
  FROM pg_trigger trg
  JOIN pg_class cl ON cl.oid = trg.tgrelid
  JOIN pg_namespace ns ON ns.oid = cl.relnamespace
  WHERE ns.nspname = 'public'
    AND NOT trg.tgisinternal
    AND cl.relname IN (SELECT table_name FROM target_tables)
  GROUP BY cl.relname
)
SELECT
  s.table_name,
  s.exists_now,
  s.rls_enabled,
  s.rls_forced,
  cs.columns,
  ks.constraints,
  ts.triggers
FROM table_state s
LEFT JOIN column_state cs USING (table_name)
LEFT JOIN constraint_state ks USING (table_name)
LEFT JOIN trigger_state ts USING (table_name)
ORDER BY s.table_name;
