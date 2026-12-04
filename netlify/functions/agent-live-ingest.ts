import { demoUnavailable, isDemoMode, json, rateLimit } from '../lib/env'
import { hasSupabaseConfig } from '../lib/supabase'
import { AgentLiveError, ingestEvent } from '../lib/agent-live/service'
import type { AgentLiveStore } from '../lib/agent-live/store'
import { liveStoreOrNull } from '../lib/agent-live/supabaseStore'

/**
 * agent-live-ingest — HMAC-signed canonical event ingestion.
 * POST /.netlify/functions/agent-live-ingest
 * Headers: X-SSG-Signature: sha256=<hmac of the raw body>
 * Secret: AGENT_LIVE_INGEST_SECRET (server-side only).
 *
 * Accepted events are stored with approval_state = 'pending'.
 * They NEVER publish directly — a staff moderator must approve
 * them via agent-live-moderate first. A repeated idempotency_key
 * returns { duplicate: true } instead of a second event.
 */
export interface AgentLiveIngestDeps {
  store?: AgentLiveStore | null
  secret?: string
}

export default async (req: Request, deps?: AgentLiveIngestDeps) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405)
  if (!rateLimit(`agent-live-ingest:${req.headers.get('x-forwarded-for') ?? 'unknown'}`, 60)) {
    return json({ ok: false, error: 'rate_limited' }, 429)
  }
  const store = deps?.store ?? liveStoreOrNull()
  const secret = deps?.secret ?? (process.env.AGENT_LIVE_INGEST_SECRET as string | undefined)
  if (!deps && (isDemoMode() || !hasSupabaseConfig() || !secret)) {
    return demoUnavailable('Agent Live event ingestion')
  }
  if (!store || !secret) {
    return demoUnavailable('Agent Live event ingestion')
  }
  const rawBody = await req.text()
  try {
    const result = await ingestEvent(
      { store, secret },
      rawBody,
      req.headers.get('x-ssg-signature'),
    )
    if (result.status === 'duplicate') {
      return json({ ok: true, duplicate: true, message: 'Event already received.' })
    }
    return json(
      {
        ok: true,
        status: 'accepted',
        event_id: result.event?.id ?? null,
        approval_state: 'pending',
        message: 'Event queued for staff moderation; it is not public yet.',
      },
      202,
    )
  } catch (err) {
    if (err instanceof AgentLiveError) {
      return json({ ok: false, error: err.code, message: err.message }, err.status)
    }
    throw err
  }
}
