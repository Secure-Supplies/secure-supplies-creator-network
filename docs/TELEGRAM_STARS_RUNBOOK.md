# Telegram Stars digital checkout — staging runbook

## Current implementation boundary

The existing Telegram webhook is the single Bot API webhook endpoint. It
already validates the X-Telegram-Bot-Api-Secret-Token header and handles
administrator commands. The Stars handler is added to that same endpoint; do
not configure a second webhook URL for the same bot.

The first digital product must be added to telegram_stars_products and its file
uploaded to a private Supabase Storage bucket. The migration intentionally
creates no active products. TELEGRAM_STARS_ENABLED defaults to disabled.

## Server-side Netlify environment variables

Required:
- TELEGRAM_BOT_TOKEN
- TELEGRAM_WEBHOOK_SECRET
- VITE_SUPABASE_URL
- SUPABASE_SERVICE_ROLE_KEY

Feature gate:
- TELEGRAM_STARS_ENABLED=false until staging tests pass and owner approval is given.

Support/terms:
- TELEGRAM_TERMS_URL must point to the approved, publicly accessible terms page.
- TELEGRAM_PAY_SUPPORT_EMAIL defaults to procurement@securesupplies.us.

Keep the bot token, webhook secret and service-role key server-side only.

## Test sequence

1. Apply migration 0008 to a separate staging Supabase project only.
2. Create a private Storage bucket named telegram-digital-products, or use a
   different approved private bucket and set that bucket name in the product row.
3. Upload one approved digital file. Confirm Donatelli LLC owns or has rights to
   sell it.
4. Insert one product row with is_active=false first. Review title, description,
   Stars amount, storage path and terms version.
5. Configure a separate Telegram test bot and staging Netlify environment.
6. Set the webhook to the existing /api/telegram-bot endpoint using a fresh
   secret token. Preserve the existing production webhook until staging is
   independently verified.
7. Set TELEGRAM_STARS_ENABLED=true only in staging.
8. Test /buy, pre_checkout_query, successful_payment, duplicate updates,
   wrong-user/chat payment, amount mismatch, expiry and delivery failure.
9. Confirm a successful payment creates exactly one payment and one entitlement.
   Delivery is granted only after successful_payment, never on pre-checkout.
10. Refund request records are created in the schema, but automated refund
    execution is not implemented in this PR. Do not activate paid sales until
    the owner-approved refund procedure and Telegram refundStarPayment action
    have been implemented and tested.
11. Keep production checkout disabled until the owner approves the product,
    price, terms, refund policy, withdrawal route and release.

## Operational caveats

- Telegram Stars are denominated in XTR, not USD. Do not store them as cents or
  treat them as cash.
- Telegram's documented withdrawal flow may require Fragment and a TON wallet;
  it is not a direct bank deposit. Confirm actual cash conversion and bank
  settlement before relying on it for bills.
- The database payment/charge IDs are unique. External Telegram message
  delivery is at-least-once: a network failure after Telegram accepted a
  message but before the database records delivery can result in a duplicate
  delivery message. The signed file link expires after ten minutes.
- This integration does not calculate or pay affiliate commissions. Do not
  create commissions until funds are actually withdrawn/settled and a separate
  approved commission rule applies.
- No Stripe objects, live charges, automatic payouts or production database
  changes are part of this PR.
