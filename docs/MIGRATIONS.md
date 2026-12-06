# Database migrations: live schema vs repository

**Checked:** 6 December 2026, read-only catalog and aggregate queries only; nothing was written.  
**Project:** Supabase `secure-supplies-creator-network` (`zezunlbiyxstyyvzfecu`, Postgres 17).

## Summary

- The standard Supabase CLI migration-history table `supabase_migrations.schema_migrations` is **absent**: `to_regclass('supabase_migrations.schema_migrations')` returns NULL. Internal `auth.schema_migrations`, `realtime.schema_migrations` and `storage.migrations` tables exist, but they are not the application migration ledger. The Supabase migration-list API consequently returns no application migration records.
- Repository migrations **0001–0006 appear effectively applied** based on live tables, policies, functions, triggers and constraints. This is schema-object evidence, not migration-history evidence.
- Migrations **0009, 0010, 0012 and 0013 are NOT applied**.
- The live database has **47 public tables**. The six checked-in migrations define 39; eight live tables have no corresponding migration in this repository. A fresh database built from this repository cannot reproduce production. In fact, 0005 fails on a fresh database because it references `ge_tenants`, which no migration creates.
- The eight drift tables and associated functions need an authoritative source before any baseline migration is written.
- Financial/attribution table counts were rechecked on 6 December: all affiliate, attribution, commission and payout tables listed below remain empty. `patreon_creator_tokens` contains one row; its value was not read.
- `webhook_events`: 645 total, 645 processed, zero unprocessed, zero processing errors.

## Per-migration status

| File | Live status | Evidence |
|---|---|---|
| 0001_core_schema | Applied by object comparison | `profiles`, `affiliate_profiles`, `campaigns`, `offers`, `asset_rights`, `creator_applications`, `commission_rules`, `enforce_single_level_override` trigger present |
| 0002_tracking_commerce | Applied by object comparison | all 21 tables and `trg_*_updated_at` triggers present |
| 0003_rls_policies | Applied by object comparison | `current_app_role`, `is_admin`, `is_staff`, `my_affiliate_id` present; RLS enabled on all 47 public tables |
| 0004_social_inbox | Applied by object comparison | `social_inbox`, `social_posts`, `social_sync_state` present |
| 0005_stripe_affiliate_autopay | Applied by object comparison | five `stripe_*` tables, indexes and seed rates (entry_package 30%, book 40%, pro_collection 50%) present |
| 0006_stripe_product_lines_membership_other | Applied by object comparison | widened `product_line` checks present; `membership` 30% v1 seeded |
| 0007 | — | number not used |
| 0008_agent_live_events, 0011_agent_live_hardening | Not applied | exist only on the Agent Live branch (PR #11) |
| 0009_patreon_tier_offer_map | **Not applied** | `patreon_tier_offer_map`, `patreon_webhook_quarantine` absent |
| 0010_stripe_payout_states | **Not applied** | `stripe_payout_items.bank_payout_status`/`transferred_at` and `stripe_commission_entries.reverses_entry_id` absent; status check lacks `transferred`; `idx_stripe_commissions_object_unique` absent |
| 0012_stripe_price_registry | **Not applied** | `stripe_price_registry` absent |
| 0013_stripe_reversal_guard | **Not applied** | `expected_prior_*` columns and `trg_stripe_guard_commission_reversal` absent (needs 0010 first) |

## Live objects with no migration file (drift)

| Object | What it is | Rows |
|---|---|---:|
| `ge_tenants`, `ge_tenant_members`, `ge_projects`, `ge_jobs`, `ge_lead_records`, `ge_api_keys`, `ge_suppression_entries` | Growth-engine multi-tenant tables; `stripe_*` tables FK to `ge_tenants` | `ge_tenants`: 0 |
| `ge_is_tenant_member(uuid)`, `ge_my_tenant_ids()` | RLS helper functions for the above | — |
| `patreon_creator_tokens` | Patreon creator OAuth token store; RLS on, FORCE RLS on, no policies; service role only | 1 |
| `rls_auto_enable()` | event-trigger helper function | — |

## P0 security finding — `public.ge_api_keys`

A read-only catalog query found:

- RLS enabled; FORCE RLS false; **no RLS policies**.
- Table ACL: `postgres=arwdDxtm`, `anon=arwdDxtm`, `authenticated=arwdDxtm`, `service_role=arwdDxtm`.
- `arwdDxtm` includes INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES and TRIGGER. RLS does not protect TRUNCATE, REFERENCES or TRIGGER privileges.

Treat the anon/authenticated grants as **P0** until the intended access model is confirmed. Do not assume that RLS enabled with no policies makes this table safe.

Required path:
1. Confirm whether `ge_api_keys` is backend/service-role-only.
2. Recover the authoritative DDL and application dependencies for the GE subsystem.
3. In staging, revoke all table privileges from `anon` and `authenticated`; grant only the minimum required roles after dependency review.
4. Test that anon/authenticated cannot read, write, truncate, create triggers or reference the table, while approved backend workflows continue to work.
5. Review views, RPCs and SECURITY DEFINER functions for indirect exposure.

Do not apply a guessed GRANT/REVOKE migration to production.

## SECURITY DEFINER function review

Six user-callable SECURITY DEFINER functions currently have `proconfig=NULL` (no pinned function search_path) and PUBLIC/anon/authenticated/service_role EXECUTE:

- `current_app_role()`
- `ge_is_tenant_member(uuid)`
- `ge_my_tenant_ids()`
- `is_admin()`
- `is_staff()`
- `my_affiliate_id()`

These may be intentionally called from RLS policies, so do not revoke blindly. In a reviewed migration, pin a safe search_path and schema-qualify every referenced relation/function, then test all RLS paths as anon, authenticated, service_role and postgres.

`rls_auto_enable()` is a separate SECURITY DEFINER event-trigger function with `search_path=pg_catalog`. Its ACL includes PUBLIC/anon/authenticated, but its `event_trigger` return type means it is not a normal PostgREST RPC endpoint. Keep it in the review inventory; do not conflate it with the six user-callable functions.

## Patreon token storage

`patreon_creator_tokens` has RLS enabled, FORCE RLS enabled, no policies, and only postgres/service_role table privileges. It contains one row. Its token values were not read. The migration/repository source does not establish which service owns this table. Identify the writer and either move secrets to Supabase Vault or document the service-role-only ownership and rotation procedure.

## Financial ledger reconciliation

Aggregate-only queries on 6 December returned:

| Table | Rows |
|---|---:|
| `affiliate_profiles` | 0 |
| `referral_links` | 0 |
| `click_events` | 0 |
| `attributions` | 0 |
| `conversions` | 0 |
| `commission_entries` | 0 |
| `stripe_commission_entries` | 0 |
| `stripe_connect_accounts` | 0 |
| `stripe_payout_batches` | 0 |
| `stripe_payout_items` | 0 |

`webhook_events`: 645 total / 645 processed / 0 unprocessed / 0 processing errors.

The six owner-approved Stripe Price objects are active/live one-time USD Prices with the specified amounts, but their linked Stripe Product objects currently report `active=false`. The 0012 registry is not applied. Do not reactivate Products or change live links without explicit owner approval. The 0012 registry seeds the six exact Price IDs as inactive until a second finance reviewer verifies them; keep unknown IDs fail-closed and map all six to `entry_package` only.

`stripe_product_line_rates` has no row for `other`; commissions for that line therefore have no rate and the code fails closed. Confirm this is intended. Do not alter the approved rates: entry_package 3000 bps, membership 3000 bps, book 4000 bps, pro_collection 5000 bps.

## Other security-advisor findings

Current Supabase advisors also report 50 unindexed foreign keys, eight RLS init-plan warnings, 120 multiple-permissive-policy warnings, 21 unused indexes and leaked-password protection disabled. These require table-by-table review; do not mass-drop indexes or collapse policies without access-path tests.

## Safe order (owner approval needed for each step)

1. **Recover provenance.** Identify the original source/owner of the GE and Patreon-token schema (deployment artifact, separate service or manual SQL). Recover exact DDL and dependencies. No migration file should be guessed from the live object names.
2. **Baseline.** Produce a schema-only snapshot for the eight drift tables/functions/triggers/grants (no row data, token values or customer data). Review and turn it into an idempotent baseline only after source ownership is established.
3. **Migration history.** Because `supabase_migrations.schema_migrations` is absent, establish the CLI migration ledger through a controlled, reviewed baseline procedure. Do not fabricate historical rows or rerun already-present DDL.
4. **Staging first.** Create/authorize a Supabase staging project or branch (paid feature; owner approval required). Reproduce the schema, then apply 0009 → 0010 → 0012 → 0013 and run `npm run verify` plus the complete Stripe test-mode lifecycle.
5. **Production.** Only after staging and release evidence pass and PRs #12 → #16 → #21 are merged: apply the same reviewed migration set during an approved quiet window. Keep `STRIPE_AUTOPAY_ENABLED` and `STRIPE_RECONCILE_REPLAY` unset until separately authorized.
6. **Agent Live (0008, 0011).** Keep production Agent Live schema withheld. Validate individual revocable credentials, replay protection, atomic approval+queue, real worker, retries and dead-letter handling in staging before any production migration.

Never apply 0013 before 0010: the 0013 trigger reads `reverses_entry_id`, a column that 0010 adds.

**No production schema, table grants, token values, Stripe products, payment links, transfers, refunds or payouts were changed during this review.**
