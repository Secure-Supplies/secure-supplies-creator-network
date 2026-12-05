import { json } from '../lib/env'
import { getReadiness } from '../lib/agent-live/health'
import { liveStoreOrNull } from '../lib/agent-live/supabaseStore'

/**
 * agent-live-health — liveness vs readiness for Agent Live.
 * GET /.netlify/functions/agent-live-health
 *
 * Liveness: the function responds at all (`live: true` in the
 * body). Readiness: the event-store schema exists and is readable.
 * HTTP 200 only when ready; 503 otherwise, with the precise
 * status so monitors and the /agents/live page can say exactly
 * why the feed is not live (demo mode, not configured, migration
 * 0008/0011 not applied, store unavailable).
 */
export default async (req: Request) => {
  if (req.method !== 'GET') return json({ ok: false, error: 'method_not_allowed' }, 405)
  const readiness = await getReadiness(liveStoreOrNull())
  return json(
    {
      ok: readiness.ready,
      live: true,
      ready: readiness.ready,
      status: readiness.status,
      ...(readiness.reason ? { reason: readiness.reason } : {}),
      service: 'agent-live',
      checked_at: new Date().toISOString(),
    },
    readiness.ready ? 200 : 503,
  )
}
