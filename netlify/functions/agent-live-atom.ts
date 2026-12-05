import { json } from '../lib/env'
import { buildAtomFeed, parsePagination } from '../lib/agent-live/feed'
import { getReadiness } from '../lib/agent-live/health'
import type { AgentLiveStore } from '../lib/agent-live/store'
import { liveStoreOrNull } from '../lib/agent-live/supabaseStore'

/**
 * agent-live-atom — public Atom 1.0 feed of approved public events.
 * GET /.netlify/functions/agent-live-atom?page=1&limit=20
 * (also reachable as /agents/feed.xml via the netlify.toml redirect).
 * Same data and same readiness guarantees as agent-live-feed: when
 * the event schema is absent the feed is valid but EMPTY — Atom
 * has no live flag, so readiness is reported by the JSON feed and
 * the agent-live-health endpoint instead.
 */
export interface AgentLiveAtomDeps {
  store?: AgentLiveStore | null
}

export default async (req: Request, deps?: AgentLiveAtomDeps) => {
  if (req.method !== 'GET') return json({ ok: false, error: 'method_not_allowed' }, 405)
  const url = new URL(req.url)
  const baseUrl = url.origin
  const { page, limit } = parsePagination(url)
  const store = deps?.store !== undefined ? deps.store : liveStoreOrNull()
  const readiness = await getReadiness(store, { demoMode: deps ? false : undefined })
  const headers = { 'content-type': 'application/atom+xml; charset=utf-8' }
  if (!readiness.ready || !store) {
    return new Response(
      buildAtomFeed({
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
      { headers },
    )
  }
  const { events, total } = await store.listPublicEvents({ limit, offset: (page - 1) * limit })
  return new Response(
    buildAtomFeed({
      events,
      total,
      page,
      limit,
      baseUrl,
      live: true,
      demoMode: false,
      status: readiness.status,
    }),
    { headers },
  )
}
