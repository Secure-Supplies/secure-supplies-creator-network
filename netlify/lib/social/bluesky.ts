import type { FetchLike, InboxItem, PublishResult, SocialConnector } from './types.ts'

/**
 * Bluesky connector — official AT Protocol XRPC, app-password login
 * (Settings → Privacy and security → App passwords; revocable, never the main password).
 * Docs: https://docs.bsky.app/docs/api/com-atproto-server-create-session
 *       https://docs.bsky.app/docs/api/com-atproto-repo-create-record
 *       https://docs.bsky.app/docs/api/app-bsky-notification-list-notifications
 */
interface Session {
  accessJwt: string
  did: string
}
interface StrongRef {
  uri: string
  cid: string
}

export function blueskyConnector(opts: {
  handle: string
  appPassword: string
  service?: string
  fetchImpl?: FetchLike
}): SocialConnector {
  const service = opts.service ?? 'https://bsky.social'
  const doFetch: FetchLike = opts.fetchImpl ?? fetch
  let session: Session | null = null

  async function xrpc<T>(
    method: 'GET' | 'POST',
    nsid: string,
    body?: unknown,
    query?: Record<string, string | number | undefined>,
    retried = false,
  ): Promise<T> {
    const url = new URL(`/xrpc/${nsid}`, service)
    for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v))
    const headers: Record<string, string> = { 'content-type': 'application/json' }
    const isLogin = nsid === 'com.atproto.server.createSession'
    if (session && !isLogin) headers.authorization = `Bearer ${session.accessJwt}`
    const res = await doFetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined })
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
    // Access tokens expire after ~2h: log in again once and retry.
    if (!res.ok && data.error === 'ExpiredToken' && !isLogin && !retried) {
      session = null
      await login()
      return xrpc<T>(method, nsid, body, query, true)
    }
    if (!res.ok) {
      throw new Error(`bluesky_${nsid}_failed_${res.status}: ${String(data.message ?? data.error ?? 'unknown')}`)
    }
    return data as T
  }

  async function login(): Promise<Session> {
    if (!session) {
      session = await xrpc<Session>('POST', 'com.atproto.server.createSession', {
        identifier: opts.handle,
        password: opts.appPassword,
      })
    }
    return session
  }

  async function createPost(text: string, reply?: { root: StrongRef; parent: StrongRef }): Promise<PublishResult> {
    const s = await login()
    const record: Record<string, unknown> = {
      $type: 'app.bsky.feed.post',
      text,
      createdAt: new Date().toISOString(),
    }
    if (reply) record.reply = reply
    const out = await xrpc<StrongRef>('POST', 'com.atproto.repo.createRecord', {
      repo: s.did,
      collection: 'app.bsky.feed.post',
      record,
    })
    return { remoteId: out.uri, remoteRef: { cid: out.cid } }
  }

  return {
    platform: 'bluesky',
    maxLength: 300,
    publish: (text) => createPost(text),

    // Bluesky's notification cursor pages BACKWARDS (older items), so each sync reads the
    // newest 50 and the social_inbox unique(platform, remote_id) constraint dedupes.
    async fetchInbox() {
      await login()
      const out = await xrpc<{ notifications?: BskyNotification[] }>(
        'GET',
        'app.bsky.notification.listNotifications',
        undefined,
        { limit: 50 },
      )
      const items: InboxItem[] = (out.notifications ?? [])
        .filter((n) => n.reason === 'reply' || n.reason === 'mention')
        .map((n) => ({
          remoteId: n.uri,
          remoteRef: { cid: n.cid, root: n.record?.reply?.root ?? { uri: n.uri, cid: n.cid } },
          author: n.author?.handle ?? 'unknown',
          text: n.record?.text ?? '',
          receivedAt: n.indexedAt ?? new Date().toISOString(),
        }))
      return { items, cursor: null }
    },

    reply(target, text) {
      const root = target.remoteRef.root as StrongRef
      const parent = { uri: target.remoteId, cid: String(target.remoteRef.cid) }
      return createPost(text, { root, parent })
    },
  }
}

interface BskyNotification {
  uri: string
  cid: string
  reason: string
  indexedAt?: string
  author?: { handle?: string }
  record?: { text?: string; reply?: { root?: StrongRef } }
}
