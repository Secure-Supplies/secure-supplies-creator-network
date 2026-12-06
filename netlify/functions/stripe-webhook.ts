import { demoUnavailable, isDemoMode, json } from '../lib/env'
import { hasSupabaseConfig, auditLog } from '../lib/supabase'
import { applyBps } from '../../src/lib/money'
import { evaluatePaymentEvent, evaluateRefundEvent } from '../lib/stripe/attribution'
import { stripeProviderFromEnv, StripeSignatureError, type StripeProvider } from '../lib/stripe/provider'
import { SupabaseStripeStore, type StripeStore } from '../lib/stripe/store'

/**
 * stripe-webhook — receives Stripe payment events and records
 * affiliate commissions into the Stripe ledger (migration 0005),
 * and refund/dispute events that reverse them.
 *
 * Security & correctness:
 *  - The Stripe signature is verified against the RAW body before
 *    any parsing or processing. An unverified event creates
 *    NOTHING — no webhook row, no commission.
 *  - Idempotent twice over: webhook_events UNIQUE (source,
 *    external_event_id) and stripe_commission_entries UNIQUE
 *    (stripe_event_id). The same event delivered twice yields
 *    exactly one commission — and exactly one reversal.
 *  - A commission is created ONLY when evaluatePaymentEvent()
 *    confirms a final, paid state (checkout payment_status 'paid'
 *    or payment intent 'succeeded' with amount_received > 0),
 *    an affiliate code resolves to a real affiliate, and a product
 *    line resolves to a configured rate.
 *  - Rates come from stripe_product_line_rates (data), never from
 *    constants in this file. A missing or unreadable rate table
 *    fails the event (500, retryable) — it never falls back to
 *    hard-coded defaults in live mode.
 *  - Refunds and disputes reverse commissions in the SAME ledger:
 *    charge.refunded (incremental over previously reversed gross,
 *    because amount_refunded is cumulative), charge.dispute.created
 *    (full amount), charge.dispute.closed won (reinstatement).
 *  - A failed event is recorded with its error and NO processed_at,
 *    so a Stripe redelivery retries it instead of being dismissed
 *    as a duplicate.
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

  try {
    return await processEvent(event, store, provider, deps)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'processing_failed'
    await store.markWebhookEventFailed(event.id, message)
    return json({ ok: false, error: 'processing_failed', detail: message }, 500)
  }
}

async function processEvent(
  event: { id: string; type: string; livemode?: boolean; data: { object: Record<string, unknown> } },
  store: StripeStore,
  provider: StripeProvider,
  deps: StripeWebhookDeps | undefined,
) {
  // Refund / dispute path first: these event types are never
  // commissionable, and evaluatePaymentEvent would ignore them.
  const refund = evaluateRefundEvent(event)
  if (refund.kind !== 'ignore') {
    return processRefundEvent(event, refund, store, deps)
  }
  if (!refund.reason.startsWith('not_a_refund_event:')) {
    // A refund/dispute event with no action (lost dispute, zero
    // refund): record the specific reason, not the generic
    // unsupported-type label evaluatePaymentEvent would give it.
    await store.markWebhookEventProcessed(event.id, refund.reason)
    return json({ ok: true, ignored: refund.reason })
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
  let resolvedProductLine = evaluation.productLine
  if (!resolvedProductLine) {
    const checkout = await provider.retrieveCheckoutPriceIds(event)
    const resolution = await store.resolveProductLineByPriceIds(checkout.priceIds, checkout.livemode)
    if (resolution.kind === 'unmapped') throw new Error('stripe_price_registry_unmapped_price_ids')
    if (resolution.kind === 'mixed') {
      await store.markWebhookEventProcessed(event.id, 'mixed_product_lines_no_commission')
      return json({ ok: true, commission: false, reason: 'mixed_product_lines_no_commission' })
    }
    resolvedProductLine = resolution.productLine
  }

  const affiliate = await store.findAffiliateByPartnerCode(evaluation.affiliateCode)
  if (!affiliate) {
    await store.markWebhookEventProcessed(event.id, 'unknown_affiliate_code')
    return json({ ok: true, commission: false, reason: 'unknown_affiliate_code' })
  }

  const rates = await store.loadRateTable()
  const rate = rates.get(resolvedProductLine)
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
    productLine: resolvedProductLine,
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
    productLine: resolvedProductLine,
  })
}

async function processRefundEvent(
  event: { id: string; type: string; data: { object: Record<string, unknown> } },
  refund: Exclude<ReturnType<typeof evaluateRefundEvent>, { kind: 'ignore' }>,
  store: StripeStore,
  deps: StripeWebhookDeps | undefined,
) {
  const original = await store.findCommissionByStripeObjectId(refund.stripeObjectId)
  if (!original) {
    // Refund of a payment that never earned a commission (no
    // affiliate, or already fully reversed): nothing to claw back.
    await store.markWebhookEventProcessed(event.id, 'original_commission_not_found')
    return json({ ok: true, reversal: false, reason: 'original_commission_not_found' })
  }

  const prior = await store.listReversalsForEntry(original.id)
  const reversedGrossSoFar = prior
    .filter((c) => c.commissionAmountMinor < 0)
    .reduce((sum, c) => sum + c.grossAmountMinor, 0)
  const reinstatedGrossSoFar = prior
    .filter((c) => c.commissionAmountMinor > 0)
    .reduce((sum, c) => sum + c.grossAmountMinor, 0)

  let grossDelta: number
  let commissionDelta: number
  if (refund.kind === 'reinstatement') {
    // Reinstate at most what is still net-reversed for this entry.
    const netReversedGross = Math.max(0, reversedGrossSoFar - reinstatedGrossSoFar)
    grossDelta = Math.min(refund.refundedAmountMinor, netReversedGross)
    if (grossDelta <= 0) {
      await store.markWebhookEventProcessed(event.id, 'nothing_to_reinstate')
      return json({ ok: true, reversal: false, reason: 'nothing_to_reinstate' })
    }
    commissionDelta = applyBps(grossDelta, original.rateBps)
  } else {
    // charge.refunded reports a CUMULATIVE amount: reverse only the
    // increment over gross already reversed for this entry.
    const incrementalGross = Math.max(0, refund.refundedAmountMinor - reversedGrossSoFar)
    if (incrementalGross <= 0) {
      await store.markWebhookEventProcessed(event.id, 'already_reversed')
      return json({ ok: true, reversal: false, duplicate: true, reason: 'already_reversed' })
    }
    grossDelta = incrementalGross
    commissionDelta = -applyBps(incrementalGross, original.rateBps)
  }

  const result = await store.recordCommissionReversal({
    stripeEventId: event.id,
    stripeObjectId: refund.refundObjectId,
    reversesEntryId: original.id,
    affiliateId: original.affiliateId,
    tenantId: original.tenantId,
    productLine: original.productLine,
    currency: original.currency,
    grossAmountMinor: grossDelta,
    rateBps: original.rateBps,
    rateVersion: original.rateVersion,
    commissionAmountMinor: commissionDelta,
    kind: refund.kind === 'reinstatement' ? 'reinstatement' : refund.reason,
    expectedPriorReversedGross: reversedGrossSoFar,
    expectedPriorReinstatedGross: reinstatedGrossSoFar,
  })
  await store.markWebhookEventProcessed(event.id, result === 'duplicate' ? 'duplicate_reversal' : undefined)
  if (!deps) {
    await auditLog({
      action: refund.kind === 'reinstatement' ? 'stripe_commission_reinstated' : 'stripe_commission_reversed',
      entityTable: 'stripe_commission_entries',
      reason: `event ${event.id}: ${refund.kind} ${commissionDelta} ${original.currency} on ${original.id}`,
    })
  }
  return json({
    ok: true,
    reversal: result === 'recorded',
    duplicate: result === 'duplicate',
    commissionDeltaMinor: commissionDelta,
    currency: original.currency,
    kind: refund.kind,
  })
}
