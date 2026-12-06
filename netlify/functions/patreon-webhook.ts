import { json, isDemoMode, env } from '../lib/env'
import { verifyPatreonSignature, hashEmail } from '../lib/patreon'
import { createPatreonEventId, resolvePatreonOfferId, sanitizePatreonWebhookPayload } from '../lib/patreon-webhook'
import { hasSupabaseConfig, serviceClient } from '../lib/supabase'

type PatreonPayload = {
  data?: {
    id?: string
    attributes?: Record<string, unknown>
    relationships?: {
      currently_entitled_tiers?: {
        data?: Array<{ id?: string }>
      }
    }
  }
}

/**
 * Receives Patreon member lifecycle events.
 *
 * Security:
 * - Verify HMAC against the raw body before parsing.
 * - Persist a stable event identifier and retry unprocessed events.
 * - Require an explicit Patreon tier -> active SSG offer mapping.
 * - Mark processed only after the conversion is persisted successfully.
 */
export default async (req: Request) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405)

  const rawBody = await req.text()
  const signature = req.headers.get('x-patreon-signature')
  const eventType = req.headers.get('x-patreon-event') ?? 'unknown'

  if (isDemoMode() || !hasSupabaseConfig()) {
    return json({ ok: true, demo_mode: true, message: 'Webhook accepted (demo mode, not persisted).' })
  }

  if (!verifyPatreonSignature(rawBody, signature)) {
    return json({ ok: false, error: 'invalid_signature' }, 401)
  }

  let payload: PatreonPayload
  try {
    payload = JSON.parse(rawBody) as PatreonPayload
  } catch {
    return json({ ok: false, error: 'invalid_json' }, 400)
  }

  const data = payload.data
  if (!data?.id || typeof data.id !== 'string') {
    return json({ ok: false, error: 'invalid_event' }, 400)
  }

  const externalEventId = createPatreonEventId(eventType, rawBody)
  const db = serviceClient()

  const { data: existingEvent, error: lookupError } = await db
    .from('webhook_events')
    .select('id, processed_at')
    .eq('source', 'patreon')
    .eq('external_event_id', externalEventId)
    .maybeSingle()

  if (lookupError) return json({ ok: false, error: 'event_lookup_failed' }, 500)
  if (existingEvent?.processed_at) {
    return json({ ok: true, duplicate: true, message: 'Event already processed.' })
  }

  if (!existingEvent) {
    const { error: insertError } = await db.from('webhook_events').insert({
      source: 'patreon',
      event_type: eventType,
      external_event_id: externalEventId,
      signature_verified: true,
      raw_payload: sanitizePatreonWebhookPayload(payload),
    })

    if (insertError && insertError.code !== '23505') {
      return json({ ok: false, error: 'persist_failed' }, 500)
    }

    if (insertError?.code === '23505') {
      const { data: racedEvent, error: racedLookupError } = await db
        .from('webhook_events')
        .select('id, processed_at')
        .eq('source', 'patreon')
        .eq('external_event_id', externalEventId)
        .maybeSingle()

      if (racedLookupError || !racedEvent) {
        return json({ ok: false, error: 'event_retry_lookup_failed' }, 500)
      }
      if (racedEvent.processed_at) {
        return json({ ok: true, duplicate: true, message: 'Event already processed.' })
      }
    }
  }

  // Retry deliveries must not preserve an older unredacted raw payload.
  if (existingEvent && !existingEvent.processed_at) {
    const { error: sanitizeError } = await db
      .from('webhook_events')
      .update({ raw_payload: sanitizePatreonWebhookPayload(payload) })
      .eq('id', existingEvent.id)
    if (sanitizeError) {
      return json({ ok: false, error: 'payload_sanitization_persist_failed' }, 500)
    }
  }

  const markFailed = async (code: string) => {
    await db
      .from('webhook_events')
      .update({ processing_error: code })
      .eq('source', 'patreon')
      .eq('external_event_id', externalEventId)
  }

  const attrs = data.attributes ?? {}
  const chargeStatus = attrs.last_charge_status
  const entitledCents = attrs.currently_entitled_amount_cents

  if (chargeStatus === 'Paid' && Number.isSafeInteger(entitledCents) &&
    typeof entitledCents === 'number' && entitledCents > 0) {
    const tierIds = (data.relationships?.currently_entitled_tiers?.data ?? [])
      .map(tier => tier.id)
      .filter((id): id is string => typeof id === 'string')

    const offerId = resolvePatreonOfferId(tierIds, env('PATREON_TIER_OFFER_MAP'))
    if (!offerId) {
      await markFailed('patreon_tier_mapping_missing')
      return json({ ok: false, retryable: true, error: 'patreon_tier_mapping_missing' }, 503)
    }

    const { data: offer, error: offerError } = await db
      .from('offers')
      .select('id, kind, currency, is_active')
      .eq('id', offerId)
      .maybeSingle()

    if (offerError || !offer || offer.is_active !== true ||
      !['monthly_membership', 'annual_membership'].includes(offer.kind)) {
      await markFailed('patreon_offer_mapping_invalid')
      return json({ ok: false, retryable: true, error: 'patreon_offer_mapping_invalid' }, 503)
    }

    const email = typeof attrs.email === 'string' ? attrs.email : undefined
    const emailHash = email ? hashEmail(email) : null
    const lastChargeDate = typeof attrs.last_charge_date === 'string'
      ? attrs.last_charge_date
      : new Date().toISOString()

    const { error: conversionError } = await db.from('conversions').upsert(
      {
        external_transaction_id: externalEventId,
        source: 'patreon_membership',
        offer_id: offer.id,
        customer_ref_hash: emailHash,
        currency: offer.currency ?? 'USD',
        gross_amount_minor: entitledCents,
        occurred_at: lastChargeDate,
      },
      { onConflict: 'source,external_transaction_id', ignoreDuplicates: true },
    )

    if (conversionError) {
      await markFailed('patreon_conversion_persist_failed')
      return json({ ok: false, retryable: true, error: 'conversion_persist_failed' }, 500)
    }
  }

  const { error: processedError } = await db
    .from('webhook_events')
    .update({ processed_at: new Date().toISOString(), processing_error: null })
    .eq('external_event_id', externalEventId)
    .eq('source', 'patreon')

  if (processedError) {
    return json({ ok: false, retryable: true, error: 'event_finalize_failed' }, 500)
  }

  return json({ ok: true })
}
