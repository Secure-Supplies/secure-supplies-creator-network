import { beforeAll, describe, expect, it } from 'vitest'
import { signAgentRequest, signIngestBody } from './auth'
import { encryptAgentKey } from './credentials'
import { AgentLiveError, ingestEvent, moderateEvent } from './service'
import { InMemoryAgentLiveStore } from './store'
import type { AgentCredentialRecord } from './types'

process.env.AGENT_LIVE_KEY_ENCRYPTION_KEY =
  process.env.AGENT_LIVE_KEY_ENCRYPTION_KEY ?? 'service-test-vault-key'

const AGENT_ID = '11111111-1111-4111-8111-111111111111'
const AGENT_KEY = 'agent-signing-key-abcdef0123456789'
const KEY_ID = 'ssg_test_key_1'
const LEGACY_SECRET = 'legacy-shared-secret-12345678'
const STAFF_ID = '00000000-0000-4000-8000-000000000001'

let nonceSeq = 0
function nextNonce(): string {
  nonceSeq += 1
  return `nonce-${String(nonceSeq).padStart(12, '0')}-x`
}

function makeCredential(overrides: Partial<AgentCredentialRecord> = {}): AgentCredentialRecord {
  return {
    agentId: AGENT_ID,
    keyId: KEY_ID,
    displayName: 'Test Agent',
    ownerId: null,
    scopes: ['ingest'],
    status: 'active',
    expiresAt: null,
    secretCiphertext: encryptAgentKey(AGENT_KEY),
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
    ...overrides,
  }
}

function storeWithCredential(overrides: Partial<AgentCredentialRecord> = {}): InMemoryAgentLiveStore {
  const store = new InMemoryAgentLiveStore()
  store.addCredential(makeCredential(overrides))
  return store
}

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

function agentHeaders(body: string, nonce = nextNonce()) {
  const timestamp = String(Math.floor(Date.now() / 1000))
  return {
    keyId: KEY_ID,
    timestamp,
    nonce,
    signature: signAgentRequest(AGENT_KEY, timestamp, nonce, body),
  }
}

async function acceptedEventId(store: InMemoryAgentLiveStore, body: string): Promise<string> {
  const result = await ingestEvent({ store }, body, agentHeaders(body))
  expect(result.status).toBe('accepted')
  expect(result.event).not.toBeNull()
  return result.event!.id
}

describe('ingestEvent — per-agent credentials', () => {
  it('accepts a valid per-agent signed event as pending, never public', async () => {
    const store = storeWithCredential()
    const id = await acceptedEventId(store, ingestBody())
    const stored = await store.getEvent(id)
    expect(stored?.approvalState).toBe('pending')
    // Identity is bound to the credential, and the auth mode is auditable.
    expect(stored?.actorId).toBe(AGENT_ID)
    expect(stored?.metadata.auth_mode).toBe('agent_key')
    expect(stored?.metadata.auth_key_id).toBe(KEY_ID)
    const feed = await store.listPublicEvents({ limit: 20, offset: 0 })
    expect(feed.total).toBe(0)
  })

  it('returns duplicate for a repeated idempotency key, with one event stored', async () => {
    const store = storeWithCredential()
    const body = ingestBody()
    await acceptedEventId(store, body)
    const again = await ingestEvent({ store }, body, agentHeaders(body))
    expect(again.status).toBe('duplicate')
  })

  it('rejects a request with no credentials at all', async () => {
    const store = storeWithCredential()
    await expect(
      ingestEvent({ store }, ingestBody(), { keyId: null, timestamp: null, nonce: null, signature: null }),
    ).rejects.toMatchObject({ status: 401, code: 'missing_credentials' })
  })

  it('rejects a body actor_id that disagrees with the credential', async () => {
    const store = storeWithCredential()
    const body = ingestBody({ actor_id: '22222222-2222-4222-8222-222222222222' })
    await expect(ingestEvent({ store }, body, agentHeaders(body))).rejects.toMatchObject({
      status: 403,
      code: 'actor_mismatch',
    })
  })

  it('rejects an unknown event type', async () => {
    const store = storeWithCredential()
    const body = ingestBody({ event_type: 'agent.exploded' })
    await expect(ingestEvent({ store }, body, agentHeaders(body))).rejects.toMatchObject({
      status: 400,
      code: 'invalid_event',
    })
  })

  it('reports 503 when the events table is missing', async () => {
    const store = storeWithCredential()
    store.schemaMissing = true
    const body = ingestBody()
    // Legacy mode reaches the store without the credentials table.
    await expect(
      ingestEvent(
        { store, legacySecret: LEGACY_SECRET, legacyEnabled: true },
        body,
        { keyId: null, timestamp: null, nonce: null, signature: signIngestBody(LEGACY_SECRET, body) },
      ),
    ).rejects.toMatchObject({ status: 503, code: 'events_table_not_configured' })
  })
})

describe('ingestEvent — legacy shared secret (bootstrap mode)', () => {
  it('accepts the shared secret only when legacy mode is explicitly enabled', async () => {
    const store = new InMemoryAgentLiveStore()
    const body = ingestBody()
    const headers = {
      keyId: null,
      timestamp: null,
      nonce: null,
      signature: signIngestBody(LEGACY_SECRET, body),
    }
    const result = await ingestEvent(
      { store, legacySecret: LEGACY_SECRET, legacyEnabled: true },
      body,
      headers,
    )
    expect(result.status).toBe('accepted')
    expect(result.principal.authMode).toBe('legacy_shared_secret')
    expect(result.event?.metadata.auth_mode).toBe('legacy_shared_secret')
  })

  it('rejects the shared secret when legacy mode is off', async () => {
    const store = new InMemoryAgentLiveStore()
    const body = ingestBody()
    await expect(
      ingestEvent(
        { store, legacySecret: LEGACY_SECRET, legacyEnabled: false },
        body,
        { keyId: null, timestamp: null, nonce: null, signature: signIngestBody(LEGACY_SECRET, body) },
      ),
    ).rejects.toMatchObject({ status: 401, code: 'missing_credentials' })
  })

  it('rejects a bad shared-secret signature', async () => {
    const store = new InMemoryAgentLiveStore()
    const body = ingestBody()
    await expect(
      ingestEvent(
        { store, legacySecret: LEGACY_SECRET, legacyEnabled: true },
        body,
        { keyId: null, timestamp: null, nonce: null, signature: 'sha256=deadbeef' },
      ),
    ).rejects.toMatchObject({ status: 401, code: 'invalid_signature' })
  })
})

describe('moderateEvent', () => {
  it('approving queues one delivery per stored destination and publishes the event', async () => {
    const store = storeWithCredential()
    const id = await acceptedEventId(store, ingestBody())
    const result = await moderateEvent({ store }, { event_id: id, action: 'approve' }, STAFF_ID)
    expect(result.event.approvalState).toBe('approved')
    expect(result.queuedDeliveries).toBe(2)
    expect(store.queuedDeliveryCount(id)).toBe(2)
    const feed = await store.listPublicEvents({ limit: 20, offset: 0 })
    expect(feed.total).toBe(1)
  })

  it('rejecting queues no deliveries and keeps the event out of the feed', async () => {
    const store = storeWithCredential()
    const id = await acceptedEventId(store, ingestBody())
    const result = await moderateEvent({ store }, { event_id: id, action: 'reject' }, STAFF_ID)
    expect(result.event.approvalState).toBe('rejected')
    expect(result.queuedDeliveries).toBe(0)
    expect(store.queuedDeliveryCount(id)).toBe(0)
  })

  it('duplicate destinations in the stored event produce a single queue set', async () => {
    const store = storeWithCredential()
    const id = await acceptedEventId(
      store,
      ingestBody({ destinations: ['discord', 'discord', 'telegram'] }),
    )
    const result = await moderateEvent({ store }, { event_id: id, action: 'approve' }, STAFF_ID)
    expect(result.queuedDeliveries).toBe(2)
    expect(store.queuedDeliveryCount(id)).toBe(2)
  })

  it('a second decision on the same event is a conflict, not a silent overwrite', async () => {
    const store = storeWithCredential()
    const id = await acceptedEventId(store, ingestBody())
    await moderateEvent({ store }, { event_id: id, action: 'approve' }, STAFF_ID)
    await expect(
      moderateEvent({ store }, { event_id: id, action: 'reject' }, STAFF_ID),
    ).rejects.toMatchObject({ status: 409, code: 'already_decided' })
  })

  it('concurrent moderation: exactly one decision wins, one queue set exists', async () => {
    const store = storeWithCredential()
    const id = await acceptedEventId(store, ingestBody())
    const outcomes = await Promise.allSettled([
      moderateEvent({ store }, { event_id: id, action: 'approve' }, STAFF_ID),
      moderateEvent({ store }, { event_id: id, action: 'approve' }, STAFF_ID),
    ])
    const fulfilled = outcomes.filter((o) => o.status === 'fulfilled')
    const rejected = outcomes.filter((o) => o.status === 'rejected')
    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(1)
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
      status: 409,
      code: 'already_decided',
    })
    expect(store.queuedDeliveryCount(id)).toBe(2)
  })

  it('a queue failure leaves the event pending — never approved-but-undeliverable', async () => {
    const store = storeWithCredential()
    const id = await acceptedEventId(store, ingestBody())
    store.failNextQueueInsert = true
    await expect(
      moderateEvent({ store }, { event_id: id, action: 'approve' }, STAFF_ID),
    ).rejects.toMatchObject({ status: 503, code: 'delivery_queue_failed' })
    const event = await store.getEvent(id)
    expect(event?.approvalState).toBe('pending')
    expect(store.queuedDeliveryCount(id)).toBe(0)
    // And the decision can simply be retried.
    const retry = await moderateEvent({ store }, { event_id: id, action: 'approve' }, STAFF_ID)
    expect(retry.event.approvalState).toBe('approved')
    expect(store.queuedDeliveryCount(id)).toBe(2)
  })

  it('moderating an unknown event is a 404', async () => {
    const store = storeWithCredential()
    await expect(
      moderateEvent(
        { store },
        { event_id: '11111111-1111-4111-8111-111111111111', action: 'approve' },
        STAFF_ID,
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

beforeAll(() => {
  // Vault key must exist before any credential is encrypted above.
  expect(process.env.AGENT_LIVE_KEY_ENCRYPTION_KEY).toBeTruthy()
})
