/**
 * Stripe payment attribution — pure functions, no I/O.
 *
 * Attribution sources, in priority order:
 *   1. Checkout Session custom field "Affiliate code" (the custom
 *      field added to the Stripe payment links on 2026-12-04),
 *   2. client_reference_id of the form `aff_<PARTNERCODE>`,
 *   3. metadata.affiliate_code / metadata.partner_code,
 *   4. Payment Intent metadata (same keys).
 *
 * A code only counts if it matches the partner_code format
 * (^[A-Z0-9]{4,12}$, see affiliate_profiles in migration 0001).
 * Resolution of code -> affiliate happens in the store layer; an
 * unknown or malformed code yields NO commission, never a guess.
 *
 * The payment gate is deliberately strict: a commission may only be
 * created from a signature-verified event whose payment state is
 * final and paid. checkout.session.completed requires
 * payment_status === 'paid'; payment_intent.succeeded requires
 * status === 'succeeded' and a positive amount_received. Every
 * other event — unpaid, pending, expired, failed, refunded — is
 * ignored for commission purposes.
 */
import { isProductLine, type ProductLine, type StripeEventLike } from './types'

const PARTNER_CODE_PATTERN = /^[A-Z0-9]{4,12}$/

export function normalisePartnerCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const code = raw.trim().toUpperCase()
  return PARTNER_CODE_PATTERN.test(code) ? code : null
}

interface CustomField {
  key?: unknown
  label?: { custom?: unknown } | unknown
  text?: { value?: unknown } | unknown
}

function customFieldValue(fields: unknown, wantedKey: string): string | null {
  if (!Array.isArray(fields)) return null
  for (const field of fields as CustomField[]) {
    const label =
      field.label && typeof field.label === 'object'
        ? (field.label as { custom?: unknown }).custom
        : undefined
    const keyMatches =
      field.key === wantedKey ||
      (typeof label === 'string' && label.trim().toLowerCase().includes('affiliate'))
    if (!keyMatches) continue
    const text = field.text && typeof field.text === 'object' ? (field.text as { value?: unknown }).value : undefined
    const code = normalisePartnerCode(text)
    if (code) return code
  }
  return null
}

function metadataString(metadata: unknown, key: string): string | null {
  if (!metadata || typeof metadata !== 'object') return null
  const value = (metadata as Record<string, unknown>)[key]
  return typeof value === 'string' ? value : null
}

/** Extract the affiliate partner code from a checkout session or payment intent object. */
export function extractAffiliateCode(obj: Record<string, unknown>): string | null {
  const fromCustomField = customFieldValue(obj.custom_fields, 'affiliate_code')
  if (fromCustomField) return fromCustomField

  const reference = typeof obj.client_reference_id === 'string' ? obj.client_reference_id : null
  if (reference?.startsWith('aff_')) {
    const code = normalisePartnerCode(reference.slice(4))
    if (code) return code
  }

  for (const key of ['affiliate_code', 'partner_code', 'affiliateCode']) {
    const code = normalisePartnerCode(metadataString(obj.metadata, key))
    if (code) return code
  }
  return null
}

/** Product line comes from checkout/payment metadata set on the payment link or price. */
export function resolveProductLine(obj: Record<string, unknown>): ProductLine | null {
  const line = metadataString(obj.metadata, 'product_line')
  if (isProductLine(line)) return line
  if (metadataString(obj.metadata, 'pro_collection') === 'true') return 'pro_collection'
  if (metadataString(obj.metadata, 'entry_package') === 'true') return 'entry_package'
  return null
}

export type PaymentEvaluation =
  | {
      kind: 'commissionable'
      stripeObjectId: string
      currency: string
      grossAmountMinor: number
      affiliateCode: string | null
      productLine: ProductLine | null
      paymentLinkId: string | null
    }
  | { kind: 'ignore'; reason: string }

/**
 * Canonical payment id for deduplication. A Stripe Checkout payment
 * produces BOTH checkout.session.completed and
 * payment_intent.succeeded for the same payment intent; recording a
 * commission per event type would pay twice for one payment. The
 * payment intent id is the canonical key when the session carries
 * one, so both events resolve to the same commission (the store also
 * dedupes on stripe_object_id, and migration 0010 adds a partial
 * unique index on it).
 */
export function canonicalPaymentObjectId(
  eventType: string,
  obj: Record<string, unknown>,
): string {
  if (eventType === 'checkout.session.completed' && typeof obj.payment_intent === 'string') {
    return obj.payment_intent
  }
  return String(obj.id ?? '')
}

export type RefundEvaluation =
  | {
      kind: 'reversal'
      /** Payment intent id (or charge id) identifying the original commission. */
      stripeObjectId: string
      /** Stripe object id of the refund/dispute itself. */
      refundObjectId: string
      /** Cumulative refunded/disputed gross amount for this charge (positive). */
      refundedAmountMinor: number
      currency: string
      reason: 'refund' | 'chargeback'
    }
  | {
      kind: 'reinstatement'
      stripeObjectId: string
      refundObjectId: string
      /** Disputed gross amount being reinstated (positive). */
      refundedAmountMinor: number
      currency: string
    }
  | { kind: 'ignore'; reason: string }

const REFUND_EVENT_TYPES = new Set(['charge.refunded', 'charge.dispute.created', 'charge.dispute.closed'])

/**
 * Decide whether a (signature-verified) Stripe event reverses or
 * reinstates a commission, and extract the amounts.
 *
 *  - charge.refunded: amount_refunded is CUMULATIVE for the charge.
 *    The handler reverses only the increment over previously
 *    reversed gross, so repeated partial refunds never double-claw.
 *  - charge.dispute.created: the full disputed amount is reversed.
 *  - charge.dispute.closed with status 'won': the disputed amount
 *    is reinstated. Any other closed status is ignored (the
 *    reversal from dispute.created stands).
 */
export function evaluateRefundEvent(event: StripeEventLike): RefundEvaluation {
  if (!REFUND_EVENT_TYPES.has(event.type)) {
    return { kind: 'ignore', reason: `not_a_refund_event:${event.type}` }
  }
  const obj = event.data.object
  const currency = typeof obj.currency === 'string' ? obj.currency.toUpperCase() : 'USD'
  const paymentIntent =
    typeof obj.payment_intent === 'string'
      ? obj.payment_intent
      : typeof obj.charge === 'string'
        ? obj.charge
        : String(obj.id ?? '')

  if (event.type === 'charge.refunded') {
    const refunded = obj.amount_refunded
    if (typeof refunded !== 'number' || refunded <= 0) {
      return { kind: 'ignore', reason: 'charge_not_refunded' }
    }
    return {
      kind: 'reversal',
      stripeObjectId: paymentIntent,
      refundObjectId: String(obj.id ?? event.id),
      refundedAmountMinor: refunded,
      currency,
      reason: 'refund',
    }
  }

  if (event.type === 'charge.dispute.created') {
    const amount = obj.amount
    if (typeof amount !== 'number' || amount <= 0) {
      return { kind: 'ignore', reason: 'dispute_amount_missing_or_zero' }
    }
    return {
      kind: 'reversal',
      stripeObjectId: paymentIntent,
      refundObjectId: String(obj.id ?? event.id),
      refundedAmountMinor: amount,
      currency,
      reason: 'chargeback',
    }
  }

  // charge.dispute.closed
  if (obj.status !== 'won') {
    return { kind: 'ignore', reason: `dispute_closed_${String(obj.status ?? 'unknown')}` }
  }
  const amount = obj.amount
  if (typeof amount !== 'number' || amount <= 0) {
    return { kind: 'ignore', reason: 'dispute_amount_missing_or_zero' }
  }
  return {
    kind: 'reinstatement',
    stripeObjectId: paymentIntent,
    refundObjectId: String(obj.id ?? event.id),
    refundedAmountMinor: amount,
    currency,
  }
}

const SUPPORTED_EVENT_TYPES = new Set(['checkout.session.completed', 'payment_intent.succeeded'])

/**
 * Decide whether a (signature-verified) Stripe event may create a
 * commission, and extract the amounts. This is the ONLY path from a
 * webhook event to a commission; handlers must not bypass it.
 */
export function evaluatePaymentEvent(event: StripeEventLike): PaymentEvaluation {
  if (!SUPPORTED_EVENT_TYPES.has(event.type)) {
    return { kind: 'ignore', reason: `unsupported_event_type:${event.type}` }
  }
  const obj = event.data.object

  if (event.type === 'checkout.session.completed') {
    if (obj.payment_status !== 'paid') {
      return { kind: 'ignore', reason: `checkout_not_paid:${String(obj.payment_status ?? 'unknown')}` }
    }
    const amount = obj.amount_total
    if (typeof amount !== 'number' || amount <= 0) {
      return { kind: 'ignore', reason: 'checkout_amount_missing_or_zero' }
    }
    return {
      kind: 'commissionable',
      stripeObjectId: canonicalPaymentObjectId(event.type, obj),
      currency: typeof obj.currency === 'string' ? obj.currency.toUpperCase() : 'USD',
      grossAmountMinor: amount,
      affiliateCode: extractAffiliateCode(obj),
      productLine: resolveProductLine(obj),
      paymentLinkId: typeof obj.payment_link === 'string' ? obj.payment_link : null,
    }
  }

  // payment_intent.succeeded
  if (obj.status !== 'succeeded') {
    return { kind: 'ignore', reason: `payment_intent_not_succeeded:${String(obj.status ?? 'unknown')}` }
  }
  const received = obj.amount_received
  if (typeof received !== 'number' || received <= 0) {
    return { kind: 'ignore', reason: 'payment_intent_amount_missing_or_zero' }
  }
  return {
    kind: 'commissionable',
    stripeObjectId: canonicalPaymentObjectId(event.type, obj),
    currency: typeof obj.currency === 'string' ? obj.currency.toUpperCase() : 'USD',
    grossAmountMinor: received,
    affiliateCode: extractAffiliateCode(obj),
    productLine: resolveProductLine(obj),
    paymentLinkId: typeof obj.payment_link === 'string' ? obj.payment_link : null,
  }
}
