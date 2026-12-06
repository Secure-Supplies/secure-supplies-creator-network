# Database migrations: live schema vs repository

**Checked:** 6 December 2026, read-only (`pg_catalog` queries only; nothing was written).
**Project:** Supabase `secure-supplies-creator-network` (`zezunlbiyxstyyvzfecu`, Postgres 17).

## Summary

- Supabase's migration history table is **empty**: every object in the live database was created by hand (SQL editor or scripts), not by `supabase db push`.
- Migrations **0001–0006 are effectively applied**. Their tables, policies, functions and constraints match.
- Migrations **0009, 0010, 0012 and 0013 are NOT applied**.
- The live database has objects **no migration file creates** (below). A fresh database built from this repository therefore cannot reproduce production. In fact, 0005 fails on a fresh database, because it references `ge_tenants`, which no migration creates.
- All Stripe ledger tables are **empty** (0 rows), so applying 0010/0012/0013 carries no data-migration risk today. That stops being true after the first live commission, so reconcile before enabling anything.

## Per-migration status

| File | Live status | Evidence |
|---|---|---|
| 0001_core_schema | Applied | `profiles`, `affiliate_profiles`, `campaigns`, `offers`, `asset_rights`, `creator_applications`, `commission_rules`, `enforce_single_level_override` trigger present |
| 0002_tracking_commerce | Applied | all 21 tables and `trg_*_updated_at` triggers present |
| 0003_rls_policies | Applied | `current_app_role`, `is_admin`, `is_staff`, `my_affiliate_id` present; RLS on every public table |
| 0004_social_inbox | Applied | `social_inbox`, `social_posts`, `social_sync_state` present |
| 0005_stripe_affiliate_autopay | Applied | five `stripe_*` tables, indexes and seed rates (entry_package 30%, book 40%, pro_collection 50%) present |
| 0006_product_lines_membership_other | Applied | widened `product_line` checks present; `membership` 30% v1 seeded |
| 0007 | — | number not used |
| 0008_agent_live_events, 0011_agent_live_hardening | Not applied | exist only on the Agent Live branch (PR #11) |
| 0009_patreon_tier_offer_map | **Not applied** | `patreon_tier_offer_map`, `patreon_webhook_quarantine` absent |
| 0010_stripe_payout_states | **Not applied** | `stripe_payout_items.bank_payout_status`/`transferred_at` and `stripe_commission_entries.reverses_entry_id` absent; status check lacks `transferred`; `idx_stripe_commissions_object_unique` absent |
| 0012_stripe_price_registry | **Not applied** | `stripe_price_registry` absent |
| 0013_stripe_reversal_guard | **Not applied** | `expected_prior_*` columns and `trg_stripe_guard_commission_reversal` absent (needs 0010 first) |

## Live objects with no migration file (drift)

| Object | What it is | Rows |
|---|---|---|
| `ge_tenants`, `ge_tenant_members`, `ge_projects`, `ge_jobs`, `ge_lead_records`, `ge_api_keys`, `ge_suppression_entries` | Growth-engine multi-tenant tables; `stripe_*` tables FK to `ge_tenants` | `ge_tenants`: 0 |
| `ge_is_tenant_member(uuid)`, `ge_my_tenant_ids()` | RLS helper functions for the above | — |
| `patreon_creator_tokens` | Patreon creator OAuth token store; RLS on, no policies (service role only); **not referenced by any code in this repository** | 1 |
| `rls_auto_enable()` | helper function | — |

**Security note on `patreon_creator_tokens`:** it holds a live Patreon access/refresh token in plain columns. Only the service role can read it (RLS on, zero policies), which is acceptable short-term. Find out which system writes it, then either move the secret to Supabase Vault (the `supabase_vault` extension is installed) or document it as owned by that system. This document does not reproduce any token value.

## Observations for finance review (no change made)

- `stripe_product_line_rates` has no row for `other`. Commissions for that line therefore have no rate, so the code fails closed. Confirm this is intended.
- The 0012 price registry seeds six live Price IDs as **inactive** until a second finance reviewer verifies them, as designed.

## Safe order (owner approval needed for each step)

1. **Baseline.** Dump the schema of the drift objects above into `supabase/migrations/0000_baseline_drift.sql` (DDL only, no data, no token values). Make it idempotent (`if not exists`) so it runs first on a fresh database and is a no-op on production.
2. **Record history without re-running SQL.** For the project, run `supabase migration repair --status applied` for 0000 and 0001–0006. This only writes history rows.
3. **Staging first.** Create a Supabase branch (paid, owner decision). Apply 0009 → 0010 → 0012 → 0013 there and run `npm run verify` plus the Stripe test-mode end-to-end flow (Issue #10).
4. **Production.** Only after steps 1–3 pass and PRs #12 → #16 → #21 are merged: apply the same four files in the same order during a quiet window. Keep `STRIPE_AUTOPAY_ENABLED` and `STRIPE_RECONCILE_REPLAY` unset.
5. **Agent Live (0008, 0011).** Renumber if needed when PR #11 is rebased, so file order matches the intended apply order.

Never apply 0013 before 0010: the 0013 trigger reads `reverses_entry_id`, a column that 0010 adds.
