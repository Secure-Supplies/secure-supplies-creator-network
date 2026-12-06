import { describe, expect, it } from 'vitest'
import { createPatreonEventId, resolvePatreonOfferId, sanitizePatreonWebhookPayload } from './patreon-webhook'

describe('Patreon webhook helpers', () => {
  it('creates a stable event key for the same delivery', () => {
    const body = JSON.stringify({ data: { id: 'member-1' } })
    expect(createPatreonEventId('members:update', body))
      .toBe(createPatreonEventId('members:update', body))
  })

  it('separates different event types and payloads', () => {
    const body = JSON.stringify({ data: { id: 'member-1' } })
    expect(createPatreonEventId('members:create', body))
      .not.toBe(createPatreonEventId('members:update', body))
    expect(createPatreonEventId('members:update', body))
      .not.toBe(createPatreonEventId('members:update', body + ' '))
  })

  it('resolves only one explicitly mapped tier', () => {
    expect(resolvePatreonOfferId(['tier-1'], '{"tier-1":"offer-uuid"}')).toBe('offer-uuid')
  })

  it('fails closed when the tier mapping is missing or invalid', () => {
    expect(resolvePatreonOfferId(['tier-1'])).toBeNull()
    expect(resolvePatreonOfferId(['tier-1'], 'not-json')).toBeNull()
    expect(resolvePatreonOfferId(['tier-1', 'tier-2'], '{"tier-1":"offer-uuid"}')).toBeNull()
    expect(resolvePatreonOfferId(['tier-1'], '{"tier-1":12}')).toBeNull()
  })
})


describe('sanitizePatreonWebhookPayload', () => {
  it('keeps membership and tier metadata while removing member PII', () => {
    const payload = {
      data: {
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
          user: { data: { id: 'user-123', type: 'user' } },
        },
      },
      included: [
        { id: 'user-123', type: 'user', attributes: { email: 'private@example.com', first_name: 'Private' } },
        { id: 'address-123', type: 'address', attributes: { line_1: 'Private address', city: 'Private city' } },
        { id: 'tier-123', type: 'tier', attributes: { title: 'Gold', amount_cents: 900, currency: 'USD' } },
      ],
    }

    const sanitized = sanitizePatreonWebhookPayload(payload)
    const serialized = JSON.stringify(sanitized)

    expect(serialized).not.toContain('private@example.com')
    expect(serialized).not.toContain('Private Member')
    expect(serialized).not.toContain('private note')
    expect(serialized).not.toContain('Private address')
    expect(serialized).not.toContain('Private city')
    expect(sanitized.data).toMatchObject({
      id: 'member-123',
      attributes: {
        patron_status: 'active_patron',
        last_charge_status: 'Paid',
        last_charge_date: '2026-12-01T00:00:00Z',
        currently_entitled_amount_cents: 900,
      },
      relationships: {
        currently_entitled_tiers: { data: [{ id: 'tier-123', type: 'tier' }] },
      },
    })
    expect(sanitized.included).toEqual([
      { id: 'tier-123', type: 'tier', attributes: { title: 'Gold', amount_cents: 900, currency: 'USD' } },
    ])
  })

  it('returns an empty object for non-object payloads', () => {
    expect(sanitizePatreonWebhookPayload(null)).toEqual({})
    expect(sanitizePatreonWebhookPayload('invalid')).toEqual({})
  })
})
