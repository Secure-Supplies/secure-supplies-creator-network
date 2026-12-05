import type { AgentLiveStore } from './store'
import type { AgentLiveDestination, AgentLiveEvent, DeliveryJob } from './types'

/**
 * Agent Live delivery worker — the distributor v1 never had.
 *
 * v1 stopped at the queue: approving an event wrote
 * agent_live_deliveries rows that nothing ever processed. This
 * worker (run by the agent-live-deliver scheduled function)
 * claims due rows, attempts delivery through a per-destination
 * adapter, and records the outcome on the row:
 *
 *   delivered    — adapter confirmed; platform_post_id recorded.
 *   retry        — adapter failed; attempts+1, next attempt at
 *                  now + backoff (60s × 2^attempts, capped 1h).
 *   dead_letter  — attempts reached MAX_DELIVERY_ATTEMPTS.
 *   no_adapter   — NO adapter is configured for the destination.
 *                  This is an honest parked state, NOT a success:
 *                  no platform credentials exist yet, so today
 *                  every real destination parks here instead of
 *                  faking a delivery. Rows become claimable again
 *                  automatically once an adapter is configured.
 *
 * Claiming is atomic in the store (RPC with FOR UPDATE SKIP
 * LOCKED in production), and rows stranded in 'sending' by a
 * crashed worker are reclaimed after STALE_SENDING_MS — so the
 * worker is idempotent and safe to run on a schedule.
 */

export const MAX_DELIVERY_ATTEMPTS = 5
export const STALE_SENDING_MS = 10 * 60 * 1000
const BASE_BACKOFF_MS = 60 * 1000
const MAX_BACKOFF_MS = 60 * 60 * 1000

export function backoffMs(attempts: number): number {
  return Math.min(BASE_BACKOFF_MS * 2 ** attempts, MAX_BACKOFF_MS)
}

export type DeliveryOutcome =
  | { kind: 'delivered'; platformPostId: string | null }
  | { kind: 'no_adapter' }

/**
 * A destination adapter performs ONE real delivery. Throwing
 * means the attempt failed (retry/dead-letter path). Returning
 * { kind: 'no_adapter' } means no integration is configured —
 * never report that as delivered.
 */
export interface DestinationAdapter {
  destination: AgentLiveDestination
  deliver(event: AgentLiveEvent, job: DeliveryJob): Promise<DeliveryOutcome>
}

/** The honest default: no platform integration configured. */
export function unconfiguredAdapter(destination: AgentLiveDestination): DestinationAdapter {
  return {
    destination,
    async deliver() {
      return { kind: 'no_adapter' }
    },
  }
}

/**
 * Log-sink adapter — a REAL delivery to an internal log only.
 * Enabled solely by AGENT_LIVE_DELIVERY_LOG_ONLY=true (local/dev
 * verification of the worker mechanics). Its receipts are labelled
 * `log:` so they can never be mistaken for platform posts.
 */
export function logAdapter(
  destination: AgentLiveDestination,
  sink: (line: string) => void = (line) => console.log(line),
): DestinationAdapter {
  return {
    destination,
    async deliver(event, job) {
      sink(
        `[agent-live:log-delivery] ${destination} event=${event.id} delivery=${job.deliveryId} title=${JSON.stringify(event.title)}`,
      )
      return { kind: 'delivered', platformPostId: `log:${job.deliveryId}` }
    },
  }
}

/**
 * Build the adapter registry from the environment. Today NO
 * platform posting credentials are wired into Agent Live, so
 * every destination resolves to the unconfigured adapter unless
 * the explicit log-only dev sink is enabled. When real platform
 * integrations land, they register here — the worker does not
 * change.
 */
export function adaptersFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): Map<AgentLiveDestination, DestinationAdapter> {
  const destinations: AgentLiveDestination[] = [
    'github',
    'discord',
    'telegram',
    'slack',
    'moltbook',
    'linkedin',
    'facebook',
  ]
  const logOnly = (env.AGENT_LIVE_DELIVERY_LOG_ONLY ?? '').toLowerCase() === 'true'
  const map = new Map<AgentLiveDestination, DestinationAdapter>()
  for (const destination of destinations) {
    map.set(destination, logOnly ? logAdapter(destination) : unconfiguredAdapter(destination))
  }
  return map
}

export interface DeliveryRunSummary {
  claimed: number
  delivered: number
  retried: number
  deadLettered: number
  noAdapter: number
  failures: Array<{ deliveryId: string; destination: string; error: string }>
}

export interface RunDeliveryWorkerDeps {
  store: AgentLiveStore
  adapters: Map<AgentLiveDestination, DestinationAdapter>
  workerId: string
  now?: Date
  batchSize?: number
}

/** Process one batch of due deliveries. Never throws per-row. */
export async function runDeliveryWorker(deps: RunDeliveryWorkerDeps): Promise<DeliveryRunSummary> {
  const now = deps.now ?? new Date()
  const jobs = await deps.store.claimDueDeliveries({
    limit: deps.batchSize ?? 25,
    workerId: deps.workerId,
    now,
    staleSendingMs: STALE_SENDING_MS,
  })
  const summary: DeliveryRunSummary = {
    claimed: jobs.length,
    delivered: 0,
    retried: 0,
    deadLettered: 0,
    noAdapter: 0,
    failures: [],
  }
  for (const job of jobs) {
    const adapter = deps.adapters.get(job.destination) ?? unconfiguredAdapter(job.destination)
    try {
      const outcome = await adapter.deliver(job.event, job)
      if (outcome.kind === 'no_adapter') {
        await deps.store.markDeliveryNoAdapter(job.deliveryId)
        summary.noAdapter += 1
        continue
      }
      await deps.store.markDeliveryDelivered(job.deliveryId, outcome.platformPostId)
      summary.delivered += 1
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      const attemptsAfter = job.attempts + 1
      const dead = attemptsAfter >= MAX_DELIVERY_ATTEMPTS
      await deps.store.markDeliveryFailed({
        deliveryId: job.deliveryId,
        error: message,
        nextAttemptAt: dead ? null : new Date(now.getTime() + backoffMs(attemptsAfter)),
      })
      if (dead) summary.deadLettered += 1
      else summary.retried += 1
      summary.failures.push({ deliveryId: job.deliveryId, destination: job.destination, error: message })
    }
  }
  return summary
}
