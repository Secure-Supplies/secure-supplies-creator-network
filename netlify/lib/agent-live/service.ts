import { authenticateIngest, type IngestAuthHeaders } from './credentials'
import { AgentLiveError } from './errors'
import {
  ingestEventSchema,
  moderateEventSchema,
  type AgentLiveEvent,
  type IngestPrincipal,
} from './types'
import type { AgentLiveStore } from './store'

export { AgentLiveError } from './errors'

/**
 * Agent Live service — the testable core behind the Netlify
 * functions. No Request/Response handling here; functions are
 * thin wrappers (same pattern as stripe-webhook + store).
 */

export interface IngestDeps {
  store: AgentLiveStore
  legacySecret?: string
  legacyEnabled?: boolean
  now?: Date
}

/**
 * Authenticate + validate an ingest request, then queue the event
 * for moderation. NEVER publishes: every accepted event lands
 * with approval_state = 'pending'.
 *
 * Authentication is per-agent (credentials.ts). The event's
 * actor_id is bound to the authenticated credential — a producer
 * cannot submit events claiming another agent's identity; a body
 * actor_id that disagrees with the credential is rejected. Legacy
 * shared-secret requests (bootstrap mode only) carry no identity.
 */
export async function ingestEvent(
  deps: IngestDeps,
  rawBody: string,
  headers: IngestAuthHeaders,
): Promise<{ status: 'accepted' | 'duplicate'; event: AgentLiveEvent | null; principal: IngestPrincipal }> {
  const principal = await authenticateIngest(
    {
      store: deps.store,
      legacySecret: deps.legacySecret,
      legacyEnabled: deps.legacyEnabled ?? false,
      now: deps.now,
    },
    headers,
    rawBody,
  )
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
  if (
    principal.authMode === 'agent_key' &&
    input.actor_id &&
    input.actor_id !== principal.agentId
  ) {
    throw new AgentLiveError(
      403,
      'actor_mismatch',
      'The body actor_id does not match the authenticated agent credential.',
    )
  }
  const outcome = await deps.store.insertEvent({
    eventType: input.event_type,
    actorId: principal.agentId ?? input.actor_id ?? null,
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
    metadata: {
      ...input.metadata,
      auth_mode: principal.authMode,
      ...(principal.keyId ? { auth_key_id: principal.keyId } : {}),
    },
  })
  if (outcome.status === 'table_missing') {
    throw new AgentLiveError(
      503,
      'events_table_not_configured',
      'The agent_live_events table does not exist yet (migration 0008 not applied).',
    )
  }
  if (outcome.status === 'duplicate') {
    return { status: 'duplicate', event: null, principal }
  }
  return { status: 'accepted', event: outcome.event, principal }
}

export interface ModerateDeps {
  store: AgentLiveStore
}

/**
 * Apply a staff moderation decision. The caller (function wrapper)
 * has already verified a staff identity via requireStaff — the
 * actor id here is that verified identity, never a body field.
 *
 * The decision and the delivery-queue insertion are ONE atomic
 * store operation (Postgres RPC in production). If the queue
 * cannot be written, the event stays pending and this throws 503 —
 * an approved event is never stranded without its deliveries.
 * Decisions are final: an already-decided event is a 409.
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
  const state = action === 'approve' ? 'approved' : 'rejected'
  const outcome = await store.moderateAtomic(event_id, state, actorId)
  switch (outcome.status) {
    case 'decided':
      return { event: outcome.event, queuedDeliveries: outcome.queuedDeliveries }
    case 'not_found':
      throw new AgentLiveError(404, 'event_not_found', `No agent-live event with id ${event_id}.`)
    case 'already_decided':
      throw new AgentLiveError(
        409,
        'already_decided',
        'Event was already decided; moderation decisions are final.',
      )
    case 'queue_failed':
      throw new AgentLiveError(
        503,
        'delivery_queue_failed',
        'The delivery queue could not be written, so the decision was NOT applied. The event is still pending; retry the moderation.',
      )
    case 'table_missing':
      throw new AgentLiveError(
        503,
        'events_table_not_configured',
        'The agent_live_events table does not exist yet (migration 0008 not applied).',
      )
    case 'rpc_unavailable':
      throw new AgentLiveError(
        503,
        'moderation_rpc_not_configured',
        'The agent_live_moderate database function does not exist yet (migration 0011 not applied). The decision was NOT applied.',
      )
  }
}
