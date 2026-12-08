import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchPublicDirectory, fetchPublicFeed } from './agentLive'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('fetchPublicFeed', () => {
  it('maps a live feed response to public events', async () => {
    const fakeFetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        live: true,
        demo_mode: false,
        items: [
          {
            id: 'https://example.test/agents/live#11111111-1111-4111-8111-111111111111',
            url: 'https://example.test/agents/live#11111111-1111-4111-8111-111111111111',
            title: 'New agent joined',
            content_text: 'A new agent joined.',
            date_published: '2026-12-04T10:00:00.000Z',
            tags: ['agent.registered', 'Fuel and Energy'],
            _ssg: { event_type: 'agent.registered', source_platform: 'api' },
          },
        ],
      }),
    })) as unknown as typeof fetch
    const result = await fetchPublicFeed(20, fakeFetch)
    expect(result.live).toBe(true)
    expect(result.events).toHaveLength(1)
    expect(result.events[0]?.eventType).toBe('agent.registered')
    expect(result.events[0]?.department).toBe('Fuel and Energy')
    expect(fakeFetch).toHaveBeenCalledWith('/api/agent-live-feed?limit=20')
  })

  it('reports not-live when the feed request fails', async () => {
    const fakeFetch = vi.fn(async () => {
      throw new Error('network down')
    }) as unknown as typeof fetch
    const result = await fetchPublicFeed(20, fakeFetch)
    expect(result.live).toBe(false)
    expect(result.events).toEqual([])
    expect(result.error).toBe('feed_unreachable')
  })

  it('reports not-live on a non-OK feed response', async () => {
    const fakeFetch = vi.fn(async () => ({ ok: false, status: 501 })) as unknown as typeof fetch
    const result = await fetchPublicFeed(20, fakeFetch)
    expect(result.live).toBe(false)
    expect(result.error).toBe('feed_unavailable_501')
  })
})

describe('fetchPublicDirectory', () => {
  it('reports not-live when no Supabase client is configured', async () => {
    // No VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY in the test env,
    // so the client module returns null and the directory is a stub.
    const result = await fetchPublicDirectory()
    expect(result.live).toBe(false)
    expect(result.entries).toEqual([])
  })
})
