import { isDemoMode, json } from '../lib/env'
import { buildAtomFeed, parsePagination } from '../lib/agent-live/feed'
import type { AgentLiveStore } from '../lib/agent-live/store'
import { liveStoreOrNull } from '../lib/agent-live/supabaseStore'

/**
 * agent-live-atom — public Atom 1.0 feed of approved public events.
 * GET /.netlify/functions/agent-live-atom?page=1&limit=20
 * (also reachable as /agents/feed.xml via the netlify.toml redirect).
 * Same data and same guarantees as agent-live-feed.
 */
export interface AgentLiveAtomDeps {
  store?: AgentLiveStore | null
}

export default async (req: Request, deps?: AgentLiveAtomDeps) => {
  if (req.method !== 'GET') return json({ ok: false, error: 'method_not_allowed' }, 405)
  const url = new URL(req.url)
  const baseUrl = url.origin
  const { page, limit } = parsePagination(url)
  const store = deps?.store ?? liveStoreOrNull()
  if (!store) {
    return new Response(
      buildAtomFeed({
        events: [],
        total: 0,
        page,
        limit,
        baseUrl,
        live: false,
        demoMode: isDemoMode(),
        reason: 'agent_live_not_configured',
      }),
      { headers: { 'content-type': 'application/atom+xml; charset=utf-8' } },
    )
  }
  const { events, total } = await store.listPublicEvents({ limit, offset: (page - 1) * limit })
  return new Response(
    buildAtomFeed({ events, total, page, limit, baseUrl, live: true, demoMode: false }),
    { headers: { 'content-type': 'application/atom+xml; charset=utf-8' } },
  )
}
