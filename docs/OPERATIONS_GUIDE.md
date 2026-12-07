# Creator Network — Data, Attribution and Release Guide

## System ownership
This repository owns creator/affiliate application code, attribution, campaigns and offers, conversion processing, commission calculations, compliance workflows, and its PostgreSQL data layer. It is not the Jarvis SQLite store or the Agent Network public discovery directory.

## Verified schema baseline
The last inspected connected project is zezunlbiyxstyyvzfecu (PostgreSQL 17). Existing canonical tables include profiles, affiliate_profiles, referral_links, click_events, conversions, offers, campaigns, webhook_events, audit_logs, and existing ge_* tables. referral_links is the affiliate-link table; affiliate_profiles.profile_id is the owner/profile relationship; campaign platform metadata is in campaigns.platforms. Recheck the live schema before relying on this baseline.

The previously inspected schema did not contain swarm_invitations, agent_signals, lead_status_transitions, verified_commercial_leads, commercial_leads, member_subscriptions, or coin_token_ledger. Migration history was unresolved. Absence must be reported as absence, not treated as an empty queue.

## SQL review policy
- Static SQL artifacts are not migrations merely because they have numbered filenames.
- Catalog audits should be read-only, schema-aware, and safe when expected objects are absent.
- CREATE, ALTER, DROP, REVOKE, or GRANT is a schema/privilege mutation and requires a separate reviewed migration, staging baseline, rollback plan, and explicit approval.
- Do not execute 047/048/049 until target relations, columns, roles, RLS policies and grants are independently verified. Drafts include privilege mutations and assume objects not present in the last inspected schema.
- SQL 042's affiliate_links.owner_user_id/platform assumptions do not match the inspected schema.
- SQL 046 platform totals must be reconciled to the real conversions and campaign schema; do not assume affiliate_conversions or ac.platform.

## V53–V55 test proposals
The expanded test_v32_sql_artifacts.py assumes all SQL files 021–049 exist at the repository root. The actual repository uses migration/review directories and contains only selected artifacts. Rewrite structural tests to discover actual intended files and paths; never add placeholder SQL files to satisfy a test. The V55 transition-reason test must call the actual validator with required server-side authorization context and match its real return contract.

## Commercial and release controls
DEMO_MODE=true uses fictional data and mocked side effects. Do not represent demo records as real affiliates, subscribers, customers, conversions, commissions or payments. Stripe/Patreon integrations, production deployment, payout release and historical imports require separate verification. No automated payouts/transfers, commission promises, giveaway/paid-entry promotion, or production schema changes are authorized by a documentation update.

## Release checklist
1. Identify the actual production source commit and deployment target.
2. Reconcile migration provenance and current live schema.
3. Review RLS, grants, SECURITY DEFINER functions and search paths.
4. Verify webhook signatures, idempotency, refund/reversal handling and ledger invariants.
5. Run unit, adversarial, structural and build tests on the exact PR head.
6. Validate in staging, prepare rollback, obtain owner approval, then deploy separately.

## Current review state
PR #40 is the active schema-preflight review branch and remains open/unmerged unless GitHub indicates otherwise. No production Supabase schema, grants, policies, Auth settings, payout, or deployment changes are made by this guide.
