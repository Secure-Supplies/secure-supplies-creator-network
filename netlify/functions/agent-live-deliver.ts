import { adaptersFromEnv, runDeliveryWorker } from '../lib/agent-live/deliver'
import { liveStoreOrNull } from '../lib/agent-live/supabaseStore'

/**
 * agent-live-deliver — the Agent Live delivery worker.
 * Scheduled (netlify.toml: every 5 minutes). Claims due rows from
 * agent_live_deliveries and attempts delivery per destination.
 *
 * No platform posting credentials are configured yet, so today
 * every claimed row is honestly parked as 'no_adapter' — nothing
 * is reported delivered that was not. When adapters are wired
 * (adaptersFromEnv), the same worker delivers, retries with
 * backoff, and dead-letters after MAX_DELIVERY_ATTEMPTS.
 */
export default async () => {
  const store = liveStoreOrNull()
  if (!store) {
    console.log('agent-live-deliver: store not configured (demo mode or missing Supabase env); nothing to do')
    return new Response(null, { status: 200 })
  }
  const summary = await runDeliveryWorker({
    store,
    adapters: adaptersFromEnv(),
    workerId: `netlify-${Date.now()}`,
    batchSize: 25,
  })
  console.log('agent-live-deliver summary', JSON.stringify(summary))
  return new Response(null, { status: 200 })
}
