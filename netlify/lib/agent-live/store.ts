import type { AgentLiveEvent } from './types'

/**
 * Agent Live store — the persistence boundary for the canonical
 * event service. Server functions talk to this interface; tests
 * inject the in-memory implementation. The Supabase
 * implementation fails safe when the 0008 tables do not exist
 * yet (migrations 0004–0006 are still unapplied on the live
 * project as of 2026-12-04): reads return empty, writes report
 * `table_missing` instead of throwing a raw database error.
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

export interface AgentLiveStore {
  listPublicEvents(input: ListPublicEventsInput): Promise<{ events: AgentLiveEvent[]; total: number }>
  insertEvent(input: InsertEventInput): Promise<InsertEventResult>
  getEvent(id: string): Promise<AgentLiveEvent | null>
  setApproval(
    id: string,
    state: 'approved' | 'rejected',
    approvedBy: string,
  ): Promise<boolean>
  queueDeliveries(
    eventId: string,
    destinations: AgentLiveEvent['destinations'],
  ): Promise<'queued' | 'table_missing'>
}

export function isTableMissingError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const code = (err as { code?: unknown }).code
  const message = (err as { message?: unknown }).message
  return (
    code === '42P01' ||
    (typeof message === 'string' && message.includes('does not exist'))
  )
}

/** In-memory store — tests only. Enforces the same uniqueness rules. */
export class InMemoryAgentLiveStore implements AgentLiveStore {
  private events: AgentLiveEvent[] = []
  private deliveries: Array<{ eventId: string; destination: string }> = []
  private seq = 0

  async listPublicEvents({ limit, offset }: ListPublicEventsInput) {
    const approved = this.events
      .filter((e) => e.visibility === 'public' && e.approvalState === 'approved')
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    return { events: approved.slice(offset, offset + limit), total: approved.length }
  }

  async insertEvent(input: InsertEventInput): Promise<InsertEventResult> {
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
    return this.events.find((e) => e.id === id) ?? null
  }

  async setApproval(id: string, state: 'approved' | 'rejected', approvedBy: string) {
    const event = this.events.find((e) => e.id === id)
    if (!event) return false
    event.approvalState = state
    event.approvedAt = new Date().toISOString()
    event.approvedBy = approvedBy
    return true
  }

  async queueDeliveries(
    eventId: string,
    destinations: AgentLiveEvent['destinations'],
  ): Promise<'queued' | 'table_missing'> {
    for (const destination of destinations) {
      if (!this.deliveries.some((d) => d.eventId === eventId && d.destination === destination)) {
        this.deliveries.push({ eventId, destination })
      }
    }
    return 'queued'
  }

  /** Test helper — how many delivery rows exist for an event. */
  queuedDeliveryCount(eventId: string): number {
    return this.deliveries.filter((d) => d.eventId === eventId).length
  }
}
