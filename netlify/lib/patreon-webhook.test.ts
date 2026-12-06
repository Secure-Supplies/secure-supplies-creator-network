import { describe, expect, it } from 'vitest'
import { createPatreonEventId, resolvePatreonOfferId } from './patreon-webhook'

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
