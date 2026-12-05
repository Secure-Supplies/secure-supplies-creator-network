import { describe, expect, it } from 'vitest'
import feedHandler from '../../functions/agent-live-feed'
import { getReadiness } from './health'
import { InMemoryAgentLiveStore } from './store'

/**
 * Truthful live status (audit defect #1): the feed must not claim
 * live merely because a store is configured. It is live only when
 * the schema ping succeeds.
 */
describe('getReadiness', () => {
  it('is not_configured when there is no store', async () => {
    const readiness = await getReadiness(null, { demoMode: false })
    expect(readiness).toMatchObject({ status: 'not_configured', ready: false })
  })

  it('is schema_missing when the tables do not exist', async () => {
    const store = new InMemoryAgentLiveStore()
    store.schemaMissing = true
    const readiness = await getReadiness(store, { demoMode: false })
    expect(readiness).toMatchObject({ status: 'schema_missing', ready: false })
  })

  it('is ready only when the schema ping passes', async () => {
    const store = new InMemoryAgentLiveStore()
    const readiness = await getReadiness(store, { demoMode: false })
    expect(readiness).toMatchObject({ status: 'ready', ready: true })
  })

  it('demo mode is never ready, even with a healthy store', async () => {
    const store = new InMemoryAgentLiveStore()
    const readiness = await getReadiness(store, { demoMode: true })
    expect(readiness).toMatchObject({ status: 'demo_mode', ready: false })
  })
})

describe('agent-live-feed function', () => {
  it('reports live:false + schema_missing when the tables are absent', async () => {
    const store = new InMemoryAgentLiveStore()
    store.schemaMissing = true
    const res = await feedHandler(new Request('https://example.test/agents/feed.json'), { store })
    const body = (await res.json()) as { live: boolean; status: string; items: unknown[] }
    expect(body.live).toBe(false)
    expect(body.status).toBe('schema_missing')
    expect(body.items).toEqual([])
  })

  it('reports live:true + ready when the schema exists', async () => {
    const store = new InMemoryAgentLiveStore()
    const inserted = await store.insertEvent({
      eventType: 'agent.registered',
      actorId: null,
      ownerId: null,
      department: null,
      visibility: 'public',
      sourcePlatform: 'api',
      title: 'New agent joined',
      body: 'A new agent joined.',
      url: null,
      attributionRef: null,
      destinations: [],
      idempotencyKey: 'readiness-test-key-1',
      metadata: {},
    })
    await store.moderateAtomic(inserted.event!.id, 'approved', 'staff-1')
    const res = await feedHandler(new Request('https://example.test/agents/feed.json'), { store })
    const body = (await res.json()) as { live: boolean; status: string; items: unknown[] }
    expect(body.live).toBe(true)
    expect(body.status).toBe('ready')
    expect(body.items).toHaveLength(1)
  })

  it('reports not_configured when no store exists', async () => {
    const res = await feedHandler(new Request('https://example.test/agents/feed.json'), {
      store: null,
    })
    const body = (await res.json()) as { live: boolean; status: string }
    expect(body.live).toBe(false)
    expect(body.status).toBe('not_configured')
  })
})
