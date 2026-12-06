import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createPatreonMemberSnapshotId,
  fetchCampaignMembers,
  fetchCreatorCampaignId,
  sanitizePatreonMemberSnapshot,
} from './patreon'

afterEach(() => {
  vi.unstubAllGlobals()
})

function mockResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response
}

describe('fetchCreatorCampaignId', () => {
  it('uses an explicitly configured campaign ID without making an API request', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchCreatorCampaignId('creator-token', '  123456  ')).resolves.toBe('123456')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('discovers the only campaign owned by the creator token', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockResponse({ data: [{ id: 'campaign-123', type: 'campaign' }] }),
    )
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchCreatorCampaignId('creator-token')).resolves.toBe('campaign-123')
    const [requestUrl, init] = fetchMock.mock.calls[0]
    expect(String(requestUrl)).toContain('/api/oauth2/v2/campaigns?')
    expect((init as RequestInit).headers).toMatchObject({
      authorization: 'Bearer creator-token',
    })
  })

  it('fails closed when no creator campaign is returned', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse({ data: [] })))
    await expect(fetchCreatorCampaignId('creator-token')).rejects.toThrow(
      'requires exactly one campaign; found 0',
    )
  })

  it('fails closed when multiple creator campaigns are returned', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        mockResponse({ data: [{ id: 'campaign-1' }, { id: 'campaign-2' }] }),
      ),
    )
    await expect(fetchCreatorCampaignId('creator-token')).rejects.toThrow(
      'requires exactly one campaign; found 2',
    )
  })

  it('does not disclose response bodies when Patreon rejects campaign discovery', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse({ secret: 'do-not-return' }, 403)))
    await expect(fetchCreatorCampaignId('creator-token')).rejects.toThrow(
      'Patreon campaign discovery failed: 403',
    )
  })
})

describe('fetchCampaignMembers', () => {
  it('requests membership state and tier IDs without email or address fields', async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockResponse({ data: [] }))
    vi.stubGlobal('fetch', fetchMock)

    await fetchCampaignMembers('creator-token', 'campaign-123')
    const [requestUrl] = fetchMock.mock.calls[0]
    const url = new URL(String(requestUrl))
    expect(url.searchParams.get('include')).toBe('currently_entitled_tiers')
    expect(url.searchParams.get('fields[member]')).not.toContain('email')
    expect(url.searchParams.get('fields[member]')).not.toContain('full_name')
    expect(url.searchParams.get('fields[tier]')).toContain('title')
  })
})

describe('sanitizePatreonMemberSnapshot', () => {
  const member = {
    id: 'member-123',
    type: 'member',
    attributes: {
      email: 'private@example.com',
      full_name: 'Private Member',
      note: 'private note',
      patron_status: 'active_patron',
      last_charge_status: 'Paid',
      last_charge_date: '2026-12-01T00:00:00Z',
      currently_entitled_amount_cents: 900,
    },
    relationships: {
      currently_entitled_tiers: { data: [{ id: 'tier-123', type: 'tier' }] },
      address: { data: { id: 'address-123', type: 'address' } },
    },
  }

  it('keeps only the membership fields and tier IDs required for reconciliation', () => {
    const snapshot = sanitizePatreonMemberSnapshot(member)
    expect(snapshot.attributes).toEqual({
      patron_status: 'active_patron',
      last_charge_status: 'Paid',
      last_charge_date: '2026-12-01T00:00:00Z',
      currently_entitled_amount_cents: 900,
    })
    expect(snapshot.relationships.currently_entitled_tiers.data).toEqual([
      { id: 'tier-123', type: 'tier' },
    ])
    expect(JSON.stringify(snapshot)).not.toContain('private@example.com')
    expect(JSON.stringify(snapshot)).not.toContain('Private Member')
    expect(JSON.stringify(snapshot)).not.toContain('private note')
    expect(JSON.stringify(snapshot)).not.toContain('address-123')
  })

  it('creates stable snapshot IDs and changes them when membership state changes', () => {
    const original = createPatreonMemberSnapshotId(member)
    expect(createPatreonMemberSnapshotId(member)).toBe(original)
    expect(
      createPatreonMemberSnapshotId({
        ...member,
        attributes: { ...member.attributes, patron_status: 'former_patron' },
      }),
    ).not.toBe(original)
  })
})
