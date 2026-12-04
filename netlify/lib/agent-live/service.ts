import { verifyIngestSignature } from './auth'
import { ingestEventSchema, moderateEventSchema, type AgentLiveEvent } from './types'
import type { AgentLiveStore } from './store'

/**
 * Agent Live service — the testable core behind the Netlify
 * functions. No Request/Response handling here; functions are
 * thin wrappers (same pattern as stripe-webhook + store).
 */

export class AgentLiveError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export interface IngestDeps {
  store: AgentLiveStore
  secret: string
}

/**
 * Validate + authenticate an ingest request, then queue the event
 * for moderation. NEVER publishes: every accepted event lands
 * with approval_state = 'pending'.
 */
export async function ingestEvent(
  { store, secret }: IngestDeps,
  rawBody: string,
  signatureHeader: string | null,
): Promise<{ status: 'accepted' | 'duplicate'; event: AgentLiveEvent | null }> {
  if (!verifyIngestSignature(secret, rawBody, signatureHeader)) {
    throw new AgentLiveError(401, 'invalid_signature', 'HMAC signature verification failed.')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(rawBody) as unknown
  } catch {
    throw new AgentLiveError(400, 'invalid_json', 'Request body is not valid JSON.')
  }
  const result = ingestEventSchema.safeParse(parsed)
  if (!result.success) {
    throw new AgentLiveError(400, 'invalid_event', result.error.issues[0]?.message ?? 'Invalid event payload.')
  }
  const input = result.data
  const outcome = await store.insertEvent({
    eventType: input.event_type,
    actorId: input.actor_id ?? null,
    ownerId: input.owner_id ?? null,
    department: input.department ?? null,
    visibility: input.visibility,
    sourcePlatform: input.source_platform,
    title: input.title,
    body: input.body,
    url: input.url ?? null,
    attributionRef: input.attribution_ref ?? null,
    destinations: input.destinations,
    idempotencyKey: input.idempotency_key,
    metadata: input.metadata,
  })
  if (outcome.status === 'table_missing') {
    throw new AgentLiveError(
      503,
      'events_table_not_configured',
      'The agent_live_events table does not exist yet (migration 0008 not applied).',
    )
  }
  if (outcome.status === 'duplicate') {
    return { status: 'duplicate', event: null }
  }
  return { status: 'accepted', event: outcome.event }
}

export interface ModerateDeps {
  store: AgentLiveStore
}

/**
 * Apply a staff moderation decision. The caller (function wrapper)
 * has already verified a staff identity via requireStaff — the
 * actor id here is that verified identity, never a body field.
 * Approving queues delivery jobs for the event's stored
 * destinations; rejecting queues nothing. An already-decided
 * event is an error, not a silent overwrite.
 */
export async function moderateEvent(
  { store }: ModerateDeps,
  body: unknown,
  actorId: string,
): Promise<{ event: AgentLiveEvent; queuedDeliveries: number }> {
  const result = moderateEventSchema.safeParse(body)
  if (!result.success) {
    throw new AgentLiveError(400, 'invalid_moderation', result.error.issues[0]?.message ?? 'Invalid moderation payload.')
  }
  const { event_id, action } = result.data
  const event = await store.getEvent(event_id)
  if (!event) {
    throw new AgentLiveError(404, 'event_not_found', `No agent-live event with id ${event_id}.`)
  }
  if (event.approvalState !== 'pending') {
    throw new AgentLiveError(
      409,
      'already_decided',
      `Event is already ${event.approvalState}; moderation decisions are final.`,
    )
  }
  const state = action === 'approve' ? 'approved' : 'rejected'
  const updated = await store.setApproval(event_id, state, actorId)
  if (!updated) {
    throw new AgentLiveError(409, 'already_decided', 'Event was decided by another moderator.')
  }
  let queued = 0
  if (state === 'approved' && event.destinations.length > 0) {
    const outcome = await store.queueDeliveries(event_id, event.destinations)
    if (outcome === 'table_missing') {
      throw new AgentLiveError(
        503,
        'deliveries_table_not_configured',
        'The agent_live_deliveries table does not exist yet (migration 0008 not applied).',
      )
    }
    queued = event.destinations.length
  }
  const decided = await store.getEvent(event_id)
  if (!decided) throw new AgentLiveError(404, 'event_not_found', `No agent-live event with id ${event_id}.`)
  return { event: decided, queuedDeliveries: queued }
}
