import { describe, expect, it } from 'vitest'
import {
  MAX_DELIVERY_ATTEMPTS,
  STALE_SENDING_MS,
  backoffMs,
  logAdapter,
  runDeliveryWorker,
  unconfiguredAdapter,
  type DestinationAdapter,
} from './deliver'
import { InMemoryAgentLiveStore } from './store'
import type { AgentLiveDestination, AgentLiveEvent } from './types'

const T0 = new Date('2026-12-04T12:00:00.000Z')

function approvedEventWithDestinations(
  store: InMemoryAgentLiveStore,
  destinations: AgentLiveEvent['destinations'],
): Promise<string> {
  return store
    .insertEvent({
      eventType: 'community.announcement',
      actorId: null,
      ownerId: null,
      department: null,
      visibility: 'public',
      sourcePlatform: 'api',
      title: 'Announcement',
      body: 'Something happened.',
      url: null,
      attributionRef: null,
      destinations,
      idempotencyKey: `deliver-test-${Math.random().toString(36).slice(2)}`,
      metadata: {},
    })
    .then(async (result) => {
      const id = result.event!.id
      await store.moderateAtomic(id, 'approved', 'staff-1')
      return id
    })
}

function adapterMap(
  overrides: Partial<Record<AgentLiveDestination, DestinationAdapter>> = {},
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
  const map = new Map<AgentLiveDestination, DestinationAdapter>()
  for (const d of destinations) map.set(d, overrides[d] ?? unconfiguredAdapter(d))
  return map
}

describe('runDeliveryWorker', () => {
  it('parks rows as no_adapter when nothing is configured — never fakes delivery', async () => {
    const store = new InMemoryAgentLiveStore()
    const eventId = await approvedEventWithDestinations(store, ['discord', 'telegram'])
    const summary = await runDeliveryWorker({
      store,
      adapters: adapterMap(),
      workerId: 'w1',
      now: T0,
    })
    expect(summary).toMatchObject({ claimed: 2, delivered: 0, noAdapter: 2, deadLettered: 0 })
    const rows = store.deliveryRows(eventId)
    expect(rows.every((r) => r.status === 'no_adapter')).toBe(true)
    expect(rows.every((r) => r.lastError === 'no_adapter_configured')).toBe(true)
    expect(rows.every((r) => r.platformPostId === null)).toBe(true)
  })

  it('delivers parked rows once an adapter exists, recording the receipt', async () => {
    const store = new InMemoryAgentLiveStore()
    const eventId = await approvedEventWithDestinations(store, ['discord'])
    await runDeliveryWorker({ store, adapters: adapterMap(), workerId: 'w1', now: T0 })
    const lines: string[] = []
    const summary = await runDeliveryWorker({
      store,
      adapters: adapterMap({ discord: logAdapter('discord', (l) => lines.push(l)) }),
      workerId: 'w2',
      now: T0,
    })
    expect(summary).toMatchObject({ claimed: 1, delivered: 1 })
    const [row] = store.deliveryRows(eventId)
    expect(row?.status).toBe('delivered')
    expect(row?.platformPostId).toMatch(/^log:/)
    expect(lines).toHaveLength(1)
  })

  it('schedules a retry with backoff after a failed attempt', async () => {
    const store = new InMemoryAgentLiveStore()
    const eventId = await approvedEventWithDestinations(store, ['discord'])
    const failing: DestinationAdapter = {
      destination: 'discord',
      async deliver() {
        throw new Error('platform 500')
      },
    }
    const summary = await runDeliveryWorker({
      store,
      adapters: adapterMap({ discord: failing }),
      workerId: 'w1',
      now: T0,
    })
    expect(summary).toMatchObject({ claimed: 1, delivered: 0, retried: 1 })
    const [row] = store.deliveryRows(eventId)
    expect(row?.status).toBe('queued')
    expect(row?.attempts).toBe(1)
    expect(row?.lastError).toBe('platform 500')
    // Not due again until the backoff elapses.
    const early = await store.claimDueDeliveries({
      limit: 10,
      workerId: 'w2',
      now: T0,
      staleSendingMs: STALE_SENDING_MS,
    })
    expect(early).toHaveLength(0)
    const due = await store.claimDueDeliveries({
      limit: 10,
      workerId: 'w2',
      now: new Date(T0.getTime() + backoffMs(1)),
      staleSendingMs: STALE_SENDING_MS,
    })
    expect(due).toHaveLength(1)
  })

  it('dead-letters after the maximum attempts', async () => {
    const store = new InMemoryAgentLiveStore()
    const eventId = await approvedEventWithDestinations(store, ['discord'])
    const failing: DestinationAdapter = {
      destination: 'discord',
      async deliver() {
        throw new Error('always down')
      },
    }
    let now = T0
    for (let i = 0; i < MAX_DELIVERY_ATTEMPTS; i++) {
      await runDeliveryWorker({
        store,
        adapters: adapterMap({ discord: failing }),
        workerId: 'w1',
        now,
      })
      now = new Date(now.getTime() + backoffMs(i + 1) + 1000)
    }
    const [row] = store.deliveryRows(eventId)
    expect(row?.status).toBe('dead_letter')
    expect(row?.attempts).toBe(MAX_DELIVERY_ATTEMPTS)
    // Dead letters are never claimed again.
    const jobs = await store.claimDueDeliveries({
      limit: 10,
      workerId: 'w2',
      now: new Date(now.getTime() + 24 * 3600 * 1000),
      staleSendingMs: STALE_SENDING_MS,
    })
    expect(jobs).toHaveLength(0)
  })

  it('recovers a row stranded in sending by a crashed worker', async () => {
    const store = new InMemoryAgentLiveStore()
    const eventId = await approvedEventWithDestinations(store, ['discord'])
    const claimed = await store.claimDueDeliveries({
      limit: 10,
      workerId: 'crashed-worker',
      now: T0,
      staleSendingMs: STALE_SENDING_MS,
    })
    expect(claimed).toHaveLength(1)
    // A fresh claim before the stale window gets nothing…
    const tooEarly = await store.claimDueDeliveries({
      limit: 10,
      workerId: 'w2',
      now: new Date(T0.getTime() + 1000),
      staleSendingMs: STALE_SENDING_MS,
    })
    expect(tooEarly).toHaveLength(0)
    // …but after it, the row is recovered and can be delivered.
    const summary = await runDeliveryWorker({
      store,
      adapters: adapterMap({ discord: logAdapter('discord', () => {}) }),
      workerId: 'w2',
      now: new Date(T0.getTime() + STALE_SENDING_MS + 1000),
    })
    expect(summary).toMatchObject({ claimed: 1, delivered: 1 })
    expect(store.deliveryRows(eventId)[0]?.status).toBe('delivered')
  })

  it('backoff grows exponentially and is capped', () => {
    expect(backoffMs(0)).toBe(60_000)
    expect(backoffMs(1)).toBe(120_000)
    expect(backoffMs(2)).toBe(240_000)
    expect(backoffMs(20)).toBe(3_600_000)
  })
})
