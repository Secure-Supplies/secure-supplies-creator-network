import { describe, expect, it } from 'vitest'
import {
  buildAtomFeed,
  buildJsonFeed,
  escapeXml,
  parsePagination,
  type FeedPage,
} from './feed'
import type { AgentLiveEvent } from './types'

function approvedEvent(overrides: Partial<AgentLiveEvent> = {}): AgentLiveEvent {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    eventType: 'agent.registered',
    actorId: null,
    ownerId: null,
    department: 'Fuel and Energy',
    visibility: 'public',
    approvalState: 'approved',
    sourcePlatform: 'api',
    title: 'New agent joined',
    body: 'A new agent joined the Fuel and Energy department.',
    url: null,
    attributionRef: null,
    destinations: [],
    idempotencyKey: 'test-key-0001',
    metadata: {},
    createdAt: '2026-12-04T10:00:00.000Z',
    approvedAt: '2026-12-04T10:05:00.000Z',
    approvedBy: '00000000-0000-4000-8000-000000000001',
    ...overrides,
  }
}

function feedPage(events: AgentLiveEvent[], total = events.length): FeedPage {
  return {
    events,
    total,
    page: 1,
    limit: 20,
    baseUrl: 'https://example.test',
    live: true,
    demoMode: false,
  }
}

describe('escapeXml', () => {
  it('escapes markup so event text cannot break out of Atom XML', () => {
    expect(escapeXml('<script>alert("x")</script> & friends')).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; friends',
    )
  })
})

describe('parsePagination', () => {
  it('defaults to page 1, limit 20', () => {
    expect(parsePagination(new URL('https://example.test/agents/feed.json'))).toEqual({
      page: 1,
      limit: 20,
    })
  })

  it('clamps limit to 50 and page to a minimum of 1', () => {
    expect(
      parsePagination(new URL('https://example.test/agents/feed.json?page=0&limit=500')),
    ).toEqual({ page: 1, limit: 50 })
  })

  it('ignores non-numeric values', () => {
    expect(
      parsePagination(new URL('https://example.test/agents/feed.json?page=abc&limit=xyz')),
    ).toEqual({ page: 1, limit: 20 })
  })
})

describe('buildJsonFeed', () => {
  it('renders approved public events with stable ids and pagination links', () => {
    const feed = buildJsonFeed(feedPage([approvedEvent()], 45))
    expect(feed.version).toBe('https://jsonfeed.org/version/1.1')
    expect(feed.live).toBe(true)
    expect(feed.items).toHaveLength(1)
    expect(feed.items[0]?.id).toBe(
      'https://example.test/agents/live#11111111-1111-4111-8111-111111111111',
    )
    expect(feed.items[0]?.title).toBe('New agent joined')
    expect(feed.next_page).toBe('https://example.test/agents/feed.json?page=2&limit=20')
    expect(feed.prev_page).toBeUndefined()
  })

  it('marks a demo feed as not live with an empty item list', () => {
    const feed = buildJsonFeed({
      events: [],
      total: 0,
      page: 1,
      limit: 20,
      baseUrl: 'https://example.test',
      live: false,
      demoMode: true,
      reason: 'agent_live_not_configured',
    })
    expect(feed.live).toBe(false)
    expect(feed.demo_mode).toBe(true)
    expect(feed.items).toEqual([])
  })

  it('refuses to render a pending event even if the store returned one', () => {
    expect(() =>
      buildJsonFeed(feedPage([approvedEvent({ approvalState: 'pending' })])),
    ).toThrow('non-public or unapproved')
  })

  it('refuses to render a member-only event in the public feed', () => {
    expect(() =>
      buildJsonFeed(feedPage([approvedEvent({ visibility: 'member' })])),
    ).toThrow('non-public or unapproved')
  })
})

describe('buildAtomFeed', () => {
  it('escapes hostile event text in the XML output', () => {
    const xml = buildAtomFeed(
      feedPage([
        approvedEvent({
          title: 'Title <b>bold</b> & "quoted"',
          body: 'Body with </summary><script>alert(1)</script>',
        }),
      ]),
    )
    expect(xml).toContain('&lt;b&gt;bold&lt;/b&gt; &amp; &quot;quoted&quot;')
    expect(xml).not.toContain('<script>')
    expect(xml).not.toContain('</summary><script>')
    expect(xml).toContain('<feed xmlns="http://www.w3.org/2005/Atom">')
  })
})
