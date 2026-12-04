/**
 * Direct social connectors (official APIs only) — shared types.
 *
 * Complements the Ayrshare route in publish-social: these connectors talk to
 * platforms whose official APIs are free and open (Bluesky, Telegram), and also
 * READ replies so they can land in one unified inbox.
 *
 * Hard rules (same as publish-social):
 *  - Nothing is sent without explicit human approval (enforced in the functions).
 *  - Official APIs and revocable credentials only — never a member's main password,
 *    no CAPTCHA bypass, no auto-follow / auto-like / auto-comment.
 */
export type DirectPlatform = 'bluesky' | 'telegram'

export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>

export interface PublishResult {
  remoteId: string
  remoteRef: Record<string, unknown>
}

export interface InboxItem {
  remoteId: string
  remoteRef: Record<string, unknown>
  author: string
  text: string
  receivedAt: string
}

export interface FetchInboxResult {
  items: InboxItem[]
  /** Opaque cursor to persist for the next sync; null = connector dedupes by id instead. */
  cursor: string | null
}

export interface SocialConnector {
  platform: DirectPlatform
  maxLength: number
  publish(text: string): Promise<PublishResult>
  fetchInbox(cursor: string | null): Promise<FetchInboxResult>
  reply(target: { remoteId: string; remoteRef: Record<string, unknown> }, text: string): Promise<PublishResult>
}
