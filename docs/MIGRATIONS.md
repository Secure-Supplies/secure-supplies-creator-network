# Database migration readiness — public summary

**Checked:** 6 December 2026. Read-only catalog and aggregate queries only.  
**Project:** Secure Supplies Creator Network.  
**Production changes:** None.

## Current position

- The repository contains six checked-in application migrations: `0001_core_schema.sql` through `0006_stripe_product_lines_membership_other.sql`.
- Those migrations define 39 public tables; all 39 are present in the current live schema.
- The live database has 47 public tables. Eight additional production objects are outside the checked-in migration set. Their exact names and security-sensitive details are retained in the restricted private engineering tracker, not this public document.
- The standard Supabase CLI application migration-history table is absent. Internal Supabase Auth, Realtime and Storage migration tables are not the application's migration ledger.
- Migrations 0001–0006 therefore appear applied by schema-object comparison, not by a recorded CLI migration history.
- Migrations 0009, 0010, 0012 and 0013 remain unapplied.
- Migration 0005 references a production-only tenant dependency that is not created by 0001–0006. A fresh database cannot be reproduced from this repository alone.

## Financial reconciliation — 6 December 2026

Aggregate-only production queries returned:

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

`webhook_events`: 645 total, 645 processed, zero unprocessed, zero processing errors.

All six owner-approved Stripe Price objects were individually retrieved and confirmed active, live-mode, one-time USD Prices at their specified amounts. Their linked Stripe Product objects currently report inactive. This is not proof of a successful checkout. No product was reactivated, no live payment link was changed and no checkout was attempted.

The six allowlisted Price IDs remain entry-package-only. They must not be mapped to membership, book or Pro Collection. Approved commission rates remain unchanged: entry_package 3000 bps, membership 3000 bps, book 4000 bps, pro_collection 5000 bps. Unknown Price IDs must fail closed.

## Security and performance release hold

Read-only Supabase advisors and catalog inspection identified security and performance items requiring review, including sensitive-table grant posture, RLS policy coverage, SECURITY DEFINER function execution/search_path configuration, Auth leaked-password protection, unindexed foreign keys, RLS initialization plans, unused indexes and overlapping permissive policies.

Exact affected object names, grants, function definitions and other security-sensitive details are held in the restricted private engineering tracker. They are intentionally omitted from this public document.

Do not mass-change RLS policies or indexes. Classify each finding, test anon/authenticated/service-role behavior and query plans in staging, and capture before/after advisor evidence before any production release.

## Required migration sequence

1. Recover authoritative DDL and ownership for production-only schema objects. Do not infer migrations from live table names.
2. Produce a schema-only snapshot. Exclude row data, credentials, tokens and customer information.
3. Establish a reproducible staging baseline that includes the six checked-in migrations and the recovered production-only schema.
4. Establish the Supabase CLI migration ledger through a reviewed baseline procedure. Do not fabricate historical records or rerun existing DDL.
5. Apply pending migrations to staging in dependency order: 0009, 0010, 0012, then 0013. Do not apply 0013 before 0010.
6. Run the complete test-mode attribution, conversion, commission, refund/dispute, transfer and reconciliation lifecycle. Keep live transfers, refunds and payouts disabled.
7. Keep production Agent Live schema withheld until staging validates individual revocable credentials, replay protection, atomic approval/queue, real worker, retries and dead-letter handling.
8. Capture schema diff, tests, before/after advisors, backup/rollback plan and exact release SHA. Require explicit owner approval and an approved production release window.

## No production mutation

This review used read-only queries and repository inspection only. No production schema, grants, RLS, migrations, tokens, Stripe Products, Prices, payment links, transfers, refunds or payouts were changed.
