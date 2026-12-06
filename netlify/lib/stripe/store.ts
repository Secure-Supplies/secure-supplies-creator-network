/**
 * Stripe auto-pay persistence boundary.
 *
 * StripeStore is the only way the Stripe functions touch the
 * database. Two implementations:
 *  - SupabaseStripeStore: service-role client (server only, bypasses
 *    RLS by design; RLS in migration 0005 protects client access).
 *  - InMemoryStripeStore: deterministic, for demo mode and tests.
 *
 * Idempotency is enforced by the store contract AND the database:
 * webhook_events has UNIQUE (source, external_event_id) and
 * stripe_commission_entries has UNIQUE (stripe_event_id). Both
 * implementations report 'duplicate' instead of double-writing.
 */
import { serviceClient } from '../supabase'
import { DEFAULT_RATE_TABLE, isProductLine, type AffiliateRecord, type CommissionEntryRecord, type ConnectAccountRecord, type NewCommissionEntry, type NewCommissionReversal, type ProductLine, type RateTable } from './types'

export interface PayoutBatchRecord {
  id: string
  batchReference: string
  currency: string
  totalAmountMinor: number
  status: string
}

/** Everything needed to find or idempotently replay one uncertain transfer. */
export interface UncertainPayoutItem {
  id: string
  batchReference: string
  stripeAccountId: string
  amountMinor: number
  currency: string
  createdAt: string
  entryIds: string[]
}

/** Prefix written to failure_reason for ambiguous transfer outcomes. */
export const TRANSFER_OUTCOME_UNKNOWN = 'transfer_outcome_unknown'

export interface StripeStore {
  /**
   * Returns 'recorded' for a new event, 'duplicate' if already fully
   * processed, 'retry' if the event row exists but was never marked
   * processed (a previous attempt failed mid-flight). A 'retry' MUST
   * be processed again — treating it as a duplicate would silently
   * drop an event whose commission was never recorded.
   */
  recordWebhookEvent(input: {
    eventId: string
    eventType: string
    rawPayload: unknown
  }): Promise<'recorded' | 'duplicate' | 'retry'>
  markWebhookEventProcessed(eventId: string, processingError?: string): Promise<void>
  /**
   * Records a processing failure WITHOUT marking the event processed,
   * so a later redelivery is treated as a retry, not a duplicate.
   */
  markWebhookEventFailed(eventId: string, processingError: string): Promise<void>
  findAffiliateByPartnerCode(partnerCode: string): Promise<AffiliateRecord | null>
  findAffiliateByProfileId(profileId: string): Promise<AffiliateRecord | null>
  loadRateTable(): Promise<RateTable>
  resolveProductLineByPriceIds(priceIds: string[], livemode: boolean): Promise<
    { kind: 'resolved'; productLine: ProductLine } | { kind: 'unmapped' } | { kind: 'mixed' }
  >
  /** Returns 'recorded' for a new entry, 'duplicate' if the event already produced one. */
  recordCommissionEntry(entry: NewCommissionEntry): Promise<'recorded' | 'duplicate'>
  /** Most recent confirmed/transferred commission for a Stripe object id (charge/payment intent). */
  findCommissionByStripeObjectId(stripeObjectId: string): Promise<CommissionEntryRecord | null>
  /** Prior reversal/reinstatement rows linked to one commission entry. */
  listReversalsForEntry(entryId: string): Promise<CommissionEntryRecord[]>
  /**
   * Records a compensating entry (negative for refund/chargeback,
   * positive for a won-dispute reinstatement). Returns 'duplicate'
   * when the same Stripe event already produced a reversal.
   * Enforces the cumulative cap: total reversed commission for one
   * entry can never exceed the original commission, and total
   * reinstated can never exceed total reversed. Throws otherwise.
   */
  recordCommissionReversal(entry: NewCommissionReversal): Promise<'recorded' | 'duplicate'>
  getConnectAccountByAffiliate(affiliateId: string): Promise<ConnectAccountRecord | null>
  upsertConnectAccount(input: {
    affiliateId: string
    tenantId: string | null
    stripeAccountId: string
    status: ConnectAccountRecord['status']
    chargesEnabled: boolean
    payoutsEnabled: boolean
    detailsSubmitted: boolean
  }): Promise<ConnectAccountRecord>
  listConfirmedEntries(currency: string): Promise<CommissionEntryRecord[]>
  listConnectAccounts(affiliateIds: string[]): Promise<ConnectAccountRecord[]>
  createPayoutBatch(input: {
    batchReference: string
    currency: string
    totalAmountMinor: number
    createdBy: string
    approvedBy: string
  }): Promise<PayoutBatchRecord>
  createPayoutItem(input: {
    batchId: string
    affiliateId: string
    connectAccountId: string
    currency: string
    amountMinor: number
  }): Promise<{ id: string }>
  attachEntriesToPayoutItem(entryIds: string[], payoutItemId: string): Promise<void>
  completePayoutItem(input: {
    itemId: string
    transferId: string
    entryIds: string[]
  }): Promise<void>
  failPayoutItem(input: { itemId: string; reason: string }): Promise<void>
  /**
   * A Connect transfer SUCCEEDED but the ledger update that follows
   * it failed. The item keeps its transfer id and stays 'processing'
   * with a reconciliation reason; its entries stay ATTACHED (they
   * are never released back to the payable pool, or a later run
   * would pay them a second time). A human reconciles before retry.
   */
  markPayoutItemTransferUnreconciled(input: {
    itemId: string
    transferId: string
    reason: string
  }): Promise<void>
  /**
   * The transfer call ended AMBIGUOUSLY (Stripe may have moved the
   * money). The item stays 'processing' with no transfer id and its
   * entries stay ATTACHED, so no later run can claim them again.
   */
  markPayoutItemTransferUncertain(input: { itemId: string; reason: string }): Promise<void>
  /** Items awaiting reconciliation after an ambiguous transfer outcome. */
  listUncertainPayoutItems(): Promise<UncertainPayoutItem[]>
  updateBatchStatus(batchId: string, status: string, paidAt?: string): Promise<void>
}

// ---------------------------------------------------------------------------
// In-memory store (demo + tests)
// ---------------------------------------------------------------------------

export class InMemoryStripeStore implements StripeStore {
  readonly webhookEvents = new Map<string, { eventType: string; processedAt: string | null; processingError: string | null }>()
  readonly commissions: CommissionEntryRecord[] = []
  readonly connectAccounts = new Map<string, ConnectAccountRecord>()
  readonly batches: PayoutBatchRecord[] = []
  readonly payoutItems = new Map<
    string,
    {
      id: string
      batchId: string
      affiliateId: string
      amountMinor: number
      transferId: string | null
      status: string
      bankPayoutStatus: string
      transferredAt: string | null
      failureReason: string | null
      connectAccountId?: string
      currency?: string
      createdAt?: string
    }
  >()
  private seq = 0

  private readonly affiliates: AffiliateRecord[]
  private readonly rates: RateTable
  private readonly priceRegistry: ReadonlyMap<string, ProductLine>

  constructor(
    affiliates: AffiliateRecord[] = [],
    rates: RateTable = DEFAULT_RATE_TABLE,
    priceRegistry: ReadonlyMap<string, ProductLine> = new Map(),
  ) {
    this.affiliates = affiliates
    this.rates = rates
    this.priceRegistry = priceRegistry
  }

  private nextId(prefix: string): string {
    this.seq += 1
    return `${prefix}_${String(this.seq).padStart(4, '0')}`
  }

  async recordWebhookEvent(input: { eventId: string; eventType: string }): Promise<'recorded' | 'duplicate' | 'retry'> {
    const existing = this.webhookEvents.get(input.eventId)
    if (existing) {
      // A row that was never marked processed belongs to a failed
      // attempt: the event must be processed again, not dropped.
      return existing.processedAt === null ? 'retry' : 'duplicate'
    }
    this.webhookEvents.set(input.eventId, { eventType: input.eventType, processedAt: null, processingError: null })
    return 'recorded'
  }

  async markWebhookEventProcessed(eventId: string, processingError?: string): Promise<void> {
    const row = this.webhookEvents.get(eventId)
    if (row) {
      row.processedAt = new Date().toISOString()
      row.processingError = processingError ?? null
    }
  }

  async markWebhookEventFailed(eventId: string, processingError: string): Promise<void> {
    const row = this.webhookEvents.get(eventId)
    if (row) {
      // Deliberately leaves processedAt null so a redelivery retries.
      row.processingError = processingError
    }
  }

  async findAffiliateByPartnerCode(partnerCode: string): Promise<AffiliateRecord | null> {
    return this.affiliates.find((a) => a.partnerCode === partnerCode) ?? null
  }

  async findAffiliateByProfileId(profileId: string): Promise<AffiliateRecord | null> {
    return this.affiliates.find((a) => a.profileId === profileId) ?? null
  }

  async loadRateTable(): Promise<RateTable> {
    return this.rates
  }

  async resolveProductLineByPriceIds(priceIds: string[], livemode: boolean): Promise<
    { kind: 'resolved'; productLine: ProductLine } | { kind: 'unmapped' } | { kind: 'mixed' }
  > {
    const ids = [...new Set(priceIds)]
    if (ids.length === 0) return { kind: 'unmapped' }
    const lines = ids.map((id) => this.priceRegistry.get(String(livemode) + ':' + id))
    if (lines.some((line) => !line)) return { kind: 'unmapped' }
    const uniqueLines = new Set(lines)
    if (uniqueLines.size !== 1) return { kind: 'mixed' }
    return { kind: 'resolved', productLine: lines[0] as ProductLine }
  }

  async recordCommissionEntry(entry: NewCommissionEntry): Promise<'recorded' | 'duplicate'> {
    if (this.commissions.some((c) => c.stripeEventId === entry.stripeEventId)) return 'duplicate'
    // Same payment via a second event type (checkout session +
    // payment intent) must not create a second commission.
    if (
      this.commissions.some(
        (c) => c.stripeObjectId === entry.stripeObjectId && c.reversesEntryId == null,
      )
    ) {
      return 'duplicate'
    }
    this.commissions.push({
      id: this.nextId('sce'),
      ...entry,
      status: 'confirmed',
      payoutItemId: null,
    })
    return 'recorded'
  }

  async findCommissionByStripeObjectId(stripeObjectId: string): Promise<CommissionEntryRecord | null> {
    // The original must be findable in 'reversed' state too: a won
    // dispute reinstates a fully-reversed commission. Only voided
    // originals (cancelled, no money moved) are excluded, as are
    // the reversal rows themselves.
    const matches = this.commissions.filter(
      (c) => c.stripeObjectId === stripeObjectId && c.reversesEntryId == null && c.status !== 'voided',
    )
    return matches.length > 0 ? matches[matches.length - 1] : null
  }

  async listReversalsForEntry(entryId: string): Promise<CommissionEntryRecord[]> {
    return this.commissions.filter((c) => c.reversesEntryId === entryId)
  }

  async recordCommissionReversal(entry: NewCommissionReversal): Promise<'recorded' | 'duplicate'> {
    if (entry.expectedPriorReversedGross !== undefined) {
      const prior = this.commissions.filter((c) => c.reversesEntryId === entry.reversesEntryId)
      const rev = prior.filter((c) => c.commissionAmountMinor < 0).reduce((a, c) => a + c.grossAmountMinor, 0)
      const rein = prior.filter((c) => c.commissionAmountMinor > 0).reduce((a, c) => a + c.grossAmountMinor, 0)
      if (
        !this.commissions.some((c) => c.stripeEventId === entry.stripeEventId) &&
        (rev !== entry.expectedPriorReversedGross || rein !== (entry.expectedPriorReinstatedGross ?? 0))
      ) {
        throw new Error('stale_reversal_state')
      }
    }
    if (this.commissions.some((c) => c.stripeEventId === entry.stripeEventId)) return 'duplicate'
    const original = this.commissions.find((c) => c.id === entry.reversesEntryId)
    if (!original) throw new Error('reversal_original_not_found')
    if (original.affiliateId !== entry.affiliateId) throw new Error('reversal_affiliate_mismatch')
    if (entry.commissionAmountMinor === 0) throw new Error('reversal_amount_must_not_be_zero')
    const prior = this.commissions.filter((c) => c.reversesEntryId === entry.reversesEntryId)
    const reversedSoFar = prior
      .filter((c) => c.commissionAmountMinor < 0)
      .reduce((sum, c) => sum + Math.abs(c.commissionAmountMinor), 0)
    const reinstatedSoFar = prior
      .filter((c) => c.commissionAmountMinor > 0)
      .reduce((sum, c) => sum + c.commissionAmountMinor, 0)
    if (entry.commissionAmountMinor < 0) {
      if (reversedSoFar + Math.abs(entry.commissionAmountMinor) > original.commissionAmountMinor) {
        throw new Error('reversal_exceeds_original_commission')
      }
    } else if (reinstatedSoFar + entry.commissionAmountMinor > reversedSoFar) {
      throw new Error('reinstatement_exceeds_reversed_amount')
    }
    this.commissions.push({
      id: this.nextId('sce'),
      stripeEventId: entry.stripeEventId,
      stripeObjectId: entry.stripeObjectId,
      affiliateId: entry.affiliateId,
      tenantId: entry.tenantId,
      productLine: entry.productLine,
      currency: entry.currency,
      grossAmountMinor: entry.grossAmountMinor,
      rateBps: entry.rateBps,
      rateVersion: entry.rateVersion,
      commissionAmountMinor: entry.commissionAmountMinor,
      // Compensating rows stay 'confirmed' so payout planning nets
      // them against the original (see planPayouts); only the
      // ORIGINAL flips to 'reversed' once fully clawed back.
      status: 'confirmed',
      payoutItemId: null,
      reversesEntryId: entry.reversesEntryId,
    })
    const netReversed =
      reversedSoFar +
      (entry.commissionAmountMinor < 0 ? Math.abs(entry.commissionAmountMinor) : 0) -
      (reinstatedSoFar + (entry.commissionAmountMinor > 0 ? entry.commissionAmountMinor : 0))
    if (netReversed >= original.commissionAmountMinor) {
      original.status = 'reversed'
    } else if (netReversed === 0) {
      original.status = 'confirmed'
    }
    return 'recorded'
  }

  async getConnectAccountByAffiliate(affiliateId: string): Promise<ConnectAccountRecord | null> {
    return this.connectAccounts.get(affiliateId) ?? null
  }

  async upsertConnectAccount(input: {
    affiliateId: string
    tenantId: string | null
    stripeAccountId: string
    status: ConnectAccountRecord['status']
    chargesEnabled: boolean
    payoutsEnabled: boolean
    detailsSubmitted: boolean
  }): Promise<ConnectAccountRecord> {
    const existing = this.connectAccounts.get(input.affiliateId)
    const record: ConnectAccountRecord = {
      id: existing?.id ?? this.nextId('sca'),
      ...input,
    }
    this.connectAccounts.set(input.affiliateId, record)
    return record
  }

  async listConfirmedEntries(currency: string): Promise<CommissionEntryRecord[]> {
    return this.commissions.filter(
      (c) => c.status === 'confirmed' && c.payoutItemId === null && c.currency === currency,
    )
  }

  async listConnectAccounts(affiliateIds: string[]): Promise<ConnectAccountRecord[]> {
    return affiliateIds
      .map((id) => this.connectAccounts.get(id))
      .filter((a): a is ConnectAccountRecord => Boolean(a))
  }

  async createPayoutBatch(input: {
    batchReference: string
    currency: string
    totalAmountMinor: number
    createdBy: string
    approvedBy: string
  }): Promise<PayoutBatchRecord> {
    const batch: PayoutBatchRecord = {
      id: this.nextId('spb'),
      batchReference: input.batchReference,
      currency: input.currency,
      totalAmountMinor: input.totalAmountMinor,
      status: 'processing',
    }
    this.batches.push(batch)
    return batch
  }

  async createPayoutItem(input: {
    batchId: string
    affiliateId: string
    connectAccountId: string
    currency: string
    amountMinor: number
  }): Promise<{ id: string }> {
    const id = this.nextId('spi')
    this.payoutItems.set(id, {
      id,
      batchId: input.batchId,
      affiliateId: input.affiliateId,
      amountMinor: input.amountMinor,
      transferId: null,
      status: 'processing',
      bankPayoutStatus: 'pending',
      transferredAt: null,
      failureReason: null,
      connectAccountId: input.connectAccountId,
      currency: input.currency,
      createdAt: new Date().toISOString(),
    })
    return { id }
  }

  async attachEntriesToPayoutItem(entryIds: string[], payoutItemId: string): Promise<void> {
    // Compare-and-set claim: only confirmed, unattached entries can
    // be claimed. A concurrent run that already claimed a row makes
    // the count mismatch, and the whole attach fails instead of
    // double-paying the same commission.
    const claimable = this.commissions.filter(
      (c) => entryIds.includes(c.id) && c.status === 'confirmed' && c.payoutItemId === null,
    )
    if (claimable.length !== entryIds.length) {
      throw new Error('payout_entries_already_claimed')
    }
    for (const entry of claimable) entry.payoutItemId = payoutItemId
  }

  async completePayoutItem(input: { itemId: string; transferId: string; entryIds: string[] }): Promise<void> {
    const item = this.payoutItems.get(input.itemId)
    if (item) {
      item.transferId = input.transferId
      // The transfer reached the connected Stripe balance. That is
      // NOT a bank payout: status is 'transferred' and the bank
      // payout remains 'pending' until a reconciliation step
      // confirms settlement (migration 0010).
      item.status = 'transferred'
      item.bankPayoutStatus = 'pending'
      item.transferredAt = new Date().toISOString()
    }
    for (const entry of this.commissions) {
      if (input.entryIds.includes(entry.id)) entry.status = 'transferred'
    }
  }

  async failPayoutItem(input: { itemId: string; reason: string }): Promise<void> {
    const item = this.payoutItems.get(input.itemId)
    if (item) {
      item.status = 'failed'
      item.failureReason = input.reason
    }
    for (const entry of this.commissions) {
      if (entry.payoutItemId === input.itemId) entry.payoutItemId = null
    }
  }

  async markPayoutItemTransferUnreconciled(input: {
    itemId: string
    transferId: string
    reason: string
  }): Promise<void> {
    const item = this.payoutItems.get(input.itemId)
    if (item) {
      item.transferId = input.transferId
      item.status = 'processing'
      item.bankPayoutStatus = 'pending'
      item.transferredAt = new Date().toISOString()
      item.failureReason = input.reason
    }
    // Entries stay attached to this item on purpose: they must not
    // return to the payable pool or a later run would pay them twice.
  }

  async markPayoutItemTransferUncertain(input: { itemId: string; reason: string }): Promise<void> {
    const item = this.payoutItems.get(input.itemId)
    if (item) {
      item.status = 'processing'
      item.transferId = null
      item.failureReason = `${TRANSFER_OUTCOME_UNKNOWN}: ${input.reason}`
    }
  }

  async listUncertainPayoutItems(): Promise<UncertainPayoutItem[]> {
    const out: UncertainPayoutItem[] = []
    for (const item of this.payoutItems.values()) {
      if (item.status !== 'processing' || item.transferId !== null) continue
      if (!item.failureReason?.startsWith(TRANSFER_OUTCOME_UNKNOWN)) continue
      const batch = this.batches.find((b) => b.id === item.batchId)
      const account = [...this.connectAccounts.values()].find((a) => a.id === item.connectAccountId)
      if (!batch || !account) continue
      out.push({
        id: item.id,
        batchReference: batch.batchReference,
        stripeAccountId: account.stripeAccountId,
        amountMinor: item.amountMinor,
        currency: item.currency ?? batch.currency,
        createdAt: item.createdAt ?? new Date(0).toISOString(),
        entryIds: this.commissions.filter((c) => c.payoutItemId === item.id).map((c) => c.id),
      })
    }
    return out
  }

  async updateBatchStatus(batchId: string, status: string): Promise<void> {
    const batch = this.batches.find((b) => b.id === batchId)
    if (batch) batch.status = status
  }
}

// ---------------------------------------------------------------------------
// Supabase store (live). Service-role only; never used in demo mode.
// ---------------------------------------------------------------------------

interface ConnectAccountRow {
  id: string
  affiliate_id: string
  tenant_id: string | null
  stripe_account_id: string
  status: ConnectAccountRecord['status']
  charges_enabled: boolean
  payouts_enabled: boolean
  details_submitted: boolean
}

function toConnectAccount(row: ConnectAccountRow): ConnectAccountRecord {
  return {
    id: row.id,
    affiliateId: row.affiliate_id,
    tenantId: row.tenant_id,
    stripeAccountId: row.stripe_account_id,
    status: row.status,
    chargesEnabled: row.charges_enabled,
    payoutsEnabled: row.payouts_enabled,
    detailsSubmitted: row.details_submitted,
  }
}

function toCommissionEntry(row: Record<string, unknown>): CommissionEntryRecord {
  return {
    id: row.id as string,
    stripeEventId: row.stripe_event_id as string,
    stripeObjectId: row.stripe_object_id as string,
    affiliateId: row.affiliate_id as string,
    tenantId: (row.tenant_id as string | null) ?? null,
    productLine: row.product_line as ProductLine,
    currency: row.currency as string,
    grossAmountMinor: row.gross_amount_minor as number,
    rateBps: row.rate_bps as number,
    rateVersion: row.rate_version as number,
    commissionAmountMinor: row.commission_amount_minor as number,
    status: row.status as CommissionEntryRecord['status'],
    payoutItemId: (row.payout_item_id as string | null) ?? null,
    reversesEntryId: (row.reverses_entry_id as string | null) ?? null,
  }
}

/**
 * Build a rate table from database rows. Throws on an empty table:
 * live code must never silently fall back to hard-coded rates when
 * the approved rate configuration is missing.
 */
export function rateTableFromRows(
  rows: readonly { product_line: string; rate_bps: number; version: number }[] | null,
): RateTable {
  const table = new Map<ProductLine, { productLine: ProductLine; rateBps: number; version: number }>()
  for (const row of rows ?? []) {
    const line = row.product_line as ProductLine
    if (!table.has(line)) {
      table.set(line, { productLine: line, rateBps: row.rate_bps, version: row.version })
    }
  }
  if (table.size === 0) throw new Error('stripe_product_line_rates is empty: no approved rates configured')
  return table as RateTable
}

export class SupabaseStripeStore implements StripeStore {
  async recordWebhookEvent(input: {
    eventId: string
    eventType: string
    rawPayload: unknown
  }): Promise<'recorded' | 'duplicate' | 'retry'> {
    const { error } = await serviceClient().from('webhook_events').insert({
      source: 'stripe',
      event_type: input.eventType,
      external_event_id: input.eventId,
      signature_verified: true,
      raw_payload: input.rawPayload as Record<string, unknown>,
    })
    if (error) {
      if (error.code === '23505') {
        // Already seen: fully processed rows are duplicates, but a
        // row that was never marked processed belongs to a failed
        // attempt and must be retried, not dropped.
        const { data } = await serviceClient()
          .from('webhook_events')
          .select('processed_at')
          .eq('source', 'stripe')
          .eq('external_event_id', input.eventId)
          .maybeSingle()
        return data?.processed_at ? 'duplicate' : 'retry'
      }
      throw new Error(`webhook_events insert failed: ${error.message}`)
    }
    return 'recorded'
  }

  async markWebhookEventProcessed(eventId: string, processingError?: string): Promise<void> {
    const { error } = await serviceClient()
      .from('webhook_events')
      .update({ processed_at: new Date().toISOString(), processing_error: processingError ?? null })
      .eq('source', 'stripe')
      .eq('external_event_id', eventId)
    if (error) throw new Error(`webhook_events mark-processed failed: ${error.message}`)
  }

  async markWebhookEventFailed(eventId: string, processingError: string): Promise<void> {
    const { error } = await serviceClient()
      .from('webhook_events')
      .update({ processing_error: processingError })
      .eq('source', 'stripe')
      .eq('external_event_id', eventId)
    if (error) throw new Error(`webhook_events mark-failed failed: ${error.message}`)
  }

  async findAffiliateByPartnerCode(partnerCode: string): Promise<AffiliateRecord | null> {
    const { data } = await serviceClient()
      .from('affiliate_profiles')
      .select('id, partner_code, profile_id, status')
      .eq('partner_code', partnerCode)
      .maybeSingle()
    if (!data) return null
    return { id: data.id, partnerCode: data.partner_code, profileId: data.profile_id, status: data.status }
  }

  async findAffiliateByProfileId(profileId: string): Promise<AffiliateRecord | null> {
    const { data } = await serviceClient()
      .from('affiliate_profiles')
      .select('id, partner_code, profile_id, status')
      .eq('profile_id', profileId)
      .maybeSingle()
    if (!data) return null
    return { id: data.id, partnerCode: data.partner_code, profileId: data.profile_id, status: data.status }
  }

  /**
   * Fail closed: in live mode rates come from the database. A query
   * error or an empty rate table is a configuration failure, not a
   * reason to silently pay default rates. Demo/test code uses
   * InMemoryStripeStore (which carries DEFAULT_RATE_TABLE) instead.
   */
  async loadRateTable(): Promise<RateTable> {
    const { data, error } = await serviceClient()
      .from('stripe_product_line_rates')
      .select('product_line, rate_bps, version, effective_from')
      .order('effective_from', { ascending: false })
    if (error) throw new Error(`stripe_product_line_rates read failed: ${error.message}`)
    return rateTableFromRows(data)
  }

  async resolveProductLineByPriceIds(priceIds: string[], livemode: boolean): Promise<
    { kind: 'resolved'; productLine: ProductLine } | { kind: 'unmapped' } | { kind: 'mixed' }
  > {
    const ids = [...new Set(priceIds)]
    if (ids.length === 0) return { kind: 'unmapped' }
    const { data, error } = await serviceClient()
      .from('stripe_price_registry')
      .select('stripe_price_id, product_line')
      .in('stripe_price_id', ids)
      .eq('livemode', livemode)
      .eq('active', true)
      .not('verified_at', 'is', null)
      .not('verified_by', 'is', null)
    if (error) throw new Error('stripe_price_registry read failed: ' + error.message)
    const rows = data ?? []
    const byId = new Map<string, ProductLine>(rows.map((row) => [row.stripe_price_id, row.product_line as ProductLine] as const))
    if (ids.some((id) => !byId.has(id))) return { kind: 'unmapped' }
    const lines = ids.map((id) => byId.get(id))
    const uniqueLines = new Set(lines)
    if (uniqueLines.size !== 1 || !isProductLine(lines[0])) return { kind: 'mixed' }
    return { kind: 'resolved', productLine: lines[0] }
  }

  async recordCommissionEntry(entry: NewCommissionEntry): Promise<'recorded' | 'duplicate'> {
    // Second dedupe key: the canonical payment id. A Stripe Checkout
    // payment produces BOTH checkout.session.completed and
    // payment_intent.succeeded for the same payment intent; the
    // event-id uniqueness alone would record two commissions for one
    // payment. (Migration 0010 adds a partial unique index on
    // stripe_object_id for non-reversal rows to close the race.)
    const { data: existing } = await serviceClient()
      .from('stripe_commission_entries')
      .select('id')
      .eq('stripe_object_id', entry.stripeObjectId)
      .is('reverses_entry_id', null)
      .maybeSingle()
    if (existing) return 'duplicate'
    const { error } = await serviceClient().from('stripe_commission_entries').insert({
      stripe_event_id: entry.stripeEventId,
      stripe_object_id: entry.stripeObjectId,
      affiliate_id: entry.affiliateId,
      tenant_id: entry.tenantId,
      product_line: entry.productLine,
      currency: entry.currency,
      gross_amount_minor: entry.grossAmountMinor,
      rate_bps: entry.rateBps,
      rate_version: entry.rateVersion,
      commission_amount_minor: entry.commissionAmountMinor,
      status: 'confirmed',
    })
    if (error) {
      if (error.code === '23505') return 'duplicate'
      throw new Error(`stripe_commission_entries insert failed: ${error.message}`)
    }
    return 'recorded'
  }

  async findCommissionByStripeObjectId(stripeObjectId: string): Promise<CommissionEntryRecord | null> {
    const { data } = await serviceClient()
      .from('stripe_commission_entries')
      .select('*')
      .eq('stripe_object_id', stripeObjectId)
      .is('reverses_entry_id', null)
      // 'reversed' originals must stay findable: a won dispute
      // reinstates them. Only 'voided' originals are excluded.
      .in('status', ['confirmed', 'transferred', 'paid', 'reversed'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    return data ? toCommissionEntry(data) : null
  }

  async listReversalsForEntry(entryId: string): Promise<CommissionEntryRecord[]> {
    const { data } = await serviceClient()
      .from('stripe_commission_entries')
      .select('*')
      .eq('reverses_entry_id', entryId)
      .order('created_at', { ascending: true })
    return (data ?? []).map((row) => toCommissionEntry(row))
  }

  async recordCommissionReversal(entry: NewCommissionReversal): Promise<'recorded' | 'duplicate'> {
    const { data: existing, error: existingError } = await serviceClient()
      .from('stripe_commission_entries')
      .select('id')
      .eq('stripe_event_id', entry.stripeEventId)
      .maybeSingle()
    if (existingError) throw new Error(`reversal dedupe read failed: ${existingError.message}`)
    if (existing) return 'duplicate'
    const db = serviceClient()
    const { data: original, error: originalError } = await db
      .from('stripe_commission_entries')
      .select('*')
      .eq('id', entry.reversesEntryId)
      .single()
    if (originalError || !original) throw new Error('reversal_original_not_found')
    if (original.affiliate_id !== entry.affiliateId) throw new Error('reversal_affiliate_mismatch')
    if (entry.commissionAmountMinor === 0) throw new Error('reversal_amount_must_not_be_zero')
    const prior = await this.listReversalsForEntry(entry.reversesEntryId)
    const reversedSoFar = prior
      .filter((c) => c.commissionAmountMinor < 0)
      .reduce((sum, c) => sum + Math.abs(c.commissionAmountMinor), 0)
    const reinstatedSoFar = prior
      .filter((c) => c.commissionAmountMinor > 0)
      .reduce((sum, c) => sum + c.commissionAmountMinor, 0)
    if (entry.commissionAmountMinor < 0) {
      if (reversedSoFar + Math.abs(entry.commissionAmountMinor) > original.commission_amount_minor) {
        throw new Error('reversal_exceeds_original_commission')
      }
    } else if (reinstatedSoFar + entry.commissionAmountMinor > reversedSoFar) {
      throw new Error('reinstatement_exceeds_reversed_amount')
    }
    const { error } = await db.from('stripe_commission_entries').insert({
      stripe_event_id: entry.stripeEventId,
      stripe_object_id: entry.stripeObjectId,
      affiliate_id: entry.affiliateId,
      tenant_id: entry.tenantId,
      product_line: entry.productLine,
      currency: entry.currency,
      gross_amount_minor: entry.grossAmountMinor,
      rate_bps: entry.rateBps,
      rate_version: entry.rateVersion,
      commission_amount_minor: entry.commissionAmountMinor,
      status: 'confirmed',
      reverses_entry_id: entry.reversesEntryId,
      // Checked atomically by the migration 0013 trigger under a row
      // lock on the original entry (the app-side cap above is only a
      // fast path; the trigger is the authority).
      ...(entry.expectedPriorReversedGross !== undefined
        ? {
            expected_prior_reversed_gross: entry.expectedPriorReversedGross,
            expected_prior_reinstated_gross: entry.expectedPriorReinstatedGross ?? 0,
          }
        : {}),
    })
    if (error) {
      if (error.code === '23505') return 'duplicate'
      throw new Error(`stripe_commission_entries reversal insert failed: ${error.message}`)
    }
    const netReversed =
      reversedSoFar +
      (entry.commissionAmountMinor < 0 ? Math.abs(entry.commissionAmountMinor) : 0) -
      (reinstatedSoFar + (entry.commissionAmountMinor > 0 ? entry.commissionAmountMinor : 0))
    const nextStatus =
      netReversed >= original.commission_amount_minor
        ? 'reversed'
        : netReversed === 0
          ? 'confirmed'
          : original.status
    if (nextStatus !== original.status) {
      const { error: updateError } = await db
        .from('stripe_commission_entries')
        .update({ status: nextStatus })
        .eq('id', original.id)
      if (updateError) throw new Error(`reversal original status update failed: ${updateError.message}`)
    }
    return 'recorded'
  }

  async getConnectAccountByAffiliate(affiliateId: string): Promise<ConnectAccountRecord | null> {
    const { data } = await serviceClient()
      .from('stripe_connect_accounts')
      .select('*')
      .eq('affiliate_id', affiliateId)
      .maybeSingle()
    return data ? toConnectAccount(data as ConnectAccountRow) : null
  }

  async upsertConnectAccount(input: {
    affiliateId: string
    tenantId: string | null
    stripeAccountId: string
    status: ConnectAccountRecord['status']
    chargesEnabled: boolean
    payoutsEnabled: boolean
    detailsSubmitted: boolean
  }): Promise<ConnectAccountRecord> {
    const { data, error } = await serviceClient()
      .from('stripe_connect_accounts')
      .upsert(
        {
          affiliate_id: input.affiliateId,
          tenant_id: input.tenantId,
          stripe_account_id: input.stripeAccountId,
          status: input.status,
          charges_enabled: input.chargesEnabled,
          payouts_enabled: input.payoutsEnabled,
          details_submitted: input.detailsSubmitted,
        },
        { onConflict: 'affiliate_id' },
      )
      .select('*')
      .single()
    if (error || !data) throw new Error(`stripe_connect_accounts upsert failed: ${error?.message}`)
    return toConnectAccount(data as ConnectAccountRow)
  }

  async listConfirmedEntries(currency: string): Promise<CommissionEntryRecord[]> {
    const { data } = await serviceClient()
      .from('stripe_commission_entries')
      .select('*')
      .eq('status', 'confirmed')
      .is('payout_item_id', null)
      .eq('currency', currency)
    return (data ?? []).map((row) => ({
      id: row.id,
      stripeEventId: row.stripe_event_id,
      stripeObjectId: row.stripe_object_id,
      affiliateId: row.affiliate_id,
      tenantId: row.tenant_id,
      productLine: row.product_line,
      currency: row.currency,
      grossAmountMinor: row.gross_amount_minor,
      rateBps: row.rate_bps,
      rateVersion: row.rate_version,
      commissionAmountMinor: row.commission_amount_minor,
      status: row.status,
      payoutItemId: row.payout_item_id,
      reversesEntryId: row.reverses_entry_id ?? null,
    }))
  }

  async listConnectAccounts(affiliateIds: string[]): Promise<ConnectAccountRecord[]> {
    if (affiliateIds.length === 0) return []
    const { data } = await serviceClient()
      .from('stripe_connect_accounts')
      .select('*')
      .in('affiliate_id', affiliateIds)
    return (data ?? []).map((row) => toConnectAccount(row as ConnectAccountRow))
  }

  async createPayoutBatch(input: {
    batchReference: string
    currency: string
    totalAmountMinor: number
    createdBy: string
    approvedBy: string
  }): Promise<PayoutBatchRecord> {
    const { data, error } = await serviceClient()
      .from('stripe_payout_batches')
      .insert({
        batch_reference: input.batchReference,
        currency: input.currency,
        total_amount_minor: input.totalAmountMinor,
        status: 'processing',
        created_by: input.createdBy,
        approved_by: input.approvedBy,
        human_approved_at: new Date().toISOString(),
      })
      .select('id, batch_reference, currency, total_amount_minor, status')
      .single()
    if (error || !data) throw new Error(`stripe_payout_batches insert failed: ${error?.message}`)
    return {
      id: data.id,
      batchReference: data.batch_reference,
      currency: data.currency,
      totalAmountMinor: data.total_amount_minor,
      status: data.status,
    }
  }

  async createPayoutItem(input: {
    batchId: string
    affiliateId: string
    connectAccountId: string
    currency: string
    amountMinor: number
  }): Promise<{ id: string }> {
    const { data, error } = await serviceClient()
      .from('stripe_payout_items')
      .insert({
        batch_id: input.batchId,
        affiliate_id: input.affiliateId,
        connect_account_id: input.connectAccountId,
        currency: input.currency,
        amount_minor: input.amountMinor,
        status: 'processing',
      })
      .select('id')
      .single()
    if (error || !data) throw new Error(`stripe_payout_items insert failed: ${error?.message}`)
    return { id: data.id }
  }

  async attachEntriesToPayoutItem(entryIds: string[], payoutItemId: string): Promise<void> {
    if (entryIds.length === 0) return
    const db = serviceClient()
    // Compare-and-set claim: only confirmed, unattached entries can
    // be claimed. If fewer rows match than requested, another run
    // already claimed some — undo any partial claim and fail loudly
    // instead of double-paying.
    const { data, error } = await db
      .from('stripe_commission_entries')
      .update({ payout_item_id: payoutItemId })
      .in('id', entryIds)
      .eq('status', 'confirmed')
      .is('payout_item_id', null)
      .select('id')
    if (error) throw new Error(`payout entry claim failed: ${error.message}`)
    if ((data ?? []).length !== entryIds.length) {
      await db
        .from('stripe_commission_entries')
        .update({ payout_item_id: null })
        .eq('payout_item_id', payoutItemId)
      throw new Error('payout_entries_already_claimed')
    }
  }

  async completePayoutItem(input: {
    itemId: string
    transferId: string
    entryIds: string[]
  }): Promise<void> {
    const db = serviceClient()
    const { error: itemError } = await db
      .from('stripe_payout_items')
      .update({
        stripe_transfer_id: input.transferId,
        status: 'transferred',
        bank_payout_status: 'pending',
        transferred_at: new Date().toISOString(),
      })
      .eq('id', input.itemId)
    if (itemError) throw new Error(`payout item completion failed: ${itemError.message}`)
    if (input.entryIds.length > 0) {
      const { error: entriesError } = await db
        .from('stripe_commission_entries')
        .update({ status: 'transferred' })
        .in('id', input.entryIds)
        .eq('payout_item_id', input.itemId)
      if (entriesError) throw new Error(`payout entries completion failed: ${entriesError.message}`)
    }
  }

  async failPayoutItem(input: { itemId: string; reason: string }): Promise<void> {
    const db = serviceClient()
    const { error: itemError } = await db
      .from('stripe_payout_items')
      .update({ status: 'failed', failure_reason: input.reason })
      .eq('id', input.itemId)
    if (itemError) throw new Error(`payout item failure marking failed: ${itemError.message}`)
    const { error: entriesError } = await db
      .from('stripe_commission_entries')
      .update({ payout_item_id: null })
      .eq('payout_item_id', input.itemId)
      .eq('status', 'confirmed')
    if (entriesError) throw new Error(`payout entries release failed: ${entriesError.message}`)
  }

  async markPayoutItemTransferUnreconciled(input: {
    itemId: string
    transferId: string
    reason: string
  }): Promise<void> {
    const db = serviceClient()
    const { error } = await db
      .from('stripe_payout_items')
      .update({
        stripe_transfer_id: input.transferId,
        status: 'processing',
        bank_payout_status: 'pending',
        transferred_at: new Date().toISOString(),
        failure_reason: input.reason,
      })
      .eq('id', input.itemId)
    if (error) throw new Error(`payout item unreconciled marking failed: ${error.message}`)
  }

  async markPayoutItemTransferUncertain(input: { itemId: string; reason: string }): Promise<void> {
    const { error } = await serviceClient()
      .from('stripe_payout_items')
      .update({ status: 'processing', failure_reason: `${TRANSFER_OUTCOME_UNKNOWN}: ${input.reason}` })
      .eq('id', input.itemId)
      .is('stripe_transfer_id', null)
    if (error) throw new Error(`payout item uncertain-marking failed: ${error.message}`)
  }

  async listUncertainPayoutItems(): Promise<UncertainPayoutItem[]> {
    const db = serviceClient()
    const { data, error } = await db
      .from('stripe_payout_items')
      .select('id, amount_minor, currency, created_at, stripe_payout_batches(batch_reference), stripe_connect_accounts(stripe_account_id)')
      .eq('status', 'processing')
      .is('stripe_transfer_id', null)
      .like('failure_reason', `${TRANSFER_OUTCOME_UNKNOWN}%`)
    if (error) throw new Error(`uncertain payout items read failed: ${error.message}`)
    const out: UncertainPayoutItem[] = []
    for (const row of (data ?? []) as Record<string, unknown>[]) {
      const one = (v: unknown) => (Array.isArray(v) ? v[0] : v) as Record<string, unknown> | undefined
      const batchRef = one(row.stripe_payout_batches)?.batch_reference
      const acct = one(row.stripe_connect_accounts)?.stripe_account_id
      if (typeof batchRef !== 'string' || typeof acct !== 'string') {
        throw new Error(`uncertain payout item ${String(row.id)} is missing its batch or Connect account`)
      }
      const { data: entries, error: entriesError } = await db
        .from('stripe_commission_entries')
        .select('id')
        .eq('payout_item_id', row.id as string)
      if (entriesError) throw new Error(`payout entries read failed: ${entriesError.message}`)
      out.push({
        id: row.id as string,
        batchReference: batchRef,
        stripeAccountId: acct,
        amountMinor: Number(row.amount_minor),
        currency: String(row.currency),
        createdAt: String(row.created_at),
        entryIds: ((entries ?? []) as { id: string }[]).map((e) => e.id),
      })
    }
    return out
  }

  async updateBatchStatus(batchId: string, status: string, paidAt?: string): Promise<void> {
    const { error } = await serviceClient()
      .from('stripe_payout_batches')
      .update({ status, ...(paidAt ? { paid_at: paidAt } : {}) })
      .eq('id', batchId)
    if (error) throw new Error(`payout batch status update failed: ${error.message}`)
  }
}
