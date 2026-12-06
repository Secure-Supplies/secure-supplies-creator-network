import { demoUnavailable, isDemoMode, json } from '../lib/env'
import { hasSupabaseConfig, auditLog } from '../lib/supabase'
import { applyBps } from '../../src/lib/money'
import { evaluatePaymentEvent } from '../lib/stripe/attribution'
import { stripeProviderFromEnv, StripeSignatureError, type StripeProvider } from '../lib/stripe/provider'
import { SupabaseStripeStore, type StripeStore } from '../lib/stripe/store'

/**
 * stripe-webhook — receives Stripe payment events and records
 * affiliate commissions into the Stripe ledger (migration 0005).
 *
 * Security & correctness:
 *  - The Stripe signature is verified against the RAW body before
 *    any parsing or processing. An unverified event creates
 *    NOTHING — no webhook row, no commission.
 *  - Idempotent twice over: webhook_events UNIQUE (source,
 *    external_event_id) and stripe_commission_entries UNIQUE
 *    (stripe_event_id). The same event delivered twice yields
 *    exactly one commission.
 *  - A commission is created ONLY when evaluatePaymentEvent()
 *    confirms a final, paid state (checkout payment_status 'paid'
 *    or payment intent 'succeeded' with amount_received > 0),
 *    an affiliate code resolves to a real affiliate, and a product
 *    line resolves to a configured rate.
 *  - Rates come from stripe_product_line_rates (data), never from
 *    constants in this file.
 */
export interface StripeWebhookDeps {
  store: StripeStore
  provider: StripeProvider
}

function defaultDeps(): StripeWebhookDeps {
  return { store: new SupabaseStripeStore(), provider: stripeProviderFromEnv(false) }
}

export default async (req: Request, deps?: StripeWebhookDeps) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405)

  const rawBody = await req.text()
  const signature = req.headers.get('stripe-signature')

  if (!deps && (isDemoMode() || !hasSupabaseConfig())) {
    return demoUnavailable('Stripe webhook processing')
  }
  const { store, provider } = deps ?? defaultDeps()

  let event
  try {
    event = provider.constructEvent(rawBody, signature)
  } catch (err) {
    if (err instanceof StripeSignatureError) {
      return json({ ok: false, error: 'invalid_signature' }, 401)
    }
    throw err
  }

  const recorded = await store.recordWebhookEvent({
    eventId: event.id,
    eventType: event.type,
    rawPayload: event,
  })
  if (recorded === 'duplicate') {
    return json({ ok: true, duplicate: true, message: 'Event already processed.' })
  }

  const evaluation = evaluatePaymentEvent(event)
  if (evaluation.kind === 'ignore') {
    await store.markWebhookEventProcessed(event.id, evaluation.reason)
    return json({ ok: true, ignored: evaluation.reason })
  }

  if (!evaluation.affiliateCode) {
    await store.markWebhookEventProcessed(event.id, 'no_affiliate_code')
    return json({ ok: true, commission: false, reason: 'no_affiliate_code' })
  }
  if (!evaluation.productLine) {
    await store.markWebhookEventProcessed(event.id, 'no_product_line')
    return json({ ok: true, commission: false, reason: 'no_product_line' })
  }

  const affiliate = await store.findAffiliateByPartnerCode(evaluation.affiliateCode)
  if (!affiliate) {
    await store.markWebhookEventProcessed(event.id, 'unknown_affiliate_code')
    return json({ ok: true, commission: false, reason: 'unknown_affiliate_code' })
  }

  const rates = await store.loadRateTable()
  const rate = rates.get(evaluation.productLine)
  if (!rate) {
    await store.markWebhookEventProcessed(event.id, 'no_rate_configured')
    return json({ ok: true, commission: false, reason: 'no_rate_configured' })
  }

  const commissionMinor = applyBps(evaluation.grossAmountMinor, rate.rateBps)
  const result = await store.recordCommissionEntry({
    stripeEventId: event.id,
    stripeObjectId: evaluation.stripeObjectId,
    affiliateId: affiliate.id,
    tenantId: null,
    productLine: evaluation.productLine,
    currency: evaluation.currency,
    grossAmountMinor: evaluation.grossAmountMinor,
    rateBps: rate.rateBps,
    rateVersion: rate.version,
    commissionAmountMinor: commissionMinor,
  })
  await store.markWebhookEventProcessed(event.id, result === 'duplicate' ? 'duplicate_commission' : undefined)
  if (!deps) {
    await auditLog({
      action: 'stripe_commission_recorded',
      entityTable: 'stripe_commission_entries',
      reason: `event ${event.id}: ${evaluation.productLine} @ ${rate.rateBps}bps = ${commissionMinor} ${evaluation.currency}`,
    })
  }
  return json({
    ok: true,
    commission: result === 'recorded',
    duplicate: result === 'duplicate',
    commissionAmountMinor: commissionMinor,
    currency: evaluation.currency,
    productLine: evaluation.productLine,
  })
}
