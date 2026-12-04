import { json } from '../lib/env'
import { buildJsonFeed, parsePagination } from '../lib/agent-live/feed'
import { getReadiness } from '../lib/agent-live/health'
import type { AgentLiveStore } from '../lib/agent-live/store'
import { liveStoreOrNull } from '../lib/agent-live/supabaseStore'

/**
 * agent-live-feed — public JSON Feed 1.1 of approved public events.
 * GET /.netlify/functions/agent-live-feed?page=1&limit=20
 * (also reachable as /agents/feed.json via the netlify.toml redirect).
 *
 * Only approved public events are ever listed. `live` in the
 * payload is TRUE only when readiness checks pass — the event
 * schema exists and is readable (health.ts). Configuration alone
 * (demo off, Supabase env present) is NOT enough: with migration
 * 0008 unapplied the feed returns a valid empty feed with
 * live:false, status:'schema_missing'. It never invents events.
 */
export interface AgentLiveFeedDeps {
  store?: AgentLiveStore | null
}

export default async (req: Request, deps?: AgentLiveFeedDeps) => {
  if (req.method !== 'GET') return json({ ok: false, error: 'method_not_allowed' }, 405)
  const url = new URL(req.url)
  const baseUrl = url.origin
  const { page, limit } = parsePagination(url)
  const store = deps?.store !== undefined ? deps.store : liveStoreOrNull()
  const readiness = await getReadiness(store, { demoMode: deps ? false : undefined })
  if (!readiness.ready || !store) {
    return json(
      buildJsonFeed({
        events: [],
        total: 0,
        page,
        limit,
        baseUrl,
        live: false,
        demoMode: readiness.status === 'demo_mode',
        status: readiness.status,
        reason: readiness.reason,
      }),
    )
  }
  const { events, total } = await store.listPublicEvents({ limit, offset: (page - 1) * limit })
  return json(
    buildJsonFeed({
      events,
      total,
      page,
      limit,
      baseUrl,
      live: true,
      demoMode: false,
      status: readiness.status,
    }),
  )
}
