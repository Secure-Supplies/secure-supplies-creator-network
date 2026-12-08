import { describe, expect, it } from 'vitest'
import { signAgentRequest } from './auth'
import { authenticateIngest, decryptAgentKey, encryptAgentKey } from './credentials'
import { InMemoryAgentLiveStore } from './store'
import type { AgentCredentialRecord } from './types'

process.env.AGENT_LIVE_KEY_ENCRYPTION_KEY =
  process.env.AGENT_LIVE_KEY_ENCRYPTION_KEY ?? 'credentials-test-vault-key'

const AGENT_ID = '11111111-1111-4111-8111-111111111111'
const AGENT_KEY = 'agent-signing-key-abcdef0123456789'
const KEY_ID = 'ssg_cred_test_1'
const NOW = new Date('2026-12-04T12:00:00.000Z')
const NOW_SECONDS = Math.floor(NOW.getTime() / 1000)

function makeCredential(overrides: Partial<AgentCredentialRecord> = {}): AgentCredentialRecord {
  return {
    agentId: AGENT_ID,
    keyId: KEY_ID,
    displayName: 'Credential Test Agent',
    ownerId: null,
    scopes: ['ingest'],
    status: 'active',
    expiresAt: null,
    secretCiphertext: encryptAgentKey(AGENT_KEY),
    createdAt: NOW.toISOString(),
    lastUsedAt: null,
    ...overrides,
  }
}

function storeWith(cred: AgentCredentialRecord): InMemoryAgentLiveStore {
  const store = new InMemoryAgentLiveStore()
  store.addCredential(cred)
  return store
}

function signedHeaders(
  body: string,
  opts: { timestamp?: number; nonce?: string; key?: string } = {},
) {
  const timestamp = String(opts.timestamp ?? NOW_SECONDS)
  const nonce = opts.nonce ?? 'nonce-000000000001'
  return {
    keyId: KEY_ID,
    timestamp,
    nonce,
    signature: signAgentRequest(opts.key ?? AGENT_KEY, timestamp, nonce, body),
  }
}

const BODY = JSON.stringify({ event_type: 'agent.registered', title: 'Hi', body: 'Hello' })

describe('key vault', () => {
  it('round-trips a signing key through AES-256-GCM encryption', () => {
    const stored = encryptAgentKey(AGENT_KEY)
    expect(stored.startsWith('v1:')).toBe(true)
    expect(stored).not.toContain(AGENT_KEY)
    expect(decryptAgentKey(stored)).toBe(AGENT_KEY)
  })

  it('produces a different ciphertext each time (random IV)', () => {
    expect(encryptAgentKey(AGENT_KEY)).not.toBe(encryptAgentKey(AGENT_KEY))
  })
})

describe('authenticateIngest', () => {
  it('accepts a correctly signed, fresh request and returns the principal', async () => {
    const store = storeWith(makeCredential())
    const principal = await authenticateIngest(
      { store, legacyEnabled: false, now: NOW },
      signedHeaders(BODY),
      BODY,
    )
    expect(principal).toEqual({ authMode: 'agent_key', agentId: AGENT_ID, keyId: KEY_ID })
  })

  it('rejects a replayed request (same nonce twice)', async () => {
    const store = storeWith(makeCredential())
    const headers = signedHeaders(BODY)
    await authenticateIngest({ store, legacyEnabled: false, now: NOW }, headers, BODY)
    await expect(
      authenticateIngest({ store, legacyEnabled: false, now: NOW }, headers, BODY),
    ).rejects.toMatchObject({ status: 401, code: 'replay_detected' })
  })

  it('rejects a timestamp outside the window', async () => {
    const store = storeWith(makeCredential())
    await expect(
      authenticateIngest(
        { store, legacyEnabled: false, now: NOW },
        signedHeaders(BODY, { timestamp: NOW_SECONDS - 3600 }),
        BODY,
      ),
    ).rejects.toMatchObject({ status: 401, code: 'timestamp_out_of_window' })
  })

  it('rejects a tampered body', async () => {
    const store = storeWith(makeCredential())
    await expect(
      authenticateIngest(
        { store, legacyEnabled: false, now: NOW },
        signedHeaders(BODY),
        BODY.replace('Hello', 'Pwned'),
      ),
    ).rejects.toMatchObject({ status: 401, code: 'invalid_signature' })
  })

  it('rejects an unknown key id', async () => {
    const store = storeWith(makeCredential())
    const headers = { ...signedHeaders(BODY), keyId: 'ssg_no_such_key' }
    await expect(
      authenticateIngest({ store, legacyEnabled: false, now: NOW }, headers, BODY),
    ).rejects.toMatchObject({ status: 401, code: 'unknown_credential' })
  })

  it('rejects a revoked credential', async () => {
    const store = storeWith(makeCredential({ status: 'revoked' }))
    await expect(
      authenticateIngest({ store, legacyEnabled: false, now: NOW }, signedHeaders(BODY), BODY),
    ).rejects.toMatchObject({ status: 401, code: 'credential_revoked' })
  })

  it('rejects an expired credential', async () => {
    const store = storeWith(
      makeCredential({ expiresAt: new Date(NOW.getTime() - 1000).toISOString() }),
    )
    await expect(
      authenticateIngest({ store, legacyEnabled: false, now: NOW }, signedHeaders(BODY), BODY),
    ).rejects.toMatchObject({ status: 401, code: 'credential_expired' })
  })

  it('rejects a credential without the ingest scope', async () => {
    const store = storeWith(makeCredential({ scopes: [] }))
    await expect(
      authenticateIngest({ store, legacyEnabled: false, now: NOW }, signedHeaders(BODY), BODY),
    ).rejects.toMatchObject({ status: 403, code: 'insufficient_scope' })
  })

  it('rejects a malformed nonce', async () => {
    const store = storeWith(makeCredential())
    await expect(
      authenticateIngest(
        { store, legacyEnabled: false, now: NOW },
        signedHeaders(BODY, { nonce: 'short' }),
        BODY,
      ),
    ).rejects.toMatchObject({ status: 401, code: 'invalid_nonce' })
  })

  it('reports a vault failure as 503, not as a bad signature', async () => {
    const store = storeWith(makeCredential({ secretCiphertext: 'v1:AAAA:BBBB:CCCC' }))
    await expect(
      authenticateIngest({ store, legacyEnabled: false, now: NOW }, signedHeaders(BODY), BODY),
    ).rejects.toMatchObject({ status: 503, code: 'credential_vault_error' })
  })
})
