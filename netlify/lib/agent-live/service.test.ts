import { describe, expect, it } from 'vitest'
import { signIngestBody } from './auth'
import { AgentLiveError, ingestEvent, moderateEvent } from './service'
import { InMemoryAgentLiveStore } from './store'

const SECRET = 'test-ingest-secret-12345678'

function ingestBody(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    event_type: 'agent.registered',
    title: 'New agent joined',
    body: 'A new agent joined the network.',
    idempotency_key: 'ingest-test-key-001',
    destinations: ['discord', 'telegram'],
    ...overrides,
  })
}

async function acceptedEventId(
  store: InMemoryAgentLiveStore,
  body: string,
): Promise<string> {
  const result = await ingestEvent(
    { store, secret: SECRET },
    body,
    signIngestBody(SECRET, body),
  )
  expect(result.status).toBe('accepted')
  expect(result.event).not.toBeNull()
  return result.event!.id
}

describe('ingestEvent', () => {
  it('accepts a valid signed event as pending, never public', async () => {
    const store = new InMemoryAgentLiveStore()
    const id = await acceptedEventId(store, ingestBody())
    const stored = await store.getEvent(id)
    expect(stored?.approvalState).toBe('pending')
    // Pending events are invisible to the public feed.
    const feed = await store.listPublicEvents({ limit: 20, offset: 0 })
    expect(feed.total).toBe(0)
  })

  it('returns duplicate for a repeated idempotency key, with one event stored', async () => {
    const store = new InMemoryAgentLiveStore()
    const body = ingestBody()
    await acceptedEventId(store, body)
    const again = await ingestEvent({ store, secret: SECRET }, body, signIngestBody(SECRET, body))
    expect(again.status).toBe('duplicate')
    const feed = await store.listPublicEvents({ limit: 20, offset: 0 })
    expect(feed.total).toBe(0)
  })

  it('rejects a missing signature', async () => {
    const store = new InMemoryAgentLiveStore()
    await expect(
      ingestEvent({ store, secret: SECRET }, ingestBody(), null),
    ).rejects.toMatchObject({ status: 401, code: 'invalid_signature' })
  })

  it('rejects a tampered body', async () => {
    const store = new InMemoryAgentLiveStore()
    const body = ingestBody()
    const tampered = body.replace('New agent joined', 'New agent pwned')
    await expect(
      ingestEvent({ store, secret: SECRET }, tampered, signIngestBody(SECRET, body)),
    ).rejects.toMatchObject({ status: 401, code: 'invalid_signature' })
  })

  it('rejects an unknown event type', async () => {
    const store = new InMemoryAgentLiveStore()
    const body = ingestBody({ event_type: 'agent.exploded' })
    await expect(
      ingestEvent({ store, secret: SECRET }, body, signIngestBody(SECRET, body)),
    ).rejects.toMatchObject({ status: 400, code: 'invalid_event' })
  })

  it('rejects a missing idempotency key', async () => {
    const store = new InMemoryAgentLiveStore()
    const body = JSON.stringify({
      event_type: 'community.announcement',
      title: 'Hello',
      body: 'Hello world',
    })
    await expect(
      ingestEvent({ store, secret: SECRET }, body, signIngestBody(SECRET, body)),
    ).rejects.toMatchObject({ status: 400, code: 'invalid_event' })
  })
})

describe('moderateEvent', () => {
  it('approving queues one delivery per stored destination and publishes the event', async () => {
    const store = new InMemoryAgentLiveStore()
    const id = await acceptedEventId(store, ingestBody())
    const result = await moderateEvent(
      { store },
      { event_id: id, action: 'approve' },
      '00000000-0000-4000-8000-000000000001',
    )
    expect(result.event.approvalState).toBe('approved')
    expect(result.queuedDeliveries).toBe(2)
    expect(store.queuedDeliveryCount(id)).toBe(2)
    const feed = await store.listPublicEvents({ limit: 20, offset: 0 })
    expect(feed.total).toBe(1)
  })

  it('rejecting queues no deliveries and keeps the event out of the feed', async () => {
    const store = new InMemoryAgentLiveStore()
    const id = await acceptedEventId(store, ingestBody())
    const result = await moderateEvent(
      { store },
      { event_id: id, action: 'reject' },
      '00000000-0000-4000-8000-000000000001',
    )
    expect(result.event.approvalState).toBe('rejected')
    expect(result.queuedDeliveries).toBe(0)
    expect(store.queuedDeliveryCount(id)).toBe(0)
    const feed = await store.listPublicEvents({ limit: 20, offset: 0 })
    expect(feed.total).toBe(0)
  })

  it('a member-visibility event never appears in the public feed even when approved', async () => {
    const store = new InMemoryAgentLiveStore()
    const id = await acceptedEventId(
      store,
      ingestBody({ visibility: 'member', idempotency_key: 'ingest-test-key-002' }),
    )
    await moderateEvent(
      { store },
      { event_id: id, action: 'approve' },
      '00000000-0000-4000-8000-000000000001',
    )
    const feed = await store.listPublicEvents({ limit: 20, offset: 0 })
    expect(feed.total).toBe(0)
  })

  it('a second decision on the same event is a conflict, not a silent overwrite', async () => {
    const store = new InMemoryAgentLiveStore()
    const id = await acceptedEventId(store, ingestBody())
    await moderateEvent(
      { store },
      { event_id: id, action: 'approve' },
      '00000000-0000-4000-8000-000000000001',
    )
    await expect(
      moderateEvent(
        { store },
        { event_id: id, action: 'reject' },
        '00000000-0000-4000-8000-000000000001',
      ),
    ).rejects.toMatchObject({ status: 409, code: 'already_decided' })
  })

  it('moderating an unknown event is a 404', async () => {
    const store = new InMemoryAgentLiveStore()
    await expect(
      moderateEvent(
        { store },
        { event_id: '11111111-1111-4111-8111-111111111111', action: 'approve' },
        '00000000-0000-4000-8000-000000000001',
      ),
    ).rejects.toMatchObject({ status: 404, code: 'event_not_found' })
  })
})

describe('AgentLiveError', () => {
  it('carries a status and a machine-readable code', () => {
    const err = new AgentLiveError(401, 'invalid_signature', 'bad sig')
    expect(err.status).toBe(401)
    expect(err.code).toBe('invalid_signature')
  })
})
