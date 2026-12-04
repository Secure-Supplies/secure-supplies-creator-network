import { demoUnavailable, isDemoMode, json } from '../lib/env'
import { auditLog, hasSupabaseConfig } from '../lib/supabase'
import { requireStaff } from '../lib/staffAuth'
import { AgentLiveError, moderateEvent } from '../lib/agent-live/service'
import type { AgentLiveStore } from '../lib/agent-live/store'
import { liveStoreOrNull } from '../lib/agent-live/supabaseStore'

/**
 * agent-live-moderate — staff-only event moderation.
 * POST /.netlify/functions/agent-live-moderate
 * Auth: Authorization: Bearer <Supabase access token>, role must
 * be staff (reviewer / finance / administrator / super_admin).
 * Body: { event_id, action: 'approve' | 'reject' }
 *
 * Approving queues delivery jobs for the event's stored
 * destinations — atomically, in the same database transaction
 * (agent_live_moderate RPC, migration 0011); the agent-live-deliver
 * worker processes the queue. Rejecting queues nothing.
 * Decisions are final: an already-decided event returns 409.
 */
export interface AgentLiveModerateDeps {
  store?: AgentLiveStore | null
}

export default async (req: Request, deps?: AgentLiveModerateDeps) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405)
  if (!deps && (isDemoMode() || !hasSupabaseConfig())) {
    return demoUnavailable('Agent Live moderation')
  }
  const staff = await requireStaff(req)
  if (!staff) return json({ ok: false, error: 'unauthorized' }, 401)
  const store = deps?.store ?? liveStoreOrNull()
  if (!store) return demoUnavailable('Agent Live moderation')
  let body: unknown
  try {
    body = (await req.json()) as unknown
  } catch {
    return json({ ok: false, error: 'invalid_json' }, 400)
  }
  try {
    const result = await moderateEvent({ store }, body, staff.id)
    if (!deps) {
      await auditLog({
        actorId: staff.id,
        actorRole: staff.role,
        action: `agent_live_${result.event.approvalState}`,
        entityTable: 'agent_live_events',
        entityId: result.event.id,
        reason: `moderated by ${staff.id}; ${result.queuedDeliveries} deliveries queued`,
      })
    }
    return json({
      ok: true,
      event_id: result.event.id,
      approval_state: result.event.approvalState,
      queued_deliveries: result.queuedDeliveries,
    })
  } catch (err) {
    if (err instanceof AgentLiveError) {
      return json({ ok: false, error: err.code, message: err.message }, err.status)
    }
    throw err
  }
}
