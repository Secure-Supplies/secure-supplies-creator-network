/**
 * Stripe affiliate auto-pay — shared types.
 *
 * Money is always integer minor units. Rates are basis points and
 * live in data/config (stripe_product_line_rates, migration 0005),
 * never hard-coded in business logic.
 */

export type ProductLine = 'entry_package' | 'book' | 'pro_collection' | 'membership' | 'other'

export const PRODUCT_LINES: readonly ProductLine[] = [
  'entry_package',
  'book',
  'pro_collection',
  'membership',
  'other',
] as const

export function isProductLine(value: unknown): value is ProductLine {
  return typeof value === 'string' && (PRODUCT_LINES as readonly string[]).includes(value)
}

/** One row of rate configuration, as loaded from stripe_product_line_rates. */
export interface ProductLineRate {
  productLine: ProductLine
  rateBps: number
  version: number
}

/** Versioned rate table keyed by product line. */
export type RateTable = ReadonlyMap<ProductLine, ProductLineRate>

/**
 * Default rate table — mirrors the migration 0005/0006 seeds (v1)
 * and is used only as a fallback when the database table is
 * unreachable and in demo mode. Live functions load rates from the
 * database so staff can change them without a deploy.
 *
 * 'other' deliberately has NO default rate: a payment that only
 * resolves to 'other' is recorded by the webhook and skipped
 * (reason 'no_rate_configured') until staff deliberately configure
 * a rate for it. Never invent a rate for an unclassified product.
 */
export const DEFAULT_RATE_TABLE: RateTable = new Map<ProductLine, ProductLineRate>([
  ['entry_package', { productLine: 'entry_package', rateBps: 3000, version: 1 }],
  ['book', { productLine: 'book', rateBps: 4000, version: 1 }],
  ['pro_collection', { productLine: 'pro_collection', rateBps: 5000, version: 1 }],
  ['membership', { productLine: 'membership', rateBps: 3000, version: 1 }],
])

export type ConnectAccountStatus = 'onboarding' | 'active' | 'restricted' | 'disabled'

export interface ConnectAccountRecord {
  id: string
  affiliateId: string
  tenantId: string | null
  stripeAccountId: string
  status: ConnectAccountStatus
  chargesEnabled: boolean
  payoutsEnabled: boolean
  detailsSubmitted: boolean
}

export interface AffiliateRecord {
  id: string
  partnerCode: string
  profileId: string
  status: string
}

export type CommissionEntryStatus = 'confirmed' | 'transferred' | 'paid' | 'reversed' | 'voided'

/**
 * 'transferred' means a Stripe Connect transfer to the affiliate's
 * connected balance has SUCCEEDED. It is deliberately NOT 'paid':
 * 'paid' is reserved for a confirmed bank payout to the affiliate.
 * A transfer to a connected balance is not proof of bank settlement
 * (migration 0010 adds 'transferred' to payout_status and tracks
 * bank payout state separately on stripe_payout_items).
 */

export interface CommissionEntryRecord {
  id: string
  stripeEventId: string
  stripeObjectId: string
  affiliateId: string
  tenantId: string | null
  productLine: ProductLine
  currency: string
  grossAmountMinor: number
  rateBps: number
  rateVersion: number
  commissionAmountMinor: number
  status: CommissionEntryStatus
  payoutItemId: string | null
  /** For reversal/reinstatement rows: the original entry this compensates. */
  reversesEntryId?: string | null
}

export interface NewCommissionEntry {
  stripeEventId: string
  stripeObjectId: string
  affiliateId: string
  tenantId: string | null
  productLine: ProductLine
  currency: string
  grossAmountMinor: number
  rateBps: number
  rateVersion: number
  commissionAmountMinor: number
}

/** Minimal structural view of a Stripe webhook event (SDK-free). */
export interface StripeEventLike {
  id: string
  type: string
  created?: number
  livemode?: boolean
  data: { object: Record<string, unknown> }
}

/**
 * A compensating entry in the Stripe commission ledger, created from
 * a verified refund/dispute event (or a manual reversal). The
 * commission amount is SIGNED: negative for a refund/chargeback
 * reversal, positive for a reinstatement after a won dispute.
 * stripe_event_id is the idempotency key (the Stripe refund/dispute
 * event id, or a deterministic manual key) — the same event can
 * never create two reversals.
 */
export interface NewCommissionReversal {
  stripeEventId: string
  stripeObjectId: string
  reversesEntryId: string
  affiliateId: string
  tenantId: string | null
  productLine: ProductLine
  currency: string
  /** Refunded/disputed gross amount for THIS event (positive). */
  grossAmountMinor: number
  rateBps: number
  rateVersion: number
  /** Signed commission delta (negative = clawback, positive = reinstatement). */
  commissionAmountMinor: number
  kind: 'refund' | 'chargeback' | 'reinstatement'
  /**
   * Prior reversed / reinstated GROSS for the original entry that this
   * delta was computed from. The store (and the migration 0013
   * trigger) rejects the insert with 'stale_reversal_state' if another
   * reversal landed in between, so the event is retried, never
   * double-reversed.
   */
  expectedPriorReversedGross?: number
  expectedPriorReinstatedGross?: number
}

export interface StripeAccountState {
  chargesEnabled: boolean
  payoutsEnabled: boolean
  detailsSubmitted: boolean
  disabledReason: string | null
}
