import { describe, expect, it } from 'vitest'
import { MockStripeProvider, signStripePayload } from './provider'
import { InMemoryStripeStore } from './store'
import type { AffiliateRecord, ProductLine, StripeEventLike } from './types'
import webhookHandler from '../../functions/stripe-webhook'

/**
 * Concurrent refunds of ONE payment must never reverse more than the
 * cumulative refunded amount. charge.refunded reports a CUMULATIVE
 * amount; two deliveries processed at the same time used to both read
 * "0 reversed so far" and both insert.
 */
const SECRET = 'whsec_test_only'
const PLATINUM = 'price_1UinWeJ5CIpRanK4j1X7gPBV'
const AFFILIATE: AffiliateRecord = {
  id: 'aff11111-1111-4111-8111-111111111111',
  partnerCode: 'AGENT1',
  profileId: 'prof1111-1111-4111-8111-111111111111',
  status: 'authorized_creator',
}

function req(event: StripeEventLike): Request {
  const body = JSON.stringify(event)
  return new Request('https://x.netlify.app/.netlify/functions/stripe-webhook', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'stripe-signature': signStripePayload(body, SECRET) },
    body,
  })
}

const refund = (id: string, cumulative: number): StripeEventLike => ({
  id,
  type: 'charge.refunded',
  data: { object: { id: 'ch_1', payment_intent: 'pi_1', amount_refunded: cumulative, currency: 'usd' } },
})

async function setupWithSale() {
  const store = new InMemoryStripeStore([AFFILIATE], undefined, new Map([['true:' + PLATINUM, 'entry_package' as ProductLine]]))
  const provider = new MockStripeProvider(SECRET)
  const sale: StripeEventLike = {
    id: 'evt_sale',
    type: 'checkout.session.completed',
    livemode: true,
    data: {
      object: {
        id: 'cs_1', payment_intent: 'pi_1', payment_status: 'paid', amount_total: 50000, currency: 'usd', metadata: {},
        line_items: { data: [{ price: PLATINUM }] },
        custom_fields: [{ key: 'affiliatecodeoptional', label: { type: 'custom', custom: 'Affiliate code (optional)' }, type: 'text', text: { value: 'agent1' } }],
      },
    },
  }
  await webhookHandler(req(sale), { store, provider })
  return { store, provider }
}

const net = (s: InMemoryStripeStore) => s.commissions.reduce((a, c) => a + c.commissionAmountMinor, 0)

describe('concurrent refund reversals', () => {
  it('two cumulative refund events at once: one wins, the other is retried, total is exact', async () => {
    const { store, provider } = await setupWithSale()
    expect(net(store)).toBe(15000)
    // cumulative $100 then cumulative $200 delivered concurrently
    const [a, b] = await Promise.all([
      webhookHandler(req(refund('evt_r1', 10000)), { store, provider }),
      webhookHandler(req(refund('evt_r2', 20000)), { store, provider }),
    ])
    const statuses = [a.status, b.status].sort()
    expect(statuses).toEqual([200, 500]) // the stale one fails and stays retryable
    // Stripe redelivers the failed one; recomputed from fresh totals
    const failedId = a.status === 500 ? 'evt_r1' : 'evt_r2'
    const amount = failedId === 'evt_r1' ? 10000 : 20000
    const retry = await webhookHandler(req(refund(failedId, amount)), { store, provider })
    expect(retry.status).toBe(200)
    // Total reversed must equal 30% of the max cumulative refund ($200)
    expect(net(store)).toBe(15000 - 6000)
  })

  it('a stale expectation is rejected by the store', async () => {
    const { store } = await setupWithSale()
    const original = store.commissions[0]
    const base = {
      stripeObjectId: 're_x', reversesEntryId: original.id, affiliateId: original.affiliateId, tenantId: null,
      productLine: original.productLine, currency: 'USD', rateBps: 3000, rateVersion: 1, kind: 'refund' as const,
    }
    await store.recordCommissionReversal({ ...base, stripeEventId: 'e1', grossAmountMinor: 1000, commissionAmountMinor: -300, expectedPriorReversedGross: 0, expectedPriorReinstatedGross: 0 })
    await expect(
      store.recordCommissionReversal({ ...base, stripeEventId: 'e2', grossAmountMinor: 1000, commissionAmountMinor: -300, expectedPriorReversedGross: 0, expectedPriorReinstatedGross: 0 }),
    ).rejects.toThrow('stale_reversal_state')
    expect(net(store)).toBe(15000 - 300)
  })

  it('sequential cumulative refunds still reverse only the increment', async () => {
    const { store, provider } = await setupWithSale()
    await webhookHandler(req(refund('evt_r1', 10000)), { store, provider })
    await webhookHandler(req(refund('evt_r2', 20000)), { store, provider })
    await webhookHandler(req(refund('evt_r2', 20000)), { store, provider }) // duplicate delivery
    expect(net(store)).toBe(15000 - 6000)
  })
})
