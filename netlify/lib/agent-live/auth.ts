import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Agent Live ingest authentication — HMAC-SHA256 over the raw body.
 * The shared secret is AGENT_LIVE_INGEST_SECRET (server-side only,
 * never in client code). Producers send:
 *   X-SSG-Signature: sha256=<hex hmac of the raw request body>
 * Mirrors the timing-safe pattern in netlify/lib/patreon.ts.
 */

export function signIngestBody(secret: string, rawBody: string): string {
  return `sha256=${createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex')}`
}

export function verifyIngestSignature(
  secret: string,
  rawBody: string,
  header: string | null,
): boolean {
  if (!header || !header.startsWith('sha256=')) return false
  const expected = signIngestBody(secret, rawBody)
  const a = Buffer.from(expected)
  const b = Buffer.from(header)
  return a.length === b.length && timingSafeEqual(a, b)
}
