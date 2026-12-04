import { isDemoMode } from '../env'
import { hasSupabaseConfig, serviceClient } from '../supabase'
import { isTableMissingError, type AgentLiveStore, type InsertEventInput, type InsertEventResult, type ListPublicEventsInput } from './store'
import type { AgentLiveEvent } from './types'

/** Row shape of agent_live_events (migration 0008). */
interface AgentLiveEventRow {
  id: string
  event_type: string
  actor_id: string | null
  owner_id: string | null
  department: string | null
  visibility: string
  approval_state: string
  source_platform: string
  title: string
  body: string
  url: string | null
  attribution_ref: string | null
  destinations: string[]
  idempotency_key: string
  metadata: Record<string, unknown>
  created_at: string
  approved_at: string | null
  approved_by: string | null
}

function toEvent(row: AgentLiveEventRow): AgentLiveEvent {
  return {
    id: row.id,
    eventType: row.event_type as AgentLiveEvent['eventType'],
    actorId: row.actor_id,
    ownerId: row.owner_id,
    department: row.department,
    visibility: row.visibility as AgentLiveEvent['visibility'],
    approvalState: row.approval_state as AgentLiveEvent['approvalState'],
    sourcePlatform: row.source_platform,
    title: row.title,
    body: row.body,
    url: row.url,
    attributionRef: row.attribution_ref,
    destinations: (row.destinations ?? []) as AgentLiveEvent['destinations'],
    idempotencyKey: row.idempotency_key,
    metadata: row.metadata ?? {},
    createdAt: row.created_at,
    approvedAt: row.approved_at,
    approvedBy: row.approved_by,
  }
}

/**
 * Returns the live store, or null when the app is in demo mode or
 * Supabase is not configured. Callers treat null as "Agent Live
 * is not connected yet" — never as an error to hide.
 */
export function liveStoreOrNull(): AgentLiveStore | null {
  if (isDemoMode() || !hasSupabaseConfig()) return null
  return new SupabaseAgentLiveStore()
}

/**
 * Supabase-backed store (service role — server functions only).
 * All reads go through the public-feed filter: approved public
 * events only. Anything else is enforced by RLS as well.
 */
export class SupabaseAgentLiveStore implements AgentLiveStore {
  async listPublicEvents({ limit, offset }: ListPublicEventsInput) {
    const db = serviceClient()
    const { data, error, count } = await db
      .from('agent_live_events')
      .select('*', { count: 'exact' })
      .eq('visibility', 'public')
      .eq('approval_state', 'approved')
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1)
    if (error) {
      if (isTableMissingError(error)) return { events: [], total: 0 }
      throw error
    }
    return {
      events: (data as AgentLiveEventRow[]).map(toEvent),
      total: count ?? 0,
    }
  }

  async insertEvent(input: InsertEventInput): Promise<InsertEventResult> {
    const db = serviceClient()
    const { data, error } = await db
      .from('agent_live_events')
      .insert({
        event_type: input.eventType,
        actor_id: input.actorId,
        owner_id: input.ownerId,
        department: input.department,
        visibility: input.visibility,
        source_platform: input.sourcePlatform,
        title: input.title,
        body: input.body,
        url: input.url,
        attribution_ref: input.attributionRef,
        destinations: input.destinations,
        idempotency_key: input.idempotencyKey,
        metadata: input.metadata,
      })
      .select()
      .single()
    if (error) {
      if (isTableMissingError(error)) return { status: 'table_missing', event: null }
      // 23505 = unique violation on idempotency_key: a retry, not a failure.
      if (error.code === '23505') return { status: 'duplicate', event: null }
      throw error
    }
    return { status: 'inserted', event: toEvent(data as AgentLiveEventRow) }
  }

  async getEvent(id: string) {
    const db = serviceClient()
    const { data, error } = await db
      .from('agent_live_events')
      .select('*')
      .eq('id', id)
      .maybeSingle()
    if (error) {
      if (isTableMissingError(error)) return null
      throw error
    }
    return data ? toEvent(data as AgentLiveEventRow) : null
  }

  async setApproval(id: string, state: 'approved' | 'rejected', approvedBy: string) {
    const db = serviceClient()
    const { data, error } = await db
      .from('agent_live_events')
      .update({ approval_state: state, approved_at: new Date().toISOString(), approved_by: approvedBy })
      .eq('id', id)
      .eq('approval_state', 'pending')
      .select('id')
    if (error) {
      if (isTableMissingError(error)) return false
      throw error
    }
    return (data?.length ?? 0) > 0
  }

  async queueDeliveries(eventId: string, destinations: AgentLiveEvent['destinations']) {
    if (destinations.length === 0) return 'queued'
    const db = serviceClient()
    const { error } = await db.from('agent_live_deliveries').insert(
      destinations.map((destination) => ({ event_id: eventId, destination })),
    )
    if (error) {
      if (isTableMissingError(error)) return 'table_missing'
      if (error.code === '23505') return 'queued'
      throw error
    }
    return 'queued'
  }
}
