# Stripe exact Price ID registry

Classification order:
1. Explicit valid product_line metadata.
2. Exact Checkout line-item Price IDs matched to active, verified registry rows
   for the signed event livemode.
3. Unknown IDs remain retryable and create no commission.
4. Mixed product-line baskets are rejected for commission purposes.

The registry does not set rates or create a second ledger. Existing
stripe_product_line_rates and stripe_commission_entries remain canonical.

## Stripe catalogue evidence

A read-only catalogue inspection on 2026-12-05 returned 61 products, 71 prices
and 99 Payment Links, with no additional pages. Six live, active, one-time
Price IDs matched the Extra Tickets / Free Entry Booster products. Their exact
IDs, Product IDs, names and amounts are recorded in migration 0012.

All six rows are seeded inactive and unverified. Catalogue retrieval proves
that the IDs exist; it does not constitute independent finance approval of
their commission classification. Activation requires a second authorised
finance/admin reviewer. No test-mode Price IDs were returned by this live
catalogue read, so none are invented or seeded.

## Runtime controls

- Checkout line items are retrieved from Stripe by Checkout Session ID.
- payment_intent.succeeded must resolve to exactly one Checkout Session.
- Missing Price IDs, missing livemode, Stripe API failures, registry read
  failures, unknown IDs and over-limit line items fail closed with retryable 500.
- Every Price ID in a basket must resolve to the same product line.
- Registry lookup is scoped by livemode, preventing test/live cross-resolution.
- Explicit metadata takes precedence over Price ID lookup.
- Rates remain in stripe_product_line_rates; commissions remain in the existing
  stripe_commission_entries ledger.
- Existing signature verification, event idempotency, reversals and payout
  reconciliation remain unchanged.
- Migration 0012 is a PR artifact only; it has not been applied to Supabase.
- No Stripe products, prices, links, webhooks, Connect accounts or payouts were
  modified.

## Release gates

1. Reconcile migration history and dependencies, including migrations 0007/0008
   and PR #11, before applying any migration.
2. Independently verify the six product classifications and activate only after
   second-person finance review.
3. Obtain exact test-mode Price IDs from Stripe test mode before adding
   livemode=false rows; do not fabricate test fixtures as production evidence.
4. Test metadata-first resolution, single-line baskets, mixed baskets, unknown
   IDs, API failures, retry redelivery, duplicate events and refunds in test mode.
5. Resolve separate payout dual-approval, 14-day age, minimum, per-affiliate
   cap, daily cap and human-review holds before enabling transfers.
