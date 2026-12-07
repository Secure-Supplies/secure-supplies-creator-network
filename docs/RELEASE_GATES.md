# Production release gates

Do not activate this repository for live commercial operations until deployment provenance, database migration history, schema, RLS, grants, webhook integrity, commission reconciliation, staging tests, rollback and owner approval are evidenced.

## Current blockers
- The repository's connected production source and Netlify deploy source have not been conclusively matched.
- Supabase migration-history provenance was unresolved at the last audit.
- The inspected schema contains profiles, affiliate_profiles, referral_links, click_events, conversions, offers, campaigns, webhook_events, audit_logs and ge_* tables. It did not contain the proposed swarm_invitations, agent_signals, lead_status_transitions or verified_commercial_leads tables.
- SQL containing REVOKE/GRANT or DDL is a privilege/schema mutation, not a read-only audit.
- V53–V55 SQL/test proposals remain unverified and must be adapted to actual schema and API contracts.

## Required release sequence
1. Reconcile the actual deployment source and commit.
2. Export and review the live schema, migration history, roles, grants, RLS policies and SECURITY DEFINER functions.
3. Review webhook signature validation, idempotency, refunds, reversals and integer-money invariants.
4. Run unit, adversarial and build tests against the exact PR head.
5. Validate in staging and prepare rollback.
6. Obtain explicit owner approval before production changes.
