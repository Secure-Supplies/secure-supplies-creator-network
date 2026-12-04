import { isDemoMode, json } from '../lib/env'
import { buildJsonFeed, parsePagination } from '../lib/agent-live/feed'
import type { AgentLiveStore } from '../lib/agent-live/store'
import { liveStoreOrNull } from '../lib/agent-live/supabaseStore'

/**
 * agent-live-feed — public JSON Feed 1.1 of approved public events.
 * GET /.netlify/functions/agent-live-feed?page=1&limit=20
 * (also reachable as /agents/feed.json via the netlify.toml redirect).
 *
 * Only approved public events are ever listed. When Agent Live is
 * not configured yet (demo mode / no Supabase / migration 0008
 * not applied) it returns a valid empty feed with live:false —
 * never fictional events.
 */
export interface AgentLiveFeedDeps {
  store?: AgentLiveStore | null
}

export default async (req: Request, deps?: AgentLiveFeedDeps) => {
  if (req.method !== 'GET') return json({ ok: false, error: 'method_not_allowed' }, 405)
  const url = new URL(req.url)
  const baseUrl = url.origin
  const { page, limit } = parsePagination(url)
  const store = deps?.store ?? liveStoreOrNull()
  if (!store) {
    return json(
      buildJsonFeed({
        events: [],
        total: 0,
        page,
        limit,
        baseUrl,
        live: false,
        demoMode: isDemoMode(),
        reason: 'agent_live_not_configured',
      }),
    )
  }
  const { events, total } = await store.listPublicEvents({ limit, offset: (page - 1) * limit })
  return json(
    buildJsonFeed({ events, total, page, limit, baseUrl, live: true, demoMode: false }),
  )
}
