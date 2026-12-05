import { demoUnavailable, isDemoMode, json, rateLimit } from '../lib/env'
import { hasSupabaseConfig } from '../lib/supabase'
import { AgentLiveError, ingestEvent } from '../lib/agent-live/service'
import type { AgentLiveStore } from '../lib/agent-live/store'
import { liveStoreOrNull } from '../lib/agent-live/supabaseStore'

/**
 * agent-live-ingest — authenticated canonical event ingestion.
 * POST /.netlify/functions/agent-live-ingest
 *
 * Authentication is PER-AGENT (migration 0011 credentials):
 *   X-SSG-Agent-Key-Id, X-SSG-Timestamp, X-SSG-Nonce,
 *   X-SSG-Signature (HMAC over timestamp.nonce.body — see
 *   lib/agent-live/credentials.ts). Timestamp window + single-use
 *   nonces give replay protection; revoked/expired keys and
 *   missing 'ingest' scope are rejected.
 *
 * The v1 shared secret (AGENT_LIVE_INGEST_SECRET) is accepted
 * ONLY when AGENT_LIVE_ALLOW_LEGACY_SHARED_SECRET=true —
 * a bootstrap mode with no identity and no replay protection.
 *
 * Rate limiting is keyed on the authenticated key id when one is
 * presented (never on X-Forwarded-For, which any client can
 * forge); unauthenticated requests share one small bucket.
 *
 * Accepted events are stored with approval_state = 'pending'.
 * They NEVER publish directly — a staff moderator must approve
 * them via agent-live-moderate first.
 */
export interface AgentLiveIngestDeps {
  store?: AgentLiveStore | null
  secret?: string
  legacyEnabled?: boolean
  now?: Date
}

export default async (req: Request, deps?: AgentLiveIngestDeps) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405)
  const keyId = req.headers.get('x-ssg-agent-key-id')
  const rateKey = keyId ? `agent-live-ingest:agent:${keyId}` : 'agent-live-ingest:unauthenticated'
  if (!rateLimit(rateKey, keyId ? 60 : 10)) {
    return json({ ok: false, error: 'rate_limited' }, 429)
  }
  const store = deps?.store !== undefined ? deps.store : liveStoreOrNull()
  const legacySecret = deps?.secret ?? (process.env.AGENT_LIVE_INGEST_SECRET as string | undefined)
  const legacyEnabled =
    deps?.legacyEnabled ??
    ((process.env.AGENT_LIVE_ALLOW_LEGACY_SHARED_SECRET ?? '').toLowerCase() === 'true' &&
      Boolean(legacySecret))
  if (!deps && (isDemoMode() || !hasSupabaseConfig())) {
    return demoUnavailable('Agent Live event ingestion')
  }
  if (!store) {
    return demoUnavailable('Agent Live event ingestion')
  }
  const rawBody = await req.text()
  try {
    const result = await ingestEvent(
      { store, legacySecret, legacyEnabled, now: deps?.now },
      rawBody,
      {
        keyId,
        timestamp: req.headers.get('x-ssg-timestamp'),
        nonce: req.headers.get('x-ssg-nonce'),
        signature: req.headers.get('x-ssg-signature'),
      },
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
        auth_mode: result.principal.authMode,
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
