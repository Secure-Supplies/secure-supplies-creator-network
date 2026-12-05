import { isDemoMode } from '../env'
import { hasSupabaseConfig, serviceClient } from '../supabase'
import {
  isFunctionMissingError,
  isTableMissingError,
  type AgentLiveStore,
  type InsertEventInput,
  type InsertEventResult,
  type ListPublicEventsInput,
  type ModerateAtomicResult,
} from './store'
import type { AgentCredentialRecord, AgentLiveEvent, DeliveryJob } from './types'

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
 * Reads for the public feed go through the approved-public filter;
 * RLS enforces the same rule for any other client.
 *
 * Atomic operations (moderation + queue, delivery claiming) are
 * Postgres functions from migration 0011, called via rpc — a
 * single database transaction each. If the RPC is absent the
 * store reports it explicitly (`rpc_unavailable`); it NEVER falls
 * back to the old non-atomic two-step writes.
 */
export class SupabaseAgentLiveStore implements AgentLiveStore {
  async pingSchema() {
    const db = serviceClient()
    const { error } = await db
      .from('agent_live_events')
      .select('id', { count: 'exact', head: true })
    if (error) {
      if (isTableMissingError(error)) return 'table_missing' as const
      throw error
    }
    return 'ok' as const
  }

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

  async moderateAtomic(
    eventId: string,
    state: 'approved' | 'rejected',
    approvedBy: string,
  ): Promise<ModerateAtomicResult> {
    const db = serviceClient()
    const { data, error } = await db.rpc('agent_live_moderate', {
      p_event_id: eventId,
      p_state: state,
      p_approved_by: approvedBy,
    })
    if (error) {
      if (isTableMissingError(error)) return { status: 'table_missing' }
      if (isFunctionMissingError(error)) return { status: 'rpc_unavailable' }
      throw error
    }
    const result = data as { status?: string; queued?: number } | null
    if (result?.status === 'decided') {
      const event = await this.getEvent(eventId)
      if (!event) return { status: 'not_found' }
      return { status: 'decided', event, queuedDeliveries: result.queued ?? 0 }
    }
    if (result?.status === 'already_decided') return { status: 'already_decided' }
    if (result?.status === 'queue_failed') return { status: 'queue_failed' }
    return { status: 'not_found' }
  }

  async claimDueDeliveries({
    limit,
    workerId,
    staleSendingMs,
  }: {
    limit: number
    workerId: string
    now: Date
    staleSendingMs: number
  }): Promise<DeliveryJob[]> {
    const db = serviceClient()
    const { data, error } = await db.rpc('agent_live_claim_deliveries', {
      p_limit: limit,
      p_worker: workerId,
      p_stale_sending_ms: staleSendingMs,
    })
    if (error) {
      if (isTableMissingError(error) || isFunctionMissingError(error)) return []
      throw error
    }
    const rows = (data ?? []) as Array<{
      delivery_id: string
      event_id: string
      destination: string
      attempts: number
      event: AgentLiveEventRow
    }>
    return rows.map((row) => ({
      deliveryId: row.delivery_id,
      eventId: row.event_id,
      destination: row.destination as DeliveryJob['destination'],
      attempts: row.attempts,
      event: toEvent(row.event),
    }))
  }

  async markDeliveryDelivered(deliveryId: string, platformPostId: string | null) {
    const db = serviceClient()
    const { data, error } = await db
      .from('agent_live_deliveries')
      .update({ status: 'delivered', platform_post_id: platformPostId, last_error: null })
      .eq('id', deliveryId)
      .eq('status', 'sending')
      .select('id')
    if (error) {
      if (isTableMissingError(error)) return false
      throw error
    }
    return (data?.length ?? 0) > 0
  }

  async markDeliveryFailed({
    deliveryId,
    error: message,
    nextAttemptAt,
  }: {
    deliveryId: string
    error: string
    nextAttemptAt: Date | null
  }) {
    const db = serviceClient()
    // attempts is incremented by the claim RPC on the next claim;
    // here we only persist the outcome of THIS attempt. The worker
    // computed attemptsAfter from the claimed row, so store it via
    // a guarded update on the attempts column instead: read-then-
    // write is unsafe, so use the rpc-free approach of updating
    // with the attempts value embedded by the claim response —
    // the claim returns attempts BEFORE this try; the row update
    // below sets attempts = attempts + 1 through a SQL expression
    // is not available via PostgREST, so the worker passes the
    // outcome and this method increments via a second guarded
    // update keyed on the pre-attempt count.
    const { data: current, error: readError } = await db
      .from('agent_live_deliveries')
      .select('attempts')
      .eq('id', deliveryId)
      .eq('status', 'sending')
      .maybeSingle()
    if (readError) {
      if (isTableMissingError(readError)) return false
      throw readError
    }
    if (!current) return false
    const attempts = (current as { attempts: number }).attempts + 1
    const { data, error } = await db
      .from('agent_live_deliveries')
      .update({
        status: nextAttemptAt === null ? 'dead_letter' : 'queued',
        attempts,
        last_error: message,
        ...(nextAttemptAt ? { next_attempt_at: nextAttemptAt.toISOString() } : {}),
        claimed_at: null,
        claimed_by: null,
      })
      .eq('id', deliveryId)
      .eq('status', 'sending')
      .eq('attempts', attempts - 1)
      .select('id')
    if (error) {
      if (isTableMissingError(error)) return false
      throw error
    }
    return (data?.length ?? 0) > 0
  }

  async markDeliveryNoAdapter(deliveryId: string) {
    const db = serviceClient()
    const { data, error } = await db
      .from('agent_live_deliveries')
      .update({
        status: 'no_adapter',
        last_error: 'no_adapter_configured',
        claimed_at: null,
        claimed_by: null,
      })
      .eq('id', deliveryId)
      .eq('status', 'sending')
      .select('id')
    if (error) {
      if (isTableMissingError(error)) return false
      throw error
    }
    return (data?.length ?? 0) > 0
  }

  async findCredential(keyId: string): Promise<AgentCredentialRecord | null> {
    const db = serviceClient()
    const { data, error } = await db
      .from('agent_live_agents')
      .select('*')
      .eq('key_id', keyId)
      .maybeSingle()
    if (error) {
      if (isTableMissingError(error)) return null
      throw error
    }
    if (!data) return null
    const row = data as {
      agent_id: string
      key_id: string
      display_name: string
      owner_id: string | null
      scopes: string[]
      status: string
      expires_at: string | null
      key_ciphertext: string
      created_at: string
      last_used_at: string | null
    }
    return {
      agentId: row.agent_id,
      keyId: row.key_id,
      displayName: row.display_name,
      ownerId: row.owner_id,
      scopes: (row.scopes ?? []) as AgentCredentialRecord['scopes'],
      status: row.status as AgentCredentialRecord['status'],
      expiresAt: row.expires_at,
      secretCiphertext: row.key_ciphertext,
      createdAt: row.created_at,
      lastUsedAt: row.last_used_at,
    }
  }

  async recordNonce(agentId: string, nonce: string, expiresAt: Date): Promise<boolean> {
    const db = serviceClient()
    const { error } = await db
      .from('agent_live_ingest_nonces')
      .insert({ agent_id: agentId, nonce, expires_at: expiresAt.toISOString() })
    if (error) {
      if (error.code === '23505') return false
      if (isTableMissingError(error)) {
        throw new Error('agent_live_ingest_nonces does not exist (migration 0011 not applied)')
      }
      throw error
    }
    return true
  }

  async touchCredential(keyId: string, usedAt: Date): Promise<void> {
    const db = serviceClient()
    await db
      .from('agent_live_agents')
      .update({ last_used_at: usedAt.toISOString() })
      .eq('key_id', keyId)
  }
}
