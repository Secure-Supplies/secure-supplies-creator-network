import { describe, expect, it } from 'vitest'
import handler from '../functions/patreon-webhook'
import { InMemoryPatreonStore } from './patreon-store'
import { extractEntitledTierIds, primaryEntitledTierId } from './patreon-tiers'

const OFFER_ID = 'aaaaaaaa-1111-4111-8111-111111111111'
const TIER_HYDROGEN_INSIDER = '3119080'

function memberPayload(overrides: Record<string, unknown> = {}) {
  return {
    data: {
      id: 'member_123',
      type: 'member',
      attributes: {
        email: 'Member@Example.com',
        last_charge_status: 'Paid',
        currently_entitled_amount_cents: 299,
        last_charge_date: '2026-12-01T10:00:00Z',
        patron_status: 'active_patron',
      },
      relationships: {
        currently_entitled_tiers: { data: [{ id: TIER_HYDROGEN_INSIDER, type: 'tier' }] },
        campaign: { data: { id: 'camp_1', type: 'campaign' } },
      },
    },
    included: [
      {
        id: TIER_HYDROGEN_INSIDER,
        type: 'tier',
        attributes: { title: 'Hydrogen Insider', amount_cents: 299 },
      },
    ],
    ...overrides,
  }
}

function request(payload: unknown, eventType = 'members:pledge:create'): Request {
  return new Request('https://example.netlify.app/.netlify/functions/patreon-webhook', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-patreon-signature': 'test-sig', 'x-patreon-event': eventType },
    body: JSON.stringify(payload),
  })
}

function deps(db: InMemoryPatreonStore) {
  return { db, verifySignature: () => true }
}

describe('patreon tier extraction', () => {
  it('reads entitled tiers from relationships', () => {
    expect(extractEntitledTierIds(memberPayload())).toEqual([TIER_HYDROGEN_INSIDER])
    expect(primaryEntitledTierId(memberPayload())).toBe(TIER_HYDROGEN_INSIDER)
  })

  it('returns an empty list when no tier is entitled', () => {
    const payload = memberPayload()
    payload.data.relationships.currently_entitled_tiers.data = []
    payload.included = []
    expect(extractEntitledTierIds(payload)).toEqual([])
    expect(primaryEntitledTierId(payload)).toBeNull()
  })

  it('falls back to included tier resources when relationships are absent', () => {
    const payload = memberPayload()
    delete (payload.data as Record<string, unknown>).relationships
    expect(extractEntitledTierIds(payload)).toEqual([TIER_HYDROGEN_INSIDER])
  })
})

describe('patreon-webhook handler', () => {
  it('creates a conversion with the verified offer id for a paid member', async () => {
    const db = new InMemoryPatreonStore(new Map([[TIER_HYDROGEN_INSIDER, OFFER_ID]]))
    const res = await handler(request(memberPayload()), deps(db))
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.conversion).toBe(true)
    expect(body.offerId).toBe(OFFER_ID)
    expect(db.conversions).toHaveLength(1)
    expect(db.conversions[0].offerId).toBe(OFFER_ID)
    expect(db.conversions[0].grossAmountMinor).toBe(299)
    const event = [...db.events.values()][0]
    expect(event.processedAt).not.toBeNull()
  })

  it('quarantines a paid event whose tier has no verified mapping — no guessed conversion', async () => {
    const db = new InMemoryPatreonStore(new Map())
    const res = await handler(request(memberPayload()), deps(db))
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.quarantined).toBe(true)
    expect(body.reason).toBe('unmapped_tier')
    expect(db.conversions).toHaveLength(0)
    expect(db.quarantined).toHaveLength(1)
    expect(db.quarantined[0].patreonTierId).toBe(TIER_HYDROGEN_INSIDER)
    const event = [...db.events.values()][0]
    expect(event.processedAt).not.toBeNull()
    expect(event.processingError).toContain('unmapped_tier')
  })

  it('fails safe when the mapping table is unavailable (migration 0009 not applied)', async () => {
    const db = new InMemoryPatreonStore(new Map([[TIER_HYDROGEN_INSIDER, OFFER_ID]]), false)
    const res = await handler(request(memberPayload()), deps(db))
    expect(res.status).toBe(500)
    expect((await res.json()).error).toBe('tier_map_unavailable')
    expect(db.conversions).toHaveLength(0)
    const event = [...db.events.values()][0]
    expect(event.processedAt).toBeNull()
    expect(event.processingError).toBe('tier_map_unavailable')
  })

  it('does not create a conversion for an unpaid member', async () => {
    const db = new InMemoryPatreonStore(new Map([[TIER_HYDROGEN_INSIDER, OFFER_ID]]))
    const payload = memberPayload()
    payload.data.attributes.last_charge_status = 'Declined'
    const res = await handler(request(payload), deps(db))
    expect(res.status).toBe(200)
    expect(db.conversions).toHaveLength(0)
    expect([...db.events.values()][0].processedAt).not.toBeNull()
  })

  it('rejects a paid event with no entitled tier instead of guessing an offer', async () => {
    const db = new InMemoryPatreonStore(new Map([[TIER_HYDROGEN_INSIDER, OFFER_ID]]))
    const payload = memberPayload()
    payload.data.relationships.currently_entitled_tiers.data = []
    payload.included = []
    const res = await handler(request(payload), deps(db))
    expect(res.status).toBe(422)
    expect((await res.json()).error).toBe('no_entitled_tier')
    expect(db.conversions).toHaveLength(0)
    expect([...db.events.values()][0].processedAt).toBeNull()
  })

  it('is idempotent: the same event delivered twice yields exactly one conversion', async () => {
    const db = new InMemoryPatreonStore(new Map([[TIER_HYDROGEN_INSIDER, OFFER_ID]]))
    const first = await handler(request(memberPayload()), deps(db))
    expect((await first.json()).conversion).toBe(true)
    const second = await handler(request(memberPayload()), deps(db))
    expect((await second.json()).duplicate).toBe(true)
    expect(db.conversions).toHaveLength(1)
  })

  it('leaves a failed conversion unprocessed so redelivery retries it', async () => {
    const db = new InMemoryPatreonStore(new Map([[TIER_HYDROGEN_INSIDER, OFFER_ID]]))
    // Break the conversion write on the same store instance, then
    // repair it: the retry must succeed and create exactly one conversion.
    const originalInsert = db.insertConversion.bind(db)
    db.insertConversion = async () => ({ ok: false as const, error: 'db_down' })
    const first = await handler(request(memberPayload()), deps(db))
    expect(first.status).toBe(500)
    expect((await first.json()).error).toBe('conversion_insert_failed')
    expect([...db.events.values()][0].processedAt).toBeNull()
    db.insertConversion = originalInsert
    const retry = await handler(request(memberPayload()), deps(db))
    expect((await retry.json()).conversion).toBe(true)
    expect(db.conversions).toHaveLength(1)
  })

  it('rejects an unverified signature and records nothing', async () => {
    const db = new InMemoryPatreonStore(new Map([[TIER_HYDROGEN_INSIDER, OFFER_ID]]))
    const res = await handler(request(memberPayload()), { db, verifySignature: () => false })
    expect(res.status).toBe(401)
    expect(db.events.size).toBe(0)
    expect(db.conversions).toHaveLength(0)
  })
})
