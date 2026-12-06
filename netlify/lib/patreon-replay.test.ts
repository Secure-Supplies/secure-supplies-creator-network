import { describe, expect, it } from 'vitest'
import { executePatreonReplay, planPatreonReplay, type StoredPatreonEvent } from './patreon-replay'
import replayHandler, { type ReplaySource } from '../functions/patreon-replay'

const HYDROGEN = '3119080' // historical id; mapping must still be VERIFIED by the owner
const NANO = '3119062'
const OFFER = 'off11111-1111-4111-8111-111111111111'

function ev(id: string, opts: { paid?: boolean; tier?: string | null; cents?: number; email?: string } = {}): StoredPatreonEvent {
  const tier = opts.tier === undefined ? HYDROGEN : opts.tier
  return {
    externalEventId: id,
    eventType: 'members:pledge:create',
    rawPayload: {
      data: {
        id: `mem_${id}`,
        attributes: {
          last_charge_status: opts.paid === false ? 'Declined' : 'Paid',
          currently_entitled_amount_cents: opts.cents ?? 299,
          last_charge_date: '2026-11-01T00:00:00Z',
          email: opts.email ?? 'fan@example.com',
        },
        relationships: { currently_entitled_tiers: { data: tier ? [{ id: tier, type: 'tier' }] : [] } },
      },
    },
  }
}

const EVENTS = [
  ev('e1'), ev('e2'), ev('e3', { tier: NANO, cents: 1000 }), ev('e4', { paid: false }), ev('e5', { tier: null }), ev('e6'),
]

describe('planPatreonReplay', () => {
  it('with NO verified mapping: zero recoverable, every paid tier listed for verification', () => {
    const plan = planPatreonReplay(EVENTS, new Map(), new Set())
    expect(plan.counts.would_convert).toBe(0)
    expect(plan.counts.unmapped_tier).toBe(4)
    expect(plan.counts.not_paid).toBe(1)
    expect(plan.counts.no_entitled_tier).toBe(1)
    expect(plan.tiers.map((t) => [t.tierId, t.paidEvents, t.mapped])).toEqual([[HYDROGEN, 3, false], [NANO, 1, false]])
    expect(plan.recoverableGrossMinor).toBe(0)
    expect(plan.blockedGrossMinor).toBe(299 * 4 + 1000)
  })

  it('with a verified mapping: only mapped, unconverted paid events are recoverable', () => {
    const plan = planPatreonReplay(EVENTS, new Map([[HYDROGEN, OFFER]]), new Set(['e2']))
    expect(plan.counts.would_convert).toBe(2) // e1, e6
    expect(plan.counts.already_converted).toBe(1) // e2 never duplicated
    expect(plan.counts.unmapped_tier).toBe(1) // NANO stays blocked
    expect(plan.recoverableGrossMinor).toBe(598)
  })
})

describe('executePatreonReplay', () => {
  it('writes only would_convert rows, idempotently, hashing emails', async () => {
    const written: { externalTransactionId: string; offerId: string; customerRefHash: string | null }[] = []
    const writer = {
      async insertConversion(i: { externalTransactionId: string; offerId: string; customerRefHash: string | null }) {
        if (!written.some((w) => w.externalTransactionId === i.externalTransactionId)) written.push(i)
        return { ok: true as const }
      },
    }
    const plan = planPatreonReplay(EVENTS, new Map([[HYDROGEN, OFFER]]), new Set())
    const r1 = await executePatreonReplay(plan, EVENTS, writer)
    const r2 = await executePatreonReplay(plan, EVENTS, writer)
    expect(r1.written).toBe(3)
    expect(r2.written).toBe(3) // upsert ignores duplicates
    expect(written).toHaveLength(3)
    expect(written[0].offerId).toBe(OFFER)
    expect(written[0].customerRefHash === 'fan@example.com').toBe(false) // never raw email
  })

  it('reports write failures and never counts them as recovered', async () => {
    const plan = planPatreonReplay(EVENTS, new Map([[HYDROGEN, OFFER]]), new Set())
    const r = await executePatreonReplay(plan, EVENTS, { async insertConversion() { return { ok: false as const, error: 'db down' } } })
    expect(r.written).toBe(0)
    expect(r.failed).toHaveLength(3)
  })
})

describe('patreon-replay function', () => {
  const source = (map = new Map<string, string>()): ReplaySource => ({
    async listPatreonEvents() { return EVENTS },
    async loadVerifiedTierMap() { return map },
    async existingPatreonConversionIds() { return new Set() },
  })
  const okWriter = { async insertConversion() { return { ok: true as const } } }
  const finance = async () => ({ profileId: 'fin', role: 'finance' })

  it('refuses non-finance roles', async () => {
    const res = await replayHandler(new Request('https://x/'), { source: source(), writer: okWriter, verifyStaff: async () => ({ profileId: 'r', role: 'reviewer' }) })
    expect(res.status).toBe(403)
  })

  it('GET is a dry run and writes nothing', async () => {
    let writes = 0
    const res = await replayHandler(new Request('https://x/'), {
      source: source(new Map([[HYDROGEN, OFFER]])),
      writer: { async insertConversion() { writes++; return { ok: true as const } } },
      verifyStaff: finance,
    })
    const body = await res.json()
    expect(body.mode).toBe('dry_run')
    expect(body.counts.would_convert).toBe(3)
    expect(writes).toBe(0)
  })

  it('POST requires execute + humanApproved', async () => {
    const res = await replayHandler(new Request('https://x/', { method: 'POST', body: '{"execute":true}' }), { source: source(), writer: okWriter, verifyStaff: finance })
    expect(res.status).toBe(400)
  })

  it('a failing read fails the whole request (no partial replay)', async () => {
    const broken: ReplaySource = { ...source(), async loadVerifiedTierMap() { throw new Error('relation does not exist') } }
    await expect(replayHandler(new Request('https://x/'), { source: broken, writer: okWriter, verifyStaff: finance })).rejects.toThrow('relation does not exist')
  })
})
