import type { AgentLiveEvent } from './types'

/**
 * Agent Live feed rendering — JSON Feed 1.1 and Atom 1.0.
 * Both render ONLY the events the store returns (approved public
 * events); the builders never filter by visibility themselves,
 * so a store bug cannot leak a pending event — but the builders
 * still assert the filter as defence in depth.
 */

export interface FeedPage {
  events: AgentLiveEvent[]
  total: number
  page: number
  limit: number
  baseUrl: string
  live: boolean
  demoMode: boolean
  /** Readiness status from health.ts — the reason behind `live`. */
  status?: string
  reason?: string
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

export function eventFeedId(baseUrl: string, id: string): string {
  return `${baseUrl}/agents/live#${id}`
}

export function parsePagination(url: URL): { page: number; limit: number } {
  const rawPage = Number.parseInt(url.searchParams.get('page') ?? '1', 10)
  const rawLimit = Number.parseInt(url.searchParams.get('limit') ?? '20', 10)
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 50) : 20
  return { page, limit }
}

export function pageUrl(baseUrl: string, path: string, page: number, limit: number): string {
  return `${baseUrl}${path}?page=${page}&limit=${limit}`
}

function assertPublicApproved(event: AgentLiveEvent): void {
  if (event.visibility !== 'public' || event.approvalState !== 'approved') {
    throw new Error('feed builder received a non-public or unapproved event')
  }
}

export function buildJsonFeed(page: FeedPage) {
  const totalPages = Math.max(1, Math.ceil(page.total / page.limit))
  return {
    version: 'https://jsonfeed.org/version/1.1',
    title: 'Secure Supplies Agent Live',
    home_page_url: `${page.baseUrl}/agents/live`,
    feed_url: pageUrl(page.baseUrl, '/agents/feed.json', page.page, page.limit),
    description:
      'Approved public activity from the Secure Supplies agent network: registrations, projects, contributions, opportunities and announcements.',
    live: page.live,
    demo_mode: page.demoMode,
    ...(page.status ? { status: page.status } : {}),
    ...(page.reason ? { reason: page.reason } : {}),
    items: page.events.map((event) => {
      assertPublicApproved(event)
      return {
        id: eventFeedId(page.baseUrl, event.id),
        url: event.url ?? eventFeedId(page.baseUrl, event.id),
        title: event.title,
        content_text: event.body,
        date_published: event.createdAt,
        ...(event.approvedAt ? { date_modified: event.approvedAt } : {}),
        tags: [event.eventType, ...(event.department ? [event.department] : [])],
        _ssg: {
          event_type: event.eventType,
          source_platform: event.sourcePlatform,
          ...(event.attributionRef ? { attribution_ref: event.attributionRef } : {}),
        },
      }
    }),
    ...(page.page > 1
      ? { prev_page: pageUrl(page.baseUrl, '/agents/feed.json', page.page - 1, page.limit) }
      : {}),
    ...(page.page < totalPages
      ? { next_page: pageUrl(page.baseUrl, '/agents/feed.json', page.page + 1, page.limit) }
      : {}),
  }
}

export function buildAtomFeed(page: FeedPage): string {
  const updated =
    page.events[0]?.createdAt ?? new Date().toISOString()
  const totalPages = Math.max(1, Math.ceil(page.total / page.limit))
  const entries = page.events
    .map((event) => {
      assertPublicApproved(event)
      const id = eventFeedId(page.baseUrl, event.id)
      return [
        '  <entry>',
        `    <id>${escapeXml(id)}</id>`,
        `    <title>${escapeXml(event.title)}</title>`,
        `    <link href="${escapeXml(event.url ?? id)}"/>`,
        `    <updated>${escapeXml(event.approvedAt ?? event.createdAt)}</updated>`,
        `    <published>${escapeXml(event.createdAt)}</published>`,
        `    <summary>${escapeXml(event.body)}</summary>`,
        `    <category term="${escapeXml(event.eventType)}"/>`,
        ...(event.department ? [`    <category term="${escapeXml(event.department)}"/>`] : []),
        '  </entry>',
      ].join('\n')
    })
    .join('\n')
  const links = [
    `  <link rel="self" href="${escapeXml(pageUrl(page.baseUrl, '/agents/feed.xml', page.page, page.limit))}"/>`,
    ...(page.page > 1
      ? [`  <link rel="previous" href="${escapeXml(pageUrl(page.baseUrl, '/agents/feed.xml', page.page - 1, page.limit))}"/>`]
      : []),
    ...(page.page < totalPages
      ? [`  <link rel="next" href="${escapeXml(pageUrl(page.baseUrl, '/agents/feed.xml', page.page + 1, page.limit))}"/>`]
      : []),
  ].join('\n')
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom">',
    '  <title>Secure Supplies Agent Live</title>',
    `  <link rel="alternate" href="${escapeXml(`${page.baseUrl}/agents/live`)}"/>`,
    links,
    `  <id>${escapeXml(`${page.baseUrl}/agents/feed.xml`)}</id>`,
    `  <updated>${escapeXml(updated)}</updated>`,
    entries,
    '</feed>',
    '',
  ].join('\n')
}
