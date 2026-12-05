# Stripe Price Registry

The registry provides a verified fallback for Stripe Checkout Sessions whose
product_line metadata is absent. Resolution priority remains:

1. Explicit, valid metadata.product_line (and existing compatibility metadata).
2. payment_link ID matched to an active, verified row in stripe_price_registry.
3. No product line means no commission. The webhook records no_product_line.

The registry does not set commission rates. The existing
stripe_product_line_rates table remains the sole live rate source. It does not
create a second commission ledger, alter Stripe objects, create Payment Links,
or initiate payouts.

## Registry activation requirements

No registry rows are seeded because actual Stripe Payment Link IDs and Price IDs
must be read from the Stripe Dashboard and independently checked against the
product catalogue before classification is enabled. Do not guess IDs from URLs.

For each verified checkout product, record:
- the exact plink_ ID from Stripe;
- the exact price_ ID, if applicable;
- the approved product line and a human-readable label;
- currency and amount in minor units when confirmed.

Rows are inert by default (active=false). The database rejects activation unless
both verified_at and verified_by are present. Only administrators can read
the table through client RLS; writes are reserved for the controlled database
administration path. The webhook's service-role store reads only active,
verified mappings.

## Safety / reconciliation

- Metadata always takes precedence over the registry.
- Unknown, inactive, or unverified Payment Links do not earn a commission.
- Rates continue to load from stripe_product_line_rates; no code fallback is
  used in live mode.
- Existing webhook signature verification, event idempotency, canonical
  payment-intent deduplication, refund/dispute reversals, and payout approval
  gates remain unchanged.
- The migration is a PR artifact only. It has not been applied to Supabase.
- No Stripe Payment Link, Product, Price, webhook, Connect account, or payout
  object is created or modified by this work.

## Verification before activation

1. Reconcile this migration with the complete deployed migration history.
2. Independently verify each Stripe ID and its product line in the Stripe Dashboard.
3. Insert rows inactive, review them, then activate only after a second-person check.
4. Send a test-mode Checkout Session with and without metadata; verify the registry
   fallback creates at most one commission and uses the approved DB rate.
5. Confirm unknown/unverified IDs are marked no_product_line.
