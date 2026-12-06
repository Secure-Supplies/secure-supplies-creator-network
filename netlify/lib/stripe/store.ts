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
import { DEFAULT_RATE_TABLE, type AffiliateRecord, type CommissionEntryRecord, type ConnectAccountRecord, type NewCommissionEntry, type ProductLine, type RateTable } from './types'

export interface PayoutBatchRecord {
  id: string
  batchReference: string
  currency: string
  totalAmountMinor: number
  status: string
}

export interface StripeStore {
  /** Returns 'recorded' for a new event, 'duplicate' if already seen. */
  recordWebhookEvent(input: {
    eventId: string
    eventType: string
    rawPayload: unknown
  }): Promise<'recorded' | 'duplicate'>
  markWebhookEventProcessed(eventId: string, processingError?: string): Promise<void>
  findAffiliateByPartnerCode(partnerCode: string): Promise<AffiliateRecord | null>
  findAffiliateByProfileId(profileId: string): Promise<AffiliateRecord | null>
  loadRateTable(): Promise<RateTable>
  /** Returns 'recorded' for a new entry, 'duplicate' if the event already produced one. */
  recordCommissionEntry(entry: NewCommissionEntry): Promise<'recorded' | 'duplicate'>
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
  readonly payoutItems = new Map<string, { id: string; batchId: string; affiliateId: string; amountMinor: number; transferId: string | null; status: string }>()
  private seq = 0

  constructor(
    private readonly affiliates: AffiliateRecord[] = [],
    private readonly rates: RateTable = DEFAULT_RATE_TABLE,
  ) {}

  private nextId(prefix: string): string {
    this.seq += 1
    return `${prefix}_${String(this.seq).padStart(4, '0')}`
  }

  async recordWebhookEvent(input: { eventId: string; eventType: string }): Promise<'recorded' | 'duplicate'> {
    if (this.webhookEvents.has(input.eventId)) return 'duplicate'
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

  async findAffiliateByPartnerCode(partnerCode: string): Promise<AffiliateRecord | null> {
    return this.affiliates.find((a) => a.partnerCode === partnerCode) ?? null
  }

  async findAffiliateByProfileId(profileId: string): Promise<AffiliateRecord | null> {
    return this.affiliates.find((a) => a.profileId === profileId) ?? null
  }

  async loadRateTable(): Promise<RateTable> {
    return this.rates
  }

  async recordCommissionEntry(entry: NewCommissionEntry): Promise<'recorded' | 'duplicate'> {
    if (this.commissions.some((c) => c.stripeEventId === entry.stripeEventId)) return 'duplicate'
    this.commissions.push({
      id: this.nextId('sce'),
      ...entry,
      status: 'confirmed',
      payoutItemId: null,
    })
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
    })
    return { id }
  }

  async attachEntriesToPayoutItem(entryIds: string[], payoutItemId: string): Promise<void> {
    for (const entry of this.commissions) {
      if (entryIds.includes(entry.id)) entry.payoutItemId = payoutItemId
    }
  }

  async completePayoutItem(input: { itemId: string; transferId: string; entryIds: string[] }): Promise<void> {
    const item = this.payoutItems.get(input.itemId)
    if (item) {
      item.transferId = input.transferId
      item.status = 'paid'
    }
    for (const entry of this.commissions) {
      if (input.entryIds.includes(entry.id)) entry.status = 'paid'
    }
  }

  async failPayoutItem(input: { itemId: string }): Promise<void> {
    const item = this.payoutItems.get(input.itemId)
    if (item) item.status = 'failed'
    for (const entry of this.commissions) {
      if (entry.payoutItemId === input.itemId) entry.payoutItemId = null
    }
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

export class SupabaseStripeStore implements StripeStore {
  async recordWebhookEvent(input: {
    eventId: string
    eventType: string
    rawPayload: unknown
  }): Promise<'recorded' | 'duplicate'> {
    const { error } = await serviceClient().from('webhook_events').insert({
      source: 'stripe',
      event_type: input.eventType,
      external_event_id: input.eventId,
      signature_verified: true,
      raw_payload: input.rawPayload as Record<string, unknown>,
    })
    if (error) {
      if (error.code === '23505') return 'duplicate'
      throw new Error(`webhook_events insert failed: ${error.message}`)
    }
    return 'recorded'
  }

  async markWebhookEventProcessed(eventId: string, processingError?: string): Promise<void> {
    await serviceClient()
      .from('webhook_events')
      .update({ processed_at: new Date().toISOString(), processing_error: processingError ?? null })
      .eq('source', 'stripe')
      .eq('external_event_id', eventId)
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

  async loadRateTable(): Promise<RateTable> {
    const { data, error } = await serviceClient()
      .from('stripe_product_line_rates')
      .select('product_line, rate_bps, version, effective_from')
      .order('effective_from', { ascending: false })
    if (error || !data) return DEFAULT_RATE_TABLE
    const table = new Map()
    for (const row of data) {
      const line = row.product_line as ProductLine
      if (!table.has(line)) {
        table.set(line, { productLine: line, rateBps: row.rate_bps, version: row.version })
      }
    }
    return table.size > 0 ? (table as RateTable) : DEFAULT_RATE_TABLE
  }

  async recordCommissionEntry(entry: NewCommissionEntry): Promise<'recorded' | 'duplicate'> {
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
    await serviceClient()
      .from('stripe_commission_entries')
      .update({ payout_item_id: payoutItemId })
      .in('id', entryIds)
  }

  async completePayoutItem(input: {
    itemId: string
    transferId: string
    entryIds: string[]
  }): Promise<void> {
    const db = serviceClient()
    await db
      .from('stripe_payout_items')
      .update({ stripe_transfer_id: input.transferId, status: 'paid' })
      .eq('id', input.itemId)
    if (input.entryIds.length > 0) {
      await db
        .from('stripe_commission_entries')
        .update({ status: 'paid' })
        .in('id', input.entryIds)
        .eq('payout_item_id', input.itemId)
    }
  }

  async failPayoutItem(input: { itemId: string; reason: string }): Promise<void> {
    const db = serviceClient()
    await db
      .from('stripe_payout_items')
      .update({ status: 'failed', failure_reason: input.reason })
      .eq('id', input.itemId)
    await db
      .from('stripe_commission_entries')
      .update({ payout_item_id: null })
      .eq('payout_item_id', input.itemId)
      .eq('status', 'confirmed')
  }

  async updateBatchStatus(batchId: string, status: string, paidAt?: string): Promise<void> {
    await serviceClient()
      .from('stripe_payout_batches')
      .update({ status, ...(paidAt ? { paid_at: paidAt } : {}) })
      .eq('id', batchId)
  }
}
