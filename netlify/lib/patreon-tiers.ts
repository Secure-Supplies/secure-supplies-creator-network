/**
 * Patreon membership-tier extraction — pure functions, no I/O.
 *
 * Patreon API v2 member webhooks carry the member's entitled tiers
 * in `data.relationships.currently_entitled_tiers.data` (an array
 * of { id, type: 'tier' }). The `included` array may also carry
 * tier resources; it is a fallback only.
 *
 * Tier IDs are opaque Patreon identifiers. They are NEVER mapped to
 * offers by price, name similarity, or guesswork: the mapping lives
 * in patreon_tier_offer_map (migration 0009) and only rows with
 * verified = true are used. Until Daniel approves the tier→offer
 * pairs and the IDs are validated against live Patreon API v2, the
 * map is empty and every paid event is quarantined, not converted.
 */

export interface PatreonMemberData {
  id?: string
  attributes?: Record<string, unknown>
  relationships?: {
    currently_entitled_tiers?: { data?: { id?: string; type?: string }[] }
  }
}

export interface PatreonWebhookPayload {
  data?: PatreonMemberData
  included?: { id?: string; type?: string }[]
}

/** All entitled tier ids, in payload order. Empty when none are entitled. */
export function extractEntitledTierIds(payload: PatreonWebhookPayload): string[] {
  const fromRelationships =
    payload.data?.relationships?.currently_entitled_tiers?.data ?? []
  const ids = fromRelationships
    .map((t) => (typeof t?.id === 'string' ? t.id : null))
    .filter((id): id is string => id !== null)
  if (ids.length > 0) return ids
  // Fallback: tier resources in `included` (not always present).
  return (payload.included ?? [])
    .filter((r) => r?.type === 'tier' && typeof r.id === 'string')
    .map((r) => r.id as string)
}

/** The single tier a paid conversion is attributed to (the first entitled tier). */
export function primaryEntitledTierId(payload: PatreonWebhookPayload): string | null {
  const ids = extractEntitledTierIds(payload)
  return ids.length > 0 ? ids[0] : null
}
