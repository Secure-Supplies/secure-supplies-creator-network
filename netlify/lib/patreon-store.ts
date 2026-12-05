/**
 * Patreon webhook persistence boundary.
 *
 * PatreonDb is the only way the Patreon webhook touches the
 * database. Two implementations:
 *  - SupabasePatreonStore: service-role client (server only).
 *  - InMemoryPatreonStore: deterministic, for tests.
 *
 * Failure rules (the whole point of this boundary):
 *  - A conversion is NEVER written with a null or guessed offer_id.
 *    The offer comes only from patreon_tier_offer_map with
 *    verified = true (migration 0009). Until the map has verified
 *    rows, paid events are quarantined, not converted.
 *  - A failed conversion write is REPORTED (markFailed) and never
 *    silently marked processed, so Patreon redelivery retries it.
 *  - If the mapping/quarantine tables do not exist yet (migration
 *    0009 not applied), lookup returns 'unavailable' and quarantine
 *    is best-effort — the webhook still records the event and its
 *    failure instead of crashing.
 */
import { serviceClient } from './supabase'

export interface PatreonConversionInput {
  externalTransactionId: string
  offerId: string
  customerRefHash: string | null
  currency: string
  grossAmountMinor: number
  occurredAt: string
}

export interface PatreonDb {
  /**
   * 'recorded' for a new event, 'duplicate' if fully processed,
   * 'retry' if the row exists but was never marked processed (a
   * previous attempt failed mid-flight). A 'retry' MUST be
   * processed again.
   */
  recordEvent(input: {
    eventType: string
    externalEventId: string
    rawPayload: unknown
  }): Promise<'recorded' | 'duplicate' | 'retry'>
  markProcessed(externalEventId: string, processingError?: string): Promise<void>
  /** Records a failure WITHOUT marking the event processed, so redelivery retries it. */
  markFailed(externalEventId: string, processingError: string): Promise<void>
  /**
   * Verified tier→offer mapping only. Returns the offer id, null
   * when the tier has no verified mapping, or 'unavailable' when
   * the mapping table does not exist yet.
   */
  lookupTierOffer(tierId: string): Promise<string | null | 'unavailable'>
  /** Best-effort: records an unmapped-tier event for human review. Never throws. */
  quarantineEvent(input: {
    externalEventId: string
    eventType: string
    patreonTierId: string | null
    reason: string
    rawPayload: unknown
  }): Promise<void>
  insertConversion(input: PatreonConversionInput): Promise<{ ok: true } | { ok: false; error: string }>
}

// ---------------------------------------------------------------------------
// In-memory store (tests)
// ---------------------------------------------------------------------------

export class InMemoryPatreonStore implements PatreonDb {
  readonly events = new Map<string, { eventType: string; processedAt: string | null; processingError: string | null }>()
  readonly conversions: PatreonConversionInput[] = []
  readonly quarantined: { externalEventId: string; eventType: string; patreonTierId: string | null; reason: string }[] = []

  constructor(
    private readonly verifiedMappings: ReadonlyMap<string, string> = new Map(),
    private readonly tablesAvailable = true,
  ) {}

  async recordEvent(input: { eventType: string; externalEventId: string }): Promise<'recorded' | 'duplicate' | 'retry'> {
    const existing = this.events.get(input.externalEventId)
    if (existing) return existing.processedAt === null ? 'retry' : 'duplicate'
    this.events.set(input.externalEventId, { eventType: input.eventType, processedAt: null, processingError: null })
    return 'recorded'
  }

  async markProcessed(externalEventId: string, processingError?: string): Promise<void> {
    const row = this.events.get(externalEventId)
    if (row) {
      row.processedAt = new Date().toISOString()
      row.processingError = processingError ?? null
    }
  }

  async markFailed(externalEventId: string, processingError: string): Promise<void> {
    const row = this.events.get(externalEventId)
    if (row) row.processingError = processingError
  }

  async lookupTierOffer(tierId: string): Promise<string | null | 'unavailable'> {
    if (!this.tablesAvailable) return 'unavailable'
    return this.verifiedMappings.get(tierId) ?? null
  }

  async quarantineEvent(input: {
    externalEventId: string
    eventType: string
    patreonTierId: string | null
    reason: string
  }): Promise<void> {
    if (!this.tablesAvailable) return
    this.quarantined.push({ ...input })
  }

  async insertConversion(input: PatreonConversionInput): Promise<{ ok: true } | { ok: false; error: string }> {
    if (this.conversions.some((c) => c.externalTransactionId === input.externalTransactionId)) {
      return { ok: true }
    }
    this.conversions.push(input)
    return { ok: true }
  }
}

// ---------------------------------------------------------------------------
// Supabase store (live). Service-role only; never used in demo mode.
// ---------------------------------------------------------------------------

export class SupabasePatreonStore implements PatreonDb {
  async recordEvent(input: {
    eventType: string
    externalEventId: string
    rawPayload: unknown
  }): Promise<'recorded' | 'duplicate' | 'retry'> {
    const { error } = await serviceClient().from('webhook_events').insert({
      source: 'patreon',
      event_type: input.eventType,
      external_event_id: input.externalEventId,
      signature_verified: true,
      raw_payload: input.rawPayload as Record<string, unknown>,
    })
    if (error) {
      if (error.code === '23505') {
        const { data } = await serviceClient()
          .from('webhook_events')
          .select('processed_at')
          .eq('source', 'patreon')
          .eq('external_event_id', input.externalEventId)
          .maybeSingle()
        return data?.processed_at ? 'duplicate' : 'retry'
      }
      throw new Error(`webhook_events insert failed: ${error.message}`)
    }
    return 'recorded'
  }

  async markProcessed(externalEventId: string, processingError?: string): Promise<void> {
    const { error } = await serviceClient()
      .from('webhook_events')
      .update({ processed_at: new Date().toISOString(), processing_error: processingError ?? null })
      .eq('source', 'patreon')
      .eq('external_event_id', externalEventId)
    if (error) throw new Error(`webhook_events mark-processed failed: ${error.message}`)
  }

  async markFailed(externalEventId: string, processingError: string): Promise<void> {
    const { error } = await serviceClient()
      .from('webhook_events')
      .update({ processing_error: processingError })
      .eq('source', 'patreon')
      .eq('external_event_id', externalEventId)
    if (error) throw new Error(`webhook_events mark-failed failed: ${error.message}`)
  }

  async lookupTierOffer(tierId: string): Promise<string | null | 'unavailable'> {
    const { data, error } = await serviceClient()
      .from('patreon_tier_offer_map')
      .select('offer_id')
      .eq('patreon_tier_id', tierId)
      .eq('verified', true)
      .maybeSingle()
    if (error) {
      // Missing table (migration 0009 not applied) or any other read
      // failure: fail safe as 'unavailable', never guess a mapping.
      return 'unavailable'
    }
    return data ? (data.offer_id as string) : null
  }

  async quarantineEvent(input: {
    externalEventId: string
    eventType: string
    patreonTierId: string | null
    reason: string
    rawPayload: unknown
  }): Promise<void> {
    try {
      await serviceClient().from('patreon_webhook_quarantine').insert({
        external_event_id: input.externalEventId,
        event_type: input.eventType,
        patreon_tier_id: input.patreonTierId,
        reason: input.reason,
        raw_payload: input.rawPayload as Record<string, unknown>,
      })
    } catch {
      // Best-effort: the webhook row already carries the unmapped
      // reason in processing_error, so the event is not lost.
    }
  }

  async insertConversion(input: PatreonConversionInput): Promise<{ ok: true } | { ok: false; error: string }> {
    const { error } = await serviceClient()
      .from('conversions')
      .upsert(
        {
          external_transaction_id: input.externalTransactionId,
          source: 'patreon_membership',
          offer_id: input.offerId,
          customer_ref_hash: input.customerRefHash,
          currency: input.currency,
          gross_amount_minor: input.grossAmountMinor,
          occurred_at: input.occurredAt,
        },
        { onConflict: 'source,external_transaction_id', ignoreDuplicates: true },
      )
    if (error) return { ok: false, error: error.message }
    return { ok: true }
  }
}
