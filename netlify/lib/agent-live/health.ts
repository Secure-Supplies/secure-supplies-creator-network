import { isDemoMode } from '../env'
import type { AgentLiveStore } from './store'
import type { AgentLiveReadiness } from './types'

/**
 * Agent Live readiness — the single source of truth for "is the
 * feed actually live?".
 *
 * Liveness (the function process responds) is NOT readiness.
 * Readiness requires the event-store schema to exist and be
 * readable (store.pingSchema). v1 reported live:true whenever
 * Supabase was merely configured, which claimed a live feed while
 * migration 0008 was unapplied and the tables absent — the audit
 * defect this module fixes. Every consumer (JSON feed, Atom feed,
 * health endpoint, page banner via the feed payload) derives its
 * status from here.
 */
export async function getReadiness(
  store: AgentLiveStore | null,
  opts: { demoMode?: boolean } = {},
): Promise<AgentLiveReadiness> {
  const demo = opts.demoMode ?? isDemoMode()
  if (demo) {
    return { status: 'demo_mode', ready: false, reason: 'agent_live_demo_mode' }
  }
  if (!store) {
    return { status: 'not_configured', ready: false, reason: 'agent_live_not_configured' }
  }
  try {
    const ping = await store.pingSchema()
    if (ping === 'table_missing') {
      return { status: 'schema_missing', ready: false, reason: 'agent_live_schema_missing' }
    }
    return { status: 'ready', ready: true }
  } catch {
    return { status: 'store_unavailable', ready: false, reason: 'agent_live_store_unavailable' }
  }
}
