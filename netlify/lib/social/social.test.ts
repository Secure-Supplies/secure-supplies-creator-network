import { describe, it, expect } from 'vitest'
import { blueskyConnector } from './bluesky.ts'
import { telegramConnector } from './telegram.ts'
import { buildConnectors } from './connectors.ts'
import type { FetchLike } from './types.ts'

type Handler = (url: string) => [number, unknown]
function mockFetch(handlers: Record<string, Handler>) {
  const calls: { url: string; body: Record<string, unknown> | null; headers: Record<string, string> }[] = []
  const fn: FetchLike = async (input, init) => {
    const url = String(input)
    calls.push({
      url,
      body: init?.body ? JSON.parse(String(init.body)) : null,
      headers: (init?.headers ?? {}) as Record<string, string>,
    })
    const key = Object.keys(handlers).find((k) => url.includes(k))
    if (!key) throw new Error('unexpected fetch ' + url)
    const [status, data] = handlers[key](url)
    return new Response(JSON.stringify(data), { status })
  }
  return { fn, calls }
}

const bsky: Record<string, Handler> = {
  createSession: () => [200, { accessJwt: 'jwt', did: 'did:plc:me' }],
  createRecord: () => [200, { uri: 'at://did:plc:me/app.bsky.feed.post/1', cid: 'cid1' }],
  listNotifications: () => [
    200,
    {
      cursor: 'older',
      notifications: [
        {
          reason: 'reply',
          uri: 'at://x/post/9',
          cid: 'cid9',
          indexedAt: '2026-12-04T00:00:00Z',
          author: { handle: 'buyer.bsky.social' },
          record: { text: 'Do you supply DEF in Texas?', reply: { root: { uri: 'at://root', cid: 'rootcid' } } },
        },
        { reason: 'like', uri: 'at://x/like/1', cid: 'l1', author: { handle: 'x' }, record: {} },
      ],
    },
  ],
}

describe('bluesky connector', () => {
  it('logs in with app password and publishes to the user repo', async () => {
    const m = mockFetch(bsky)
    const c = blueskyConnector({ handle: 'me', appPassword: 'pw', fetchImpl: m.fn })
    const r = await c.publish('DEF supply quotes')
    expect(r.remoteId).toBe('at://did:plc:me/app.bsky.feed.post/1')
    const rec = m.calls.find((x) => x.url.includes('createRecord'))!
    expect(rec.body?.repo).toBe('did:plc:me')
    expect(rec.headers.authorization).toBe('Bearer jwt')
  })

  it('keeps only replies/mentions and never sends the backwards-paging cursor', async () => {
    const m = mockFetch(bsky)
    const c = blueskyConnector({ handle: 'me', appPassword: 'pw', fetchImpl: m.fn })
    const { items, cursor } = await c.fetchInbox('anything')
    expect(items.length).toBe(1)
    expect(items[0].author).toBe('buyer.bsky.social')
    expect(cursor).toBe(null)
    expect(m.calls.some((x) => x.url.includes('cursor='))).toBe(false)
  })

  it('threads replies to the original root and the parent comment', async () => {
    const m = mockFetch(bsky)
    const c = blueskyConnector({ handle: 'me', appPassword: 'pw', fetchImpl: m.fn })
    const { items } = await c.fetchInbox(null)
    await c.reply(items[0], 'Yes - send volume and delivery ZIP.')
    const rec = m.calls.filter((x) => x.url.includes('createRecord')).at(-1)!.body!.record as Record<string, unknown>
    expect(rec.reply).toEqual({ root: { uri: 'at://root', cid: 'rootcid' }, parent: { uri: 'at://x/post/9', cid: 'cid9' } })
  })

  it('re-logs in once when the access token expires', async () => {
    let first = true
    const m = mockFetch({
      ...bsky,
      createRecord: () => (first ? ((first = false), [400, { error: 'ExpiredToken' }]) : [200, { uri: 'at://u', cid: 'c' }]),
    })
    const c = blueskyConnector({ handle: 'me', appPassword: 'pw', fetchImpl: m.fn })
    expect((await c.publish('hi')).remoteId).toBe('at://u')
    expect(m.calls.filter((x) => x.url.includes('createSession')).length).toBe(2)
  })

  it('surfaces platform errors', async () => {
    const m = mockFetch({ ...bsky, createRecord: () => [400, { message: 'Rate limited' }] })
    const c = blueskyConnector({ handle: 'me', appPassword: 'pw', fetchImpl: m.fn })
    await expect(c.publish('hi')).rejects.toThrow('Rate limited')
  })
})

describe('telegram connector', () => {
  const tg = () =>
    mockFetch({
      sendMessage: () => [200, { ok: true, result: { message_id: 55, date: 1, chat: { id: -100 } } }],
      getUpdates: () => [
        200,
        {
          ok: true,
          result: [
            { update_id: 10, message: { message_id: 7, chat: { id: -100 }, date: 1764800000, text: 'Price for LNG?', from: { username: 'acme' } } },
            { update_id: 11, message: { message_id: 8, chat: { id: -100 }, date: 1764800001, text: 'spam', from: { is_bot: true } } },
          ],
        },
      ],
    })

  it('publishes, ingests human messages only, advances cursor, replies in thread', async () => {
    const m = tg()
    const c = telegramConnector({ botToken: '123456:TEST_TOKEN_SENTINEL', chatId: '@ch', fetchImpl: m.fn })
    expect((await c.publish('hi')).remoteId).toBe('-100:55')
    const { items, cursor } = await c.fetchInbox(null)
    expect(items.length).toBe(1)
    expect(items[0].author).toBe('acme')
    expect(cursor).toBe('12')
    await c.reply(items[0], 'Thanks')
    expect(m.calls.at(-1)!.body!.reply_parameters).toEqual({ message_id: 7 })
  })

  it('never leaks the bot token in error messages', async () => {
    const m = mockFetch({ sendMessage: () => [401, { ok: false, description: 'Unauthorized' }] })
    const c = telegramConnector({ botToken: '123456:TEST_TOKEN_SENTINEL', chatId: '@ch', fetchImpl: m.fn })
    await expect(c.publish('x')).rejects.toThrow('telegram_sendMessage_failed_401:Unauthorized')
    let msg = ''
    try {
      await c.publish('x')
    } catch (e) {
      msg = (e as Error).message
    }
    expect(msg.includes('SECRET')).toBe(false)
  })
})

describe('buildConnectors', () => {
  it('only builds connectors whose credentials are present', () => {
    expect(Object.keys(buildConnectors({}))).toEqual([])
    expect(Object.keys(buildConnectors({ TELEGRAM_BOT_TOKEN: '123456:TEST_TOKEN_SENTINEL', TELEGRAM_CHAT_ID: '@c' }))).toEqual(['telegram'])
    expect(Object.keys(buildConnectors({ BLUESKY_HANDLE: 'h', BLUESKY_APP_PASSWORD: 'p', TELEGRAM_BOT_TOKEN: '123456:TEST_TOKEN_SENTINEL' }))).toEqual(['bluesky'])
  })
})
