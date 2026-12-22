import type {
  AgentCredentialRecord,
  AgentLiveEvent,
  DeliveryJob,
} from './types'

/**
 * Agent Live store — the persistence boundary for the canonical
 * event service. Server functions talk to this interface; tests
 * inject the in-memory implementation.
 *
 * Hardening notes (2026-12-04, audit of PR #11):
 *  * `pingSchema` separates "Supabase configured" from "the
 *    agent_live tables actually exist" — the feed must never claim
 *    live data off configuration alone.
 *  * `moderateAtomic` performs the approval AND the delivery-queue
 *    insertion as one atomic unit (Postgres RPC in the Supabase
 *    implementation). A queue failure reports `queue_failed` and
 *    leaves the event PENDING — an approved-but-undeliverable
 *    event must never exist.
 *  * Delivery claiming is part of the store so the worker's
 *    claim/complete/fail transitions stay consistent and testable,
 *    including recovery of rows stranded in 'sending' by a crashed
 *    worker.
 */

export interface ListPublicEventsInput {
  limit: number
  offset: number
}

export interface InsertEventInput {
  eventType: AgentLiveEvent['eventType']
  actorId: string | null
  ownerId: string | null
  department: string | null
  visibility: AgentLiveEvent['visibility']
  sourcePlatform: string
  title: string
  body: string
  url: string | null
  attributionRef: string | null
  destinations: AgentLiveEvent['destinations']
  idempotencyKey: string
  metadata: Record<string, unknown>
}

export interface InsertEventResult {
  status: 'inserted' | 'duplicate' | 'table_missing'
  event: AgentLiveEvent | null
}

export type ModerateAtomicResult =
  | { status: 'decided'; event: AgentLiveEvent; queuedDeliveries: number }
  | { status: 'not_found' }
  | { status: 'already_decided' }
  | { status: 'queue_failed' }
  | { status: 'table_missing' }
  | { status: 'rpc_unavailable' }

export type SchemaPing = 'ok' | 'table_missing'

export interface AgentLiveStore {
  /** 'ok' when agent_live_events exists and is readable. */
  pingSchema(): Promise<SchemaPing>
  listPublicEvents(input: ListPublicEventsInput): Promise<{ events: AgentLiveEvent[]; total: number }>
  insertEvent(input: InsertEventInput): Promise<InsertEventResult>
  getEvent(id: string): Promise<AgentLiveEvent | null>
  /**
   * Atomically apply a moderation decision and (on approve) queue
   * one delivery per stored destination. Either both happen or
   * neither does.
   */
  moderateAtomic(
    eventId: string,
    state: 'approved' | 'rejected',
    approvedBy: string,
  ): Promise<ModerateAtomicResult>
  /** Claim up to `limit` due deliveries for `workerId`. */
  claimDueDeliveries(input: {
    limit: number
    workerId: string
    now: Date
    staleSendingMs: number
  }): Promise<DeliveryJob[]>
  markDeliveryDelivered(deliveryId: string, platformPostId: string | null): Promise<boolean>
  /** Record a failed attempt; `nextAttemptAt: null` means dead-letter. */
  markDeliveryFailed(input: {
    deliveryId: string
    error: string
    nextAttemptAt: Date | null
  }): Promise<boolean>
  /** Park a delivery whose destination has no configured adapter. */
  markDeliveryNoAdapter(deliveryId: string): Promise<boolean>
  /** Per-agent credential lookup by public key id. */
  findCredential(keyId: string): Promise<AgentCredentialRecord | null>
  /**
   * Record a single-use nonce. Returns true when the nonce is new,
   * false when it was already seen (replay).
   */
  recordNonce(agentId: string, nonce: string, expiresAt: Date): Promise<boolean>
  touchCredential(keyId: string, usedAt: Date): Promise<void>
}

export function isTableMissingError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const code = (err as { code?: unknown }).code
  const message = (err as { message?: unknown }).message
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    (typeof message === 'string' &&
      (message.includes('does not exist') || message.includes('schema cache')))
  )
}

export function isFunctionMissingError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const code = (err as { code?: unknown }).code
  const message = (err as { message?: unknown }).message
  return (
    code === '42883' ||
    code === 'PGRST202' ||
    (typeof message === 'string' &&
      (message.includes('Could not find the function') ||
        message.includes('function') && message.includes('does not exist')))
  )
}

interface DeliveryRow {
  id: string
  eventId: string
  destination: AgentLiveEvent['destinations'][number]
  status: 'queued' | 'sending' | 'delivered' | 'no_adapter' | 'dead_letter'
  attempts: number
  platformPostId: string | null
  lastError: string | null
  nextAttemptAt: string
  claimedAt: string | null
  claimedBy: string | null
}

/** In-memory store — tests only. Enforces the same rules as the SQL. */
export class InMemoryAgentLiveStore implements AgentLiveStore {
  private events: AgentLiveEvent[] = []
  private deliveries: DeliveryRow[] = []
  private credentials: AgentCredentialRecord[] = []
  private nonces = new Map<string, string>()
  private seq = 0
  private deliverySeq = 0

  /** Test hook: make the next queue insertion inside moderateAtomic fail. */
  failNextQueueInsert = false
  /** Test hook: simulate the 0008/0011 tables not existing at all. */
  schemaMissing = false

  async pingSchema(): Promise<SchemaPing> {
    return this.schemaMissing ? 'table_missing' : 'ok'
  }

  async listPublicEvents({ limit, offset }: ListPublicEventsInput) {
    if (this.schemaMissing) return { events: [], total: 0 }
    const approved = this.events
      .filter((e) => e.visibility === 'public' && e.approvalState === 'approved')
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    return { events: approved.slice(offset, offset + limit), total: approved.length }
  }

  async insertEvent(input: InsertEventInput): Promise<InsertEventResult> {
    if (this.schemaMissing) return { status: 'table_missing', event: null }
    if (this.events.some((e) => e.idempotencyKey === input.idempotencyKey)) {
      return { status: 'duplicate', event: null }
    }
    this.seq += 1
    const event: AgentLiveEvent = {
      id: `00000000-0000-4000-8000-${String(this.seq).padStart(12, '0')}`,
      eventType: input.eventType,
      actorId: input.actorId,
      ownerId: input.ownerId,
      department: input.department,
      visibility: input.visibility,
      approvalState: 'pending',
      sourcePlatform: input.sourcePlatform,
      title: input.title,
      body: input.body,
      url: input.url,
      attributionRef: input.attributionRef,
      destinations: input.destinations,
      idempotencyKey: input.idempotencyKey,
      metadata: input.metadata,
      createdAt: new Date().toISOString(),
      approvedAt: null,
      approvedBy: null,
    }
    this.events.push(event)
    return { status: 'inserted', event }
  }

  async getEvent(id: string) {
    if (this.schemaMissing) return null
    return this.events.find((e) => e.id === id) ?? null
  }

  async moderateAtomic(
    eventId: string,
    state: 'approved' | 'rejected',
    approvedBy: string,
  ): Promise<ModerateAtomicResult> {
    if (this.schemaMissing) return { status: 'table_missing' }
    const event = this.events.find((e) => e.id === eventId)
    if (!event) return { status: 'not_found' }
    if (event.approvalState !== 'pending') return { status: 'already_decided' }
    // Queue first into a staging list; commit approval + queue together.
    // If queueing fails, NOTHING is mutated — the event stays pending.
    const staged: DeliveryRow[] = []
    if (state === 'approved') {
      for (const destination of event.destinations) {
        if (this.failNextQueueInsert) {
          this.failNextQueueInsert = false
          return { status: 'queue_failed' }
        }
        const alreadyQueued =
          this.deliveries.some((d) => d.eventId === eventId && d.destination === destination) ||
          staged.some((d) => d.destination === destination)
        if (!alreadyQueued) {
          this.deliverySeq += 1
          staged.push({
            id: `delivery-${this.deliverySeq}`,
            eventId,
            destination,
            status: 'queued',
            attempts: 0,
            platformPostId: null,
            lastError: null,
            // Due immediately (SQL default is now()); epoch keeps the
            // test double independent of the wall clock.
            nextAttemptAt: new Date(0).toISOString(),
            claimedAt: null,
            claimedBy: null,
          })
        }
      }
    }
    event.approvalState = state
    event.approvedAt = new Date().toISOString()
    event.approvedBy = approvedBy
    this.deliveries.push(...staged)
    return { status: 'decided', event, queuedDeliveries: staged.length }
  }

  async claimDueDeliveries({
    limit,
    workerId,
    now,
    staleSendingMs,
  }: {
    limit: number
    workerId: string
    now: Date
    staleSendingMs: number
  }): Promise<DeliveryJob[]> {
    if (this.schemaMissing) return []
    const jobs: DeliveryJob[] = []
    for (const row of this.deliveries) {
      if (jobs.length >= limit) break
      const staleSending =
        row.status === 'sending' &&
        row.claimedAt !== null &&
        now.getTime() - new Date(row.claimedAt).getTime() >= staleSendingMs
      const claimable =
        row.status === 'no_adapter' ||
        staleSending ||
        (row.status === 'queued' && new Date(row.nextAttemptAt).getTime() <= now.getTime())
      if (!claimable) continue
      const event = this.events.find((e) => e.id === row.eventId)
      if (!event) continue
      row.status = 'sending'
      row.claimedAt = now.toISOString()
      row.claimedBy = workerId
      jobs.push({
        deliveryId: row.id,
        eventId: row.eventId,
        destination: row.destination,
        attempts: row.attempts,
        event,
      })
    }
    return jobs
  }

  async markDeliveryDelivered(deliveryId: string, platformPostId: string | null) {
    const row = this.deliveries.find((d) => d.id === deliveryId)
    if (!row || row.status !== 'sending') return false
    row.status = 'delivered'
    row.platformPostId = platformPostId
    row.lastError = null
    return true
  }

  async markDeliveryFailed({
    deliveryId,
    error,
    nextAttemptAt,
  }: {
    deliveryId: string
    error: string
    nextAttemptAt: Date | null
  }) {
    const row = this.deliveries.find((d) => d.id === deliveryId)
    if (!row || row.status !== 'sending') return false
    row.attempts += 1
    row.lastError = error
    if (nextAttemptAt === null) {
      row.status = 'dead_letter'
    } else {
      row.status = 'queued'
      row.nextAttemptAt = nextAttemptAt.toISOString()
    }
    row.claimedAt = null
    row.claimedBy = null
    return true
  }

  async markDeliveryNoAdapter(deliveryId: string) {
    const row = this.deliveries.find((d) => d.id === deliveryId)
    if (!row || row.status !== 'sending') return false
    row.status = 'no_adapter'
    row.lastError = 'no_adapter_configured'
    row.claimedAt = null
    row.claimedBy = null
    return true
  }

  async findCredential(keyId: string) {
    return this.credentials.find((c) => c.keyId === keyId) ?? null
  }

  async recordNonce(agentId: string, nonce: string, _expiresAt: Date) {
    const key = `${agentId}:${nonce}`
    if (this.nonces.has(key)) return false
    this.nonces.set(key, new Date().toISOString())
    return true
  }

  async touchCredential(keyId: string, usedAt: Date) {
    const cred = this.credentials.find((c) => c.keyId === keyId)
    if (cred) cred.lastUsedAt = usedAt.toISOString()
  }

  // ---- test helpers (not part of the interface) ----

  addCredential(cred: AgentCredentialRecord): void {
    this.credentials.push(cred)
  }

  /** How many delivery rows exist for an event. */
  queuedDeliveryCount(eventId: string): number {
    return this.deliveries.filter((d) => d.eventId === eventId).length
  }

  deliveryRows(eventId: string): DeliveryRow[] {
    return this.deliveries.filter((d) => d.eventId === eventId)
  }
}
