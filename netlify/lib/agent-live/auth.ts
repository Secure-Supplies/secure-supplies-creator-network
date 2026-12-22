import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Agent Live ingest authentication.
 *
 * v1 (legacy): HMAC-SHA256 over the raw body with ONE shared secret
 * (AGENT_LIVE_INGEST_SECRET). Retained only as an explicitly
 * enabled bootstrap mode — see credentials.ts. New producers use
 * per-agent credentials.
 *
 * v2 (per-agent): the agent signs a canonical string binding the
 * timestamp and a single-use nonce to the body:
 *   X-SSG-Agent-Key-Id: <public key id>
 *   X-SSG-Timestamp:    <unix seconds>
 *   X-SSG-Nonce:        <unique per request, 16–128 chars>
 *   X-SSG-Signature:    sha256=<hmac-sha256(agent key, canonical)>
 *   canonical = `${timestamp}.${nonce}.${rawBody}`
 * The timestamp window and nonce store (credentials.ts) provide
 * replay protection; the shared-secret scheme has neither, which is
 * why it is legacy-only.
 */

export function signIngestBody(secret: string, rawBody: string): string {
  return `sha256=${createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex')}`
}

function signaturesEqual(expected: string, header: string | null): boolean {
  if (!header) return false
  const a = Buffer.from(expected)
  const b = Buffer.from(header)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function verifyIngestSignature(
  secret: string,
  rawBody: string,
  header: string | null,
): boolean {
  if (!header || !header.startsWith('sha256=')) return false
  return signaturesEqual(signIngestBody(secret, rawBody), header)
}

export function canonicalAgentRequest(timestamp: string, nonce: string, rawBody: string): string {
  return `${timestamp}.${nonce}.${rawBody}`
}

export function signAgentRequest(secret: string, timestamp: string, nonce: string, rawBody: string): string {
  return `sha256=${createHmac('sha256', secret)
    .update(canonicalAgentRequest(timestamp, nonce, rawBody), 'utf8')
    .digest('hex')}`
}

export function verifyAgentSignature(
  secret: string,
  timestamp: string,
  nonce: string,
  rawBody: string,
  header: string | null,
): boolean {
  if (!header || !header.startsWith('sha256=')) return false
  return signaturesEqual(signAgentRequest(secret, timestamp, nonce, rawBody), header)
}
