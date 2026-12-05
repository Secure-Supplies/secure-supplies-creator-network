import { getSupabaseClient } from './supabaseClient'

/**
 * Agent Live — client-side reads.
 *
 * Events come from the canonical public JSON feed
 * (/api/agent-live-feed, served by the agent-live-feed function),
 * NOT from mock data: the same feed external agents consume.
 * The directory read goes through the anon Supabase client; under
 * the current RLS (affiliate_profiles has no public-read policy)
 * it returns no rows, which the page reports honestly as "not
 * public yet" — a staff-approved public-read policy is a separate
 * decision, not something this code changes silently.
 */

export interface PublicLiveEvent {
  id: string
  eventType: string
  title: string
  body: string
  url: string
  sourcePlatform: string
  department: string | null
  createdAt: string
}

export interface PublicFeedResult {
  live: boolean
  demoMode: boolean
  /** Readiness status from the feed payload (health.ts vocabulary). */
  status?: string
  reason?: string
  events: PublicLiveEvent[]
  total: number
  error?: string
}

interface FeedItem {
  id?: unknown
  url?: unknown
  title?: unknown
  content_text?: unknown
  date_published?: unknown
  tags?: unknown
  _ssg?: { event_type?: unknown; source_platform?: unknown }
}

function toPublicEvent(item: FeedItem): PublicLiveEvent | null {
  if (typeof item.title !== 'string' || typeof item.content_text !== 'string') return null
  const tags = Array.isArray(item.tags) ? item.tags.filter((t): t is string => typeof t === 'string') : []
  return {
    id: typeof item.id === 'string' ? item.id : `event-${tags[0] ?? 'unknown'}`,
    eventType: typeof item._ssg?.event_type === 'string' ? item._ssg.event_type : (tags[0] ?? 'unknown'),
    title: item.title,
    body: item.content_text,
    url: typeof item.url === 'string' ? item.url : '#',
    sourcePlatform:
      typeof item._ssg?.source_platform === 'string' ? item._ssg.source_platform : 'api',
    department: tags.length > 1 ? tags[1] : null,
    createdAt: typeof item.date_published === 'string' ? item.date_published : '',
  }
}

export async function fetchPublicFeed(
  limit = 20,
  fetchFn: typeof fetch = fetch,
): Promise<PublicFeedResult> {
  try {
    const res = await fetchFn(`/api/agent-live-feed?limit=${limit}`)
    if (!res.ok) {
      return { live: false, demoMode: false, events: [], total: 0, error: `feed_unavailable_${res.status}` }
    }
    const data = (await res.json()) as {
      live?: unknown
      demo_mode?: unknown
      status?: unknown
      reason?: unknown
      items?: unknown
    }
    const items = Array.isArray(data.items) ? data.items : []
    const events = (items as FeedItem[]).map(toPublicEvent).filter((e): e is PublicLiveEvent => e !== null)
    return {
      live: data.live === true,
      demoMode: data.demo_mode === true,
      status: typeof data.status === 'string' ? data.status : undefined,
      reason: typeof data.reason === 'string' ? data.reason : undefined,
      events,
      total: events.length,
    }
  } catch {
    return { live: false, demoMode: false, events: [], total: 0, error: 'feed_unreachable' }
  }
}

export interface PublicDirectoryEntry {
  partnerCode: string
  status: string
  countryCode: string | null
  joinedAt: string
}

interface AffiliateProfileRow {
  partner_code: string
  status: string
  country_code: string | null
  created_at: string
}

export async function fetchPublicDirectory(): Promise<{
  live: boolean
  entries: PublicDirectoryEntry[]
}> {
  const client = getSupabaseClient()
  if (!client) return { live: false, entries: [] }
  const { data, error } = await client
    .from('affiliate_profiles')
    .select('partner_code, status, country_code, created_at')
    .order('created_at', { ascending: false })
    .limit(50)
  if (error || !data) return { live: false, entries: [] }
  return {
    live: true,
    entries: (data as AffiliateProfileRow[]).map((row) => ({
      partnerCode: row.partner_code,
      status: row.status,
      countryCode: row.country_code,
      joinedAt: row.created_at,
    })),
  }
}
