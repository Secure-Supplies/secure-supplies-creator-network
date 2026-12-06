# Production release gates

Do not activate this repository for live commercial operations until every gate is evidenced.

## Deployment and migration provenance
Identify the actual production site and source commit. The repository contains six SQL migrations, but the connected Supabase migration-history query returned no applied records. The current connected Netlify production deploy is secure-supplies-fuel, published 20 October 2026 from an agent-run source ZIP; it is not confirmed to deploy this repository. Do not apply migrations until the live schema baseline is reconciled.

## Security review
The private SSG master index contains the detailed security findings. At a high level, the targeted commerce tables have RLS enabled, but table grants, SECURITY DEFINER function privileges/search_path and migration provenance require remediation and independent review. Two additional tables were flagged by the Supabase advisor for RLS enabled without policies.

## Webhook and commission integrity
Stripe signature validation occurs against the raw body before processing. Unique event keys exist for webhook_events and stripe_commission_entries; conversions have a unique source/transaction key. Commission-entry deduplication and concurrent writers still need review.

The Patreon webhook requires repair: it uses a synthetic event identifier, attempts to insert a conversion with a null offer_id despite a NOT NULL database column, ignores the upsert error and may mark the event processed anyway. Do not treat Patreon conversion ingestion as accepted until tier/offer mapping, error handling and replay tests are complete.

## Finance controls
Draft payout preparation is finance-role gated. Stripe auto-payout code requires verified staff and an explicit humanApproved flag, but it must remain disabled until separately authorised. Scheduled commission finalisation must remain disabled pending explicit owner approval. No payout, transfer, refund, rate change or commission release is authorised by this charter.

## Acceptance tests
1. Valid/invalid signature tests in isolated staging.
2. Duplicate and concurrent event replay: exactly one event/conversion/commission.
3. Refund, partial refund and chargeback tests.
4. Anonymous/authenticated access tests for every sensitive table and RPC.
5. Draft payout preparation test without transfer.
6. Separate approval and anti-self-approval test.
7. Unit, integration, build and E2E suite.
8. Finance sign-off before any production money movement.
