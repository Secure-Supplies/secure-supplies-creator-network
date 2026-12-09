# Team Two P2 Audit — Affiliate and Creator Infrastructure

**Audit date:** 2026-12-09  
**Workstream:** Team Two / P2  
**Status:** **PARTIAL — read-only initial audit**  
**Repository:** `Secure-Supplies/secure-supplies-creator-network`  
**Audit mode:** Read-only inspection; no database, repository-main, payment, credential, or spreadsheet mutations.

## Executive assessment

The live Supabase schema contains a developed affiliate, creator, Patreon-event, and Stripe commission/payout data model. The aggregate operational evidence does **not** currently demonstrate a populated affiliate acquisition-to-payment path or affiliate-generated revenue.

The Patreon webhook event ledger is the strongest positive signal: 645 rows were observed, with all 645 recorded as processed, marked signature-verified, carrying distinct external event IDs, and having no recorded processing errors. These are database metadata observations. They do **not** independently prove that the deployed webhook handler verifies the raw request body correctly, rejects stale/replayed requests, or handles concurrent duplicate delivery safely. Source-level implementation and tests remain outstanding.

**Do not treat webhook volume as conversions, sales, commissions, payouts, or revenue.**

## Access and scope

- GitHub repository access was available for read-only repository inspection.
- The Google Sheets connection to the operational register returned `403 PERMISSION_DENIED`. This is recorded strictly as an access limitation. No alternate account, bypass, permission change, or spreadsheet write was attempted.
- Previously inspected register tab names and header rows remain known, but live affiliate/event rows were not accessible and are **not verified in this audit**.
- Supabase read-only inspection was available.
- Supabase schema inventory reported 84 tables across three schemas, including 47 in `public`. This is a schema inventory, not evidence that all tables are active affiliate/payment components.
- No raw Patreon webhook payloads were read. No Patreon token or identity contents were read. No product-line rate values, payment settings, credentials, or secrets were read or copied into this report.

## Live Supabase aggregate findings

The 13 relevant tables identified were:

1. `affiliate_profiles`
2. `commission_entries`
3. `commission_rules`
4. `creator_applications`
5. `patreon_creator_tokens`
6. `patreon_identities`
7. `referral_links`
8. `stripe_commission_entries`
9. `stripe_connect_accounts`
10. `stripe_payout_batches`
11. `stripe_payout_items`
12. `stripe_product_line_rates`
13. `webhook_events`

| Component | Observed aggregate | Assessment |
|---|---:|---|
| `webhook_events` | 645 rows | Processed metadata observed; see qualification below |
| `affiliate_profiles` | 0 rows | Not populated |
| `creator_applications` | 0 rows | Not populated |
| `referral_links` | 0 rows | No recorded referral links |
| `commission_entries` | 0 rows | No recorded commissions in this table |
| `commission_rules` | 1 row (version 1) | Configuration record exists; behavior not yet traced |
| `stripe_product_line_rates` | 4 rows | Configuration records exist; values deliberately not inspected |
| `patreon_creator_tokens` | 1 row | Credential record exists; contents not inspected |
| `patreon_identities` | 1 row | Identity record exists; contents not inspected |
| `stripe_commission_entries` | 0 rows | No recorded Stripe commission entries |
| `stripe_connect_accounts` | 0 rows | No recorded Connect accounts |
| `stripe_payout_batches` | 0 rows | No recorded payout batches |
| `stripe_payout_items` | 0 rows | No recorded payout items |

These counts do not establish that no commercial activity exists outside these tables. They establish only the observed table aggregates at audit time.

## Patreon webhook aggregate reconciliation

Aggregate metadata for the 645 `webhook_events` records showed:

- 645 Patreon-source events.
- 645 distinct external event IDs.
- 645 records with `signature_verified = true`.
- 645 records with `processed_at IS NOT NULL`.
- Zero unprocessed records.
- Zero recorded processing errors.
- Zero missing external event IDs.

Observed event-type distribution:

| Event type | Rows |
|---|---:|
| `members:create` | 27 |
| `members:delete` | 3 |
| `members:pledge:create` | 5 |
| `members:pledge:delete` | 4 |
| `members:pledge:update` | 2 |
| `members:update` | 83 |
| `posts:publish` | 140 |
| `posts:update` | 147 |
| `sync:member` | 234 |
| **Total** | **645** |

**Qualification:** `signature_verified` is an application/database flag. It is not independent evidence of raw-body HMAC verification. Distinct IDs in the current table and a uniqueness constraint on source plus external event ID are positive signals, but do not prove safe concurrent duplicate handling, timestamp freshness, or replay rejection in the actual handler.

The event-type mix includes member, pledge, post, and sync events. These must not be counted as conversions or revenue without an explicit, independently verified attribution path.

## Security and access-control observations

| Area | Observed state | Follow-up |
|---|---|---|
| Row-level security | RLS enabled on all 13 relevant tables | Preserve; review policy intent and coverage |
| Patreon token table | Forced RLS; no ordinary user policies observed | Verify intended service-role access path without exposing credentials |
| Relation grants | Broad `anon` / `authenticated` relation grants appear on most relevant tables | Review least-privilege grants; do not rely on RLS alone |
| Creator application intake | Public INSERT policy with `WITH CHECK (true)` | Verify server-side validation, abuse controls, rate limits, consent and PII handling |
| Payout tables | Admin-controlled write policies observed | Review actual server-side execution and approval boundaries |
| Webhook event writes | Ordinary-user insert policy not observed; admin-read policy observed | Trace trusted ingestion/service-role path in source |
| External event uniqueness | Uniqueness constraint on source and external event ID observed | Test concurrent duplicate delivery and transaction behavior |

These are audit observations, not authorization to modify policies, grants, credentials, commission logic, or payout settings.

## Commercial interpretation

The current evidence supports the following distinctions:

- **Configured:** relevant schema, one commission-rule record, four product-line rate records, Patreon credential/identity records (contents not inspected).
- **Observed processing metadata:** 645 Patreon webhook rows recorded as processed.
- **Not populated in observed tables:** affiliate profiles, creator applications, referral links, commission entries, Stripe Connect accounts, payout batches and payout items.
- **Not established:** attributable sales, verified conversions, commissions earned or paid, payouts completed, affiliate-generated recurring revenue, or a functioning end-to-end affiliate payment engine.

The critical commercial gap is proof of the complete path:

`approved creator onboarding → attributable referral → independently verified conversion → commission calculation → refund/chargeback adjustment → authorized payout`

No step in this path should be inferred solely from the presence of schema or processed webhook rows.

## P2 completion plan — ordered

1. **Locate and inspect the actual Patreon webhook handler.** Identify the deployed entry point, raw-body capture, signature header parsing, HMAC algorithm, secret source, constant-time comparison, error handling, and request-size constraints.
2. **Verify timestamp and replay policy.** Determine whether request timestamps are authenticated, freshness windows are enforced, and stale/replayed deliveries are rejected or safely deduplicated.
3. **Verify idempotency under concurrency.** Trace database uniqueness constraints and transaction boundaries. Add or run offline tests for repeated IDs, concurrent duplicate delivery, conflicting payloads, partial failures, and retry after interruption. Do not run live webhook replay against production.
4. **Reconcile the 645 event records.** Match event IDs/types and processing outcomes to handler logic and Patreon sync behavior using aggregate or redacted identifiers only. Keep events separate from conversions.
5. **Review creator application intake.** Trace public form to server-side validation, consent capture, moderation/admin approval, spam/rate limiting, PII minimization, and secure storage.
6. **Trace commission calculation.** Determine how the current commission-rule and product-line rate records are selected and applied. Review refunds, chargebacks, holds, adjustments, currency/rounding and immutable audit trails. Do not expose rate values or change rates.
7. **Review Stripe Connect and payout safeguards.** Verify test/live separation, account onboarding, ownership/verification gates, admin approval, transfer execution, reconciliation, refunds and failure handling. Do not initiate any payment or alter settings.
8. **Resolve the Sheets access limitation through the owner-authorized connection path.** Do not attempt alternate-account access or permission bypass. Until access is restored, register rows remain unverified.

## Team Two / global accounting boundaries

Team Two's P2 activity and counters remain separate from Jarvis Team One's global 500M portfolio counter.

- `global_verified_cycles = 0 / NOT_ESTABLISHED`.
- `global_verified_conversions = NOT_ESTABLISHED`.
- This audit, its database observations, webhook rows, tests, documentation commits, and future Team Two tasks do not count as global cycles or conversions.
- Team Two may not claim global 500M contribution until a formally approved cross-team integration exists, including a shared durable transactional ledger, authenticated independent ChatGPT and Gemini receipts bound to the same work/run/cycle/branch/HEAD/digests/provenance, acceptance criteria, replay protection, fencing, and atomic exactly-once recording.
- Team One remains on Jarvis Issue #19; Team Two remains on Jarvis Issue #25. Team Two must not modify Team One orchestration, workflows, secrets, runtime, or state.
- Keep the fixed 201-checkpoint harness distinct from the 500M portfolio target. Never convert a test harness into 500M synthetic cycles.
- No paid services, APIs, models, runners, or other spend. Maximum authorized spend: **USD 0.00**.

## Evidence status register

| Evidence item | Status |
|---|---|
| Live schema inventory and 13 relevant table names | VERIFIED |
| Aggregate row counts | VERIFIED |
| Webhook processing metadata and event-type counts | VERIFIED |
| RLS settings, policy definitions and relation ACL observations | VERIFIED |
| Source-level raw-body signature implementation | MISSING |
| Timestamp freshness and replay rejection implementation | MISSING |
| Concurrent idempotency behavior and handler tests | MISSING |
| Full 645-event reconciliation to business outcomes | MISSING |
| Creator application validation and abuse-control review | MISSING |
| Commission/refund/chargeback calculation trace | MISSING |
| Stripe Connect and payout execution-path review | MISSING |
| Live operational-register rows | UNAVAILABLE — Sheets 403 |
| Attributable sales, verified conversions, commissions paid, affiliate revenue | NOT ESTABLISHED |

**Overall P2 result: PARTIAL. Do not mark complete until the missing source-level and operational evidence is independently verified.**

## Change and spend record

This report records the read-only audit. The audit itself made no Supabase writes, no spreadsheet writes, no policy or permission changes, no credential/payment changes, no external outreach, and no production actions. Documentation publication is limited to the explicitly approved feature branch. No merge or deployment is authorized. Spend: **USD 0.00**.
