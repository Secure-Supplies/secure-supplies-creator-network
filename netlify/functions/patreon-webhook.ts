import { json, isDemoMode } from '../lib/env'
import { verifyPatreonSignature, hashEmail } from '../lib/patreon'
import { hasSupabaseConfig } from '../lib/supabase'
import { extractEntitledTierIds, primaryEntitledTierId, type PatreonWebhookPayload } from '../lib/patreon-tiers'
import { SupabasePatreonStore, type PatreonDb } from '../lib/patreon-store'

/**
 * patreon-webhook — receives members:create / members:update /
 * members:delete and pledge events from Patreon.
 *
 * Security:
 *  - HMAC signature verified against the RAW body before parsing.
 *  - Idempotent: duplicate events (same source + event id) are ignored.
 *
 * Conversion correctness (the 2026-12-04 defect fix):
 *  - A conversion is created ONLY with a verified offer_id, resolved
 *    from patreon_tier_offer_map (migration 0009). The old code
 *    inserted offer_id: null — which the database rejects (NOT NULL)
 *    — ignored the error, and marked the event processed anyway, so
 *    645 events produced zero conversions with no trace of failure.
 *  - Every database write is now checked. A failed conversion write
 *    leaves the event UNPROCESSED (processing_error recorded) and
 *    returns 500, so Patreon redelivery retries it.
 *  - Paid events whose tier has no VERIFIED mapping are quarantined
 *    (patreon_webhook_quarantine) and marked processed with the
 *    reason recorded — the event is kept for human review, never
 *    converted against a guessed offer, and never silently dropped.
 *  - If the mapping tables do not exist yet (migration 0009 not
 *    applied), paid events fail safe with 'tier_map_unavailable'
 *    instead of crashing or inventing a mapping.
 */
export interface PatreonWebhookDeps {
  db: PatreonDb
  verifySignature?: (rawBody: string, signature: string | null) => boolean
}

function defaultDeps(): PatreonWebhookDeps {
  return { db: new SupabasePatreonStore() }
}

export default async (req: Request, deps?: PatreonWebhookDeps) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405)

  const rawBody = await req.text()
  const signature = req.headers.get('x-patreon-signature')
  const eventType = req.headers.get('x-patreon-event') ?? 'unknown'

  if (!deps && (isDemoMode() || !hasSupabaseConfig())) {
    return json({ ok: true, demo_mode: true, message: 'Webhook accepted (demo mode, not persisted).' })
  }
  const { db, verifySignature } = deps ?? defaultDeps()
  const verify = verifySignature ?? verifyPatreonSignature

  if (!verify(rawBody, signature)) {
    return json({ ok: false, error: 'invalid_signature' }, 401)
  }

  let payload: PatreonWebhookPayload & Record<string, unknown>
  try {
    payload = JSON.parse(rawBody) as PatreonWebhookPayload & Record<string, unknown>
  } catch {
    return json({ ok: false, error: 'invalid_json' }, 400)
  }

  const data = payload.data as { id?: string; attributes?: Record<string, unknown> } | undefined
  const externalEventId = `${eventType}:${data?.id ?? 'unknown'}:${String(
    (data?.attributes?.last_charge_date as string) ?? '',
  )}`

  const recorded = await db.recordEvent({
    eventType,
    externalEventId,
    rawPayload: payload,
  })
  if (recorded === 'duplicate') {
    return json({ ok: true, duplicate: true, message: 'Event already processed.' })
  }

  const attrs = data?.attributes ?? {}
  const email = attrs.email as string | undefined
  const chargeStatus = attrs.last_charge_status as string | undefined
  const entitledCents = attrs.currently_entitled_amount_cents as number | undefined

  // Non-payment events (and unpaid members) carry no conversion.
  if (!(chargeStatus === 'Paid' && typeof entitledCents === 'number' && data?.id)) {
    await db.markProcessed(externalEventId)
    return json({ ok: true })
  }

  const tierIds = extractEntitledTierIds(payload)
  const tierId = primaryEntitledTierId(payload)
  if (!tierId) {
    await db.markFailed(externalEventId, 'no_entitled_tier')
    return json({ ok: false, error: 'no_entitled_tier' }, 422)
  }

  const offerId = await db.lookupTierOffer(tierId)
  if (offerId === 'unavailable') {
    await db.markFailed(externalEventId, 'tier_map_unavailable')
    return json({ ok: false, error: 'tier_map_unavailable' }, 500)
  }
  if (offerId === null) {
    await db.quarantineEvent({
      externalEventId,
      eventType,
      patreonTierId: tierId,
      reason: `unmapped_tier:${tierId}` + (tierIds.length > 1 ? ` (also entitled: ${tierIds.slice(1).join(',')})` : ''),
      rawPayload: payload,
    })
    await db.markProcessed(externalEventId, `unmapped_tier:${tierId}`)
    return json({ ok: true, quarantined: true, reason: 'unmapped_tier', tierId })
  }

  const emailHash = email ? hashEmail(email) : null
  const result = await db.insertConversion({
    externalTransactionId: externalEventId,
    offerId,
    customerRefHash: emailHash,
    currency: 'USD',
    grossAmountMinor: entitledCents,
    occurredAt: (attrs.last_charge_date as string) ?? new Date().toISOString(),
  })
  if (!result.ok) {
    await db.markFailed(externalEventId, `conversion_insert_failed: ${result.error}`)
    return json({ ok: false, error: 'conversion_insert_failed', detail: result.error }, 500)
  }

  await db.markProcessed(externalEventId)
  return json({ ok: true, conversion: true, offerId })
}
