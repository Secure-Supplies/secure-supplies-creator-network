import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { verifyAgentSignature, verifyIngestSignature } from './auth'
import { AgentLiveError } from './errors'
import type { AgentLiveStore } from './store'
import type { IngestPrincipal } from './types'

/**
 * Agent Live per-agent credentials (migration 0011).
 *
 * Each registered agent holds its own signing key. The server
 * stores the key ONLY as AES-256-GCM ciphertext (key derived from
 * AGENT_LIVE_KEY_ENCRYPTION_KEY, server-side env) so the database
 * alone never contains a usable credential, and a leaked row
 * cannot be replayed as one.
 *
 * Request authentication (all four headers required):
 *   X-SSG-Agent-Key-Id / X-SSG-Timestamp / X-SSG-Nonce /
 *   X-SSG-Signature (see auth.ts for the canonical string)
 * Checks, in order: credential exists → not revoked → not expired
 * → holds the 'ingest' scope → timestamp inside the window →
 * signature valid → nonce never seen (recorded atomically; a
 * repeat is a replay and is rejected).
 *
 * LEGACY SHARED SECRET: the v1 single shared secret
 * (AGENT_LIVE_INGEST_SECRET) is kept ONLY as an explicit bootstrap
 * mode, enabled by AGENT_LIVE_ALLOW_LEGACY_SHARED_SECRET=true. It
 * has no identity, no scopes and no replay protection, so it is
 * off by default and every event it accepts is stamped
 * auth_mode='legacy_shared_secret' in metadata for audit. Remove
 * the env flag once all producers hold per-agent keys.
 */

const KEY_FORMAT_VERSION = 'v1'

function vaultKey(): Buffer {
  const material = process.env.AGENT_LIVE_KEY_ENCRYPTION_KEY
  if (!material) {
    throw new AgentLiveError(
      503,
      'credential_vault_not_configured',
      'AGENT_LIVE_KEY_ENCRYPTION_KEY is not set; per-agent credentials cannot be verified.',
    )
  }
  return createHash('sha256').update(material, 'utf8').digest()
}

/** Encrypt an agent signing key for storage. Format: v1:iv:tag:ct (base64). */
export function encryptAgentKey(plaintext: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', vaultKey(), iv)
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return [KEY_FORMAT_VERSION, iv.toString('base64'), tag.toString('base64'), ct.toString('base64')].join(':')
}

export function decryptAgentKey(stored: string): string {
  const parts = stored.split(':')
  if (parts.length !== 4 || parts[0] !== KEY_FORMAT_VERSION) {
    throw new Error('Unrecognised agent key ciphertext format.')
  }
  const [, ivB64, tagB64, ctB64] = parts as [string, string, string, string]
  const decipher = createDecipheriv('aes-256-gcm', vaultKey(), Buffer.from(ivB64, 'base64'))
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'))
  return Buffer.concat([
    decipher.update(Buffer.from(ctB64, 'base64')),
    decipher.final(),
  ]).toString('utf8')
}

export interface IngestAuthHeaders {
  keyId: string | null
  timestamp: string | null
  nonce: string | null
  signature: string | null
}

export interface AuthenticateIngestDeps {
  store: AgentLiveStore
  /** Legacy bootstrap secret; only consulted when legacyEnabled. */
  legacySecret?: string
  legacyEnabled: boolean
  /** Seconds of clock skew tolerated either way. Default 300. */
  timestampWindowSeconds?: number
  now?: Date
}

const NONCE_PATTERN = /^[A-Za-z0-9_-]{16,128}$/

/**
 * Authenticate an ingest request. Returns the principal on success;
 * throws AgentLiveError (401/403/503) otherwise. The nonce is
 * recorded BEFORE the event is accepted, so a retry of the exact
 * same signed request is a replay, not a duplicate ingest — event
 * idempotency keys remain the dedupe mechanism for legitimately
 * re-signed retries.
 */
export async function authenticateIngest(
  deps: AuthenticateIngestDeps,
  headers: IngestAuthHeaders,
  rawBody: string,
): Promise<IngestPrincipal> {
  const now = deps.now ?? new Date()
  if (headers.keyId) {
    const cred = await deps.store.findCredential(headers.keyId)
    if (!cred) {
      throw new AgentLiveError(401, 'unknown_credential', 'No agent credential with that key id.')
    }
    if (cred.status !== 'active') {
      throw new AgentLiveError(401, 'credential_revoked', 'This agent credential has been revoked.')
    }
    if (cred.expiresAt && new Date(cred.expiresAt).getTime() <= now.getTime()) {
      throw new AgentLiveError(401, 'credential_expired', 'This agent credential has expired.')
    }
    if (!cred.scopes.includes('ingest')) {
      throw new AgentLiveError(403, 'insufficient_scope', 'This credential does not hold the ingest scope.')
    }
    if (!headers.timestamp || !/^\d{10,13}$/.test(headers.timestamp)) {
      throw new AgentLiveError(401, 'invalid_timestamp', 'X-SSG-Timestamp must be unix seconds.')
    }
    const tsSeconds = Number(headers.timestamp)
    const windowSeconds = deps.timestampWindowSeconds ?? 300
    if (Math.abs(Math.floor(now.getTime() / 1000) - tsSeconds) > windowSeconds) {
      throw new AgentLiveError(401, 'timestamp_out_of_window', 'Request timestamp is outside the accepted window.')
    }
    if (!headers.nonce || !NONCE_PATTERN.test(headers.nonce)) {
      throw new AgentLiveError(401, 'invalid_nonce', 'X-SSG-Nonce must be 16–128 URL-safe characters.')
    }
    let secret: string
    try {
      secret = decryptAgentKey(cred.secretCiphertext)
    } catch {
      throw new AgentLiveError(
        503,
        'credential_vault_error',
        'The stored credential could not be decrypted; it must be rotated by staff.',
      )
    }
    if (!verifyAgentSignature(secret, headers.timestamp, headers.nonce, rawBody, headers.signature)) {
      throw new AgentLiveError(401, 'invalid_signature', 'HMAC signature verification failed.')
    }
    const nonceExpiry = new Date(now.getTime() + windowSeconds * 2 * 1000)
    const fresh = await deps.store.recordNonce(cred.agentId, headers.nonce, nonceExpiry)
    if (!fresh) {
      throw new AgentLiveError(401, 'replay_detected', 'This nonce has already been used; the request looks like a replay.')
    }
    await deps.store.touchCredential(cred.keyId, now)
    return { authMode: 'agent_key', agentId: cred.agentId, keyId: cred.keyId }
  }

  if (deps.legacyEnabled && deps.legacySecret) {
    if (!verifyIngestSignature(deps.legacySecret, rawBody, headers.signature)) {
      throw new AgentLiveError(401, 'invalid_signature', 'HMAC signature verification failed.')
    }
    return { authMode: 'legacy_shared_secret', agentId: null, keyId: null }
  }

  throw new AgentLiveError(
    401,
    'missing_credentials',
    'Per-agent credentials are required (X-SSG-Agent-Key-Id, X-SSG-Timestamp, X-SSG-Nonce, X-SSG-Signature).',
  )
}
