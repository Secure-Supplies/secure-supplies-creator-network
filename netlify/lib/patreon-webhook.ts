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
