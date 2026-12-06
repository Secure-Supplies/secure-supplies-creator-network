import { createHash } from 'node:crypto'

/** Stable across retries of the exact same raw Patreon delivery. */
export function createPatreonEventId(eventType: string, rawBody: string): string {
  return createHash('sha256').update(`${eventType}\n${rawBody}`, 'utf8').digest('hex')
}

/**
 * Requires an explicit, server-side JSON mapping from Patreon tier ID to an
 * existing SSG offer UUID. Ambiguous multi-tier memberships fail closed.
 */
export function resolvePatreonOfferId(tierIds: string[], mappingJson?: string): string | null {
  if (tierIds.length !== 1 || !mappingJson) return null

  try {
    const mapping = JSON.parse(mappingJson) as Record<string, unknown>
    const offerId = mapping[tierIds[0]]
    return typeof offerId === 'string' && offerId.trim() ? offerId.trim() : null
  } catch {
    return null
  }
}


function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Store only Patreon membership and tier metadata.
 * Raw email is used in memory for hash attribution, but is never persisted.
 * User/address included resources and free-form notes are deliberately omitted.
 */
export function sanitizePatreonWebhookPayload(payload: unknown): Record<string, unknown> {
  if (!isRecord(payload)) return {}
  const data = isRecord(payload.data) ? payload.data : {}
  const attributes = isRecord(data.attributes) ? data.attributes : {}
  const safeAttributes: Record<string, unknown> = {}

  for (const key of ['patron_status', 'last_charge_status', 'last_charge_date']) {
    if (typeof attributes[key] === 'string') safeAttributes[key] = attributes[key]
  }
  if (Number.isSafeInteger(attributes.currently_entitled_amount_cents)) {
    safeAttributes.currently_entitled_amount_cents = attributes.currently_entitled_amount_cents
  }

  const relationships = isRecord(data.relationships) ? data.relationships : {}
  const tierRelationship = isRecord(relationships.currently_entitled_tiers)
    ? relationships.currently_entitled_tiers
    : {}
  const tierData = Array.isArray(tierRelationship.data) ? tierRelationship.data : []
  const safeTierData = tierData
    .filter((tier): tier is Record<string, unknown> => isRecord(tier) && typeof tier.id === 'string')
    .map((tier) => ({ id: tier.id, type: 'tier' }))

  const safePayload: Record<string, unknown> = {
    data: {
      ...(typeof data.id === 'string' ? { id: data.id } : {}),
      type: typeof data.type === 'string' ? data.type : 'member',
      attributes: safeAttributes,
      relationships: {
        currently_entitled_tiers: { data: safeTierData },
      },
    },
  }

  if (Array.isArray(payload.included)) {
    safePayload.included = payload.included
      .filter((item): item is Record<string, unknown> => isRecord(item))
      .flatMap((item) => {
        if (typeof item.id !== 'string' || typeof item.type !== 'string') return []
        if (item.type === 'tier') {
          const tierAttributes = isRecord(item.attributes) ? item.attributes : {}
          return [{
            id: item.id,
            type: 'tier',
            attributes: {
              ...(typeof tierAttributes.title === 'string' ? { title: tierAttributes.title } : {}),
              ...(Number.isSafeInteger(tierAttributes.amount_cents)
                ? { amount_cents: tierAttributes.amount_cents }
                : {}),
              ...(typeof tierAttributes.currency === 'string' ? { currency: tierAttributes.currency } : {}),
            },
          }]
        }
        if (item.type === 'campaign') return [{ id: item.id, type: 'campaign' }]
        // Drop user, address and all unrecognized included resources completely.
        return []
      })
  }

  return safePayload
}
