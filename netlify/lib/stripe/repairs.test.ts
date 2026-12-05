import { describe, expect, it } from 'vitest'
import { evaluateRefundEvent, canonicalPaymentObjectId } from './attribution'
import { MockStripeProvider, signStripePayload } from './provider'
import { InMemoryStripeStore, rateTableFromRows } from './store'
import { type AffiliateRecord, type StripeEventLike } from './types'
import { isFinanceRole, isStaffRole } from './staffGate'
import { planPayouts, DEFAULT_AUTOPAY_CONFIG } from './payouts'
import webhookHandler from '../../functions/stripe-webhook'
import autopayHandler from '../../functions/stripe-autopay-run'

const SECRET = 'whsec_test_only'

const AFFILIATE: AffiliateRecord = {
  id: 'aff11111-1111-4111-8111-111111111111',
  partnerCode: 'AGENT1',
  profileId: 'prof1111-1111-4111-8111-111111111111',
  status: 'authorized_creator',
}

function checkoutEvent(paymentIntentId: string, eventId = 'evt_pay_1'): StripeEventLike {
  return {
    id: eventId,
    type: 'checkout.session.completed',
    data: {
      object: {
        id: 'cs_test_1',
        payment_intent: paymentIntentId,
        payment_status: 'paid',
        amount_total: 10000,
        currency: 'usd',
        custom_fields: [
          {
            key: 'affiliate_code',
            label: { type: 'custom', custom: 'Affiliate code (optional)' },
            type: 'text',
            text: { value: 'agent1' },
          },
        ],
        metadata: { product_line: 'entry_package' },
      },
    },
  }
}

function paymentIntentEvent(paymentIntentId: string, eventId = 'evt_pi_1'): StripeEventLike {
  return {
    id: eventId,
    type: 'payment_intent.succeeded',
    data: {
      object: {
        id: paymentIntentId,
        status: 'succeeded',
        amount_received: 10000,
        currency: 'usd',
        metadata: { affiliate_code: 'AGENT1', product_line: 'entry_package' },
      },
    },
  }
}

function signedRequest(event: StripeEventLike): Request {
  const body = JSON.stringify(event)
  return new Request('https://example.netlify.app/.netlify/functions/stripe-webhook', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'stripe-signature': signStripePayload(body, SECRET) },
    body,
  })
}

function chargeRefundedEvent(
  chargeId: string,
  paymentIntentId: string,
  amountRefunded: number,
  eventId = 'evt_ref_1',
): StripeEventLike {
  return {
    id: eventId,
    type: 'charge.refunded',
    data: {
      object: {
        id: chargeId,
        payment_intent: paymentIntentId,
        amount_refunded: amountRefunded,
        currency: 'usd',
      },
    },
  }
}

function disputeEvent(
  disputeId: string,
  paymentIntentId: string,
  type: 'charge.dispute.created' | 'charge.dispute.closed',
  overrides: Record<string, unknown> = {},
  eventId = 'evt_dsp_1',
): StripeEventLike {
  return {
    id: eventId,
    type,
    data: {
      object: {
        id: disputeId,
        payment_intent: paymentIntentId,
        charge: 'ch_1',
        amount: 10000,
        currency: 'usd',
        ...overrides,
      },
    },
  }
}

async function seedCommission(store: InMemoryStripeStore, provider: MockStripeProvider, pi = 'pi_test_1') {
  const res = await webhookHandler(signedRequest(checkoutEvent(pi)), { store, provider })
  expect((await res.json()).commission).toBe(true)
  expect(store.commissions).toHaveLength(1)
  return store.commissions[0]
}

describe('finance role gate', () => {
  it('accepts finance, administrator and super_admin; refuses reviewer and creator', () => {
    expect(isFinanceRole('finance')).toBe(true)
    expect(isFinanceRole('administrator')).toBe(true)
    expect(isFinanceRole('super_admin')).toBe(true)
    expect(isFinanceRole('reviewer')).toBe(false)
    expect(isFinanceRole('creator')).toBe(false)
    expect(isFinanceRole(null)).toBe(false)
    expect(isStaffRole('reviewer')).toBe(true)
    expect(isStaffRole('creator')).toBe(false)
  })
})

describe('canonical payment id', () => {
  it('uses the payment intent id for checkout sessions so checkout + PI events dedupe', () => {
    const obj = { id: 'cs_1', payment_intent: 'pi_1' }
    expect(canonicalPaymentObjectId('checkout.session.completed', obj)).toBe('pi_1')
    expect(canonicalPaymentObjectId('payment_intent.succeeded', { id: 'pi_1' })).toBe('pi_1')
    expect(canonicalPaymentObjectId('checkout.session.completed', { id: 'cs_1' })).toBe('cs_1')
  })

  it('records exactly one commission for one payment delivered as checkout + payment intent', async () => {
    const store = new InMemoryStripeStore([AFFILIATE])
    const provider = new MockStripeProvider(SECRET)
    const first = await webhookHandler(signedRequest(checkoutEvent('pi_dup_1')), { store, provider })
    expect((await first.json()).commission).toBe(true)
    const second = await webhookHandler(signedRequest(paymentIntentEvent('pi_dup_1', 'evt_pi_dup')), {
      store,
      provider,
    })
    const body = await second.json()
    expect(body.duplicate).toBe(true)
    expect(store.commissions).toHaveLength(1)
  })
})

describe('refund evaluation (pure)', () => {
  it('classifies charge.refunded with its cumulative amount', () => {
    const result = evaluateRefundEvent(chargeRefundedEvent('ch_1', 'pi_1', 4000))
    expect(result.kind).toBe('reversal')
    if (result.kind === 'reversal') {
      expect(result.refundedAmountMinor).toBe(4000)
      expect(result.reason).toBe('refund')
      expect(result.stripeObjectId).toBe('pi_1')
    }
  })

  it('ignores a charge.refunded event with zero refunded', () => {
    expect(evaluateRefundEvent(chargeRefundedEvent('ch_1', 'pi_1', 0)).kind).toBe('ignore')
  })

  it('classifies dispute.created as a full chargeback reversal', () => {
    const result = evaluateRefundEvent(disputeEvent('dp_1', 'pi_1', 'charge.dispute.created'))
    expect(result.kind).toBe('reversal')
    if (result.kind === 'reversal') expect(result.reason).toBe('chargeback')
  })

  it('reinstates only a won dispute; a lost dispute stays reversed', () => {
    const won = evaluateRefundEvent(
      disputeEvent('dp_1', 'pi_1', 'charge.dispute.closed', { status: 'won' }),
    )
    expect(won.kind).toBe('reinstatement')
    const lost = evaluateRefundEvent(
      disputeEvent('dp_1', 'pi_1', 'charge.dispute.closed', { status: 'lost' }),
    )
    expect(lost.kind).toBe('ignore')
  })

  it('ignores non-refund event types', () => {
    expect(evaluateRefundEvent(checkoutEvent('pi_1')).kind).toBe('ignore')
  })
})

describe('stripe-webhook refund/dispute handling', () => {
  it('fully reverses a commission on a full refund', async () => {
    const store = new InMemoryStripeStore([AFFILIATE])
    const provider = new MockStripeProvider(SECRET)
    const original = await seedCommission(store, provider)
    const res = await webhookHandler(signedRequest(chargeRefundedEvent('ch_1', 'pi_test_1', 10000)), {
      store,
      provider,
    })
    const body = await res.json()
    expect(body.reversal).toBe(true)
    expect(body.commissionDeltaMinor).toBe(-3000)
    expect(store.commissions).toHaveLength(2)
    expect(store.commissions[0].status).toBe('reversed')
    expect(store.commissions[1].commissionAmountMinor).toBe(-3000)
    expect(store.commissions[1].reversesEntryId).toBe(original.id)
  })

  it('reverses partial refunds incrementally (amount_refunded is cumulative)', async () => {
    const store = new InMemoryStripeStore([AFFILIATE])
    const provider = new MockStripeProvider(SECRET)
    await seedCommission(store, provider)
    const first = await webhookHandler(
      signedRequest(chargeRefundedEvent('ch_1', 'pi_test_1', 4000, 'evt_ref_a')),
      { store, provider },
    )
    expect((await first.json()).commissionDeltaMinor).toBe(-1200)
    expect(store.commissions[0].status).toBe('confirmed')
    const second = await webhookHandler(
      signedRequest(chargeRefundedEvent('ch_1', 'pi_test_1', 10000, 'evt_ref_b')),
      { store, provider },
    )
    expect((await second.json()).commissionDeltaMinor).toBe(-1800)
    expect(store.commissions).toHaveLength(3)
    expect(store.commissions[0].status).toBe('reversed')
  })

  it('is idempotent: the same refund event delivered twice reverses once', async () => {
    const store = new InMemoryStripeStore([AFFILIATE])
    const provider = new MockStripeProvider(SECRET)
    await seedCommission(store, provider)
    const req = () => signedRequest(chargeRefundedEvent('ch_1', 'pi_test_1', 10000))
    await webhookHandler(req(), { store, provider })
    const second = await webhookHandler(req(), { store, provider })
    expect((await second.json()).duplicate).toBe(true)
    expect(store.commissions).toHaveLength(2)
  })

  it('records no reversal for a refund of a payment that never earned a commission', async () => {
    const store = new InMemoryStripeStore([AFFILIATE])
    const provider = new MockStripeProvider(SECRET)
    const res = await webhookHandler(signedRequest(chargeRefundedEvent('ch_9', 'pi_nope', 5000)), {
      store,
      provider,
    })
    const body = await res.json()
    expect(body.reversal).toBe(false)
    expect(body.reason).toBe('original_commission_not_found')
    expect(store.commissions).toHaveLength(0)
  })

  it('reverses on dispute.created and reinstates on a won dispute', async () => {
    const store = new InMemoryStripeStore([AFFILIATE])
    const provider = new MockStripeProvider(SECRET)
    const original = await seedCommission(store, provider)
    const created = await webhookHandler(
      signedRequest(disputeEvent('dp_1', 'pi_test_1', 'charge.dispute.created')),
      { store, provider },
    )
    expect((await created.json()).commissionDeltaMinor).toBe(-3000)
    expect(store.commissions[0].status).toBe('reversed')
    const won = await webhookHandler(
      signedRequest(
        disputeEvent('dp_1', 'pi_test_1', 'charge.dispute.closed', { status: 'won' }, 'evt_dsp_won'),
      ),
      { store, provider },
    )
    const body = await won.json()
    expect(body.reversal).toBe(true)
    expect(body.commissionDeltaMinor).toBe(3000)
    expect(store.commissions[0].status).toBe('confirmed')
    expect(store.commissions.find((c) => c.id === original.id)?.status).toBe('confirmed')
  })

  it('does not reinstate a lost dispute', async () => {
    const store = new InMemoryStripeStore([AFFILIATE])
    const provider = new MockStripeProvider(SECRET)
    await seedCommission(store, provider)
    await webhookHandler(signedRequest(disputeEvent('dp_1', 'pi_test_1', 'charge.dispute.created')), {
      store,
      provider,
    })
    const lost = await webhookHandler(
      signedRequest(
        disputeEvent('dp_1', 'pi_test_1', 'charge.dispute.closed', { status: 'lost' }, 'evt_dsp_lost'),
      ),
      { store, provider },
    )
    expect((await lost.json()).ignored).toContain('dispute_closed_lost')
    expect(store.commissions).toHaveLength(2)
  })
})

describe('webhook retry and rate-table failure', () => {
  it('retries an event whose first attempt never completed instead of dropping it as a duplicate', async () => {
    const store = new InMemoryStripeStore([AFFILIATE])
    const provider = new MockStripeProvider(SECRET)
    // Simulate a crashed first attempt: the row exists, processed_at is null.
    await store.recordWebhookEvent({ eventId: 'evt_pay_1', eventType: 'checkout.session.completed' })
    const res = await webhookHandler(signedRequest(checkoutEvent('pi_test_1')), { store, provider })
    const body = await res.json()
    expect(body.commission).toBe(true)
    expect(store.commissions).toHaveLength(1)
  })

  it('fails closed on a missing rate table: 500, event left retryable', async () => {
    const store = new InMemoryStripeStore([AFFILIATE])
    const provider = new MockStripeProvider(SECRET)
    const originalLoad = store.loadRateTable.bind(store)
    store.loadRateTable = async () => {
      throw new Error('rates_unavailable')
    }
    const res = await webhookHandler(signedRequest(checkoutEvent('pi_test_1')), { store, provider })
    store.loadRateTable = originalLoad
    expect(res.status).toBe(500)
    expect((await res.json()).error).toBe('processing_failed')
    expect(store.commissions).toHaveLength(0)
    expect(store.webhookEvents.get('evt_pay_1')?.processedAt).toBeNull()
  })

  it('rateTableFromRows throws on an empty table instead of returning defaults', () => {
    expect(() => rateTableFromRows([])).toThrow('no approved rates')
    expect(() => rateTableFromRows(null)).toThrow('no approved rates')
    const table = rateTableFromRows([{ product_line: 'book', rate_bps: 4000, version: 1 }])
    expect(table.get('book')?.rateBps).toBe(4000)
  })
})

describe('reversal caps', () => {
  it('refuses a reversal larger than the original commission', async () => {
    const store = new InMemoryStripeStore([AFFILIATE])
    await store.recordCommissionEntry({
      stripeEventId: 'evt_cap_1',
      stripeObjectId: 'pi_cap',
      affiliateId: AFFILIATE.id,
      tenantId: null,
      productLine: 'book',
      currency: 'USD',
      grossAmountMinor: 10000,
      rateBps: 4000,
      rateVersion: 1,
      commissionAmountMinor: 4000,
    })
    const original = store.commissions[0]
    await expect(
      store.recordCommissionReversal({
        stripeEventId: 'evt_cap_r1',
        stripeObjectId: 're_1',
        reversesEntryId: original.id,
        affiliateId: AFFILIATE.id,
        tenantId: null,
        productLine: 'book',
        currency: 'USD',
        grossAmountMinor: 10000,
        rateBps: 4000,
        rateVersion: 1,
        commissionAmountMinor: -5000,
        kind: 'refund',
      }),
    ).rejects.toThrow('reversal_exceeds_original_commission')
  })
})

describe('autopay finance gate and transfer semantics', () => {
  async function autopaySetup() {
    const store = new InMemoryStripeStore([AFFILIATE])
    const provider = new MockStripeProvider(SECRET)
    const { accountId } = await provider.createConnectAccount({ affiliateId: AFFILIATE.id })
    provider.setAccountState(accountId, {
      chargesEnabled: true,
      payoutsEnabled: true,
      detailsSubmitted: true,
      disabledReason: null,
    })
    await store.upsertConnectAccount({
      affiliateId: AFFILIATE.id,
      tenantId: null,
      stripeAccountId: accountId,
      status: 'active',
      chargesEnabled: true,
      payoutsEnabled: true,
      detailsSubmitted: true,
    })
    await store.recordCommissionEntry({
      stripeEventId: 'evt_seed_1',
      stripeObjectId: 'cs_seed',
      affiliateId: AFFILIATE.id,
      tenantId: null,
      productLine: 'book',
      currency: 'USD',
      grossAmountMinor: 20000,
      rateBps: 4000,
      rateVersion: 1,
      commissionAmountMinor: 8000,
    })
    return { store, provider }
  }

  function runRequest(body: unknown): Request {
    return new Request('https://example.netlify.app/.netlify/functions/stripe-autopay-run', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  }

  it('refuses a reviewer: reviewers cannot execute payouts', async () => {
    const { store, provider } = await autopaySetup()
    const res = await autopayHandler(
      runRequest({ currency: 'USD', batchReference: 'AUTO-REV', humanApproved: true }),
      {
        store,
        provider,
        verifyStaff: async () => ({ profileId: 'staff-rev', role: 'reviewer' }),
        config: DEFAULT_AUTOPAY_CONFIG,
        autopayEnabled: true,
      },
    )
    expect(res.status).toBe(403)
    expect(provider.transfers).toHaveLength(0)
  })

  it('a transfer marks entries transferred with bank payout pending — never bank-paid', async () => {
    const { store, provider } = await autopaySetup()
    const res = await autopayHandler(
      runRequest({ currency: 'USD', batchReference: 'AUTO-OK', humanApproved: true }),
      {
        store,
        provider,
        verifyStaff: async () => ({ profileId: 'staff-fin', role: 'finance' }),
        config: DEFAULT_AUTOPAY_CONFIG,
        autopayEnabled: true,
      },
    )
    const body = await res.json()
    expect(body.transferred).toBe(1)
    expect(body.batchStatus).toBe('transferred')
    expect(body.paid).toBeUndefined()
    const item = [...store.payoutItems.values()][0]
    expect(item.status).toBe('transferred')
    expect(item.bankPayoutStatus).toBe('pending')
    expect(item.transferredAt).not.toBeNull()
    expect(store.commissions[0].status).toBe('transferred')
  })

  it('a transfer whose ledger update fails is never double-paid', async () => {
    class FailingCompleteStore extends InMemoryStripeStore {
      override async completePayoutItem(): Promise<void> {
        throw new Error('db_down')
      }
    }
    const store = new FailingCompleteStore([AFFILIATE])
    const provider = new MockStripeProvider(SECRET)
    const { accountId } = await provider.createConnectAccount({ affiliateId: AFFILIATE.id })
    provider.setAccountState(accountId, {
      chargesEnabled: true,
      payoutsEnabled: true,
      detailsSubmitted: true,
      disabledReason: null,
    })
    await store.upsertConnectAccount({
      affiliateId: AFFILIATE.id,
      tenantId: null,
      stripeAccountId: accountId,
      status: 'active',
      chargesEnabled: true,
      payoutsEnabled: true,
      detailsSubmitted: true,
    })
    await store.recordCommissionEntry({
      stripeEventId: 'evt_seed_2',
      stripeObjectId: 'cs_seed_2',
      affiliateId: AFFILIATE.id,
      tenantId: null,
      productLine: 'book',
      currency: 'USD',
      grossAmountMinor: 20000,
      rateBps: 4000,
      rateVersion: 1,
      commissionAmountMinor: 8000,
    })
    const run = () =>
      autopayHandler(
        runRequest({ currency: 'USD', batchReference: 'AUTO-FAIL', humanApproved: true }),
        {
          store,
          provider,
          verifyStaff: async () => ({ profileId: 'staff-fin', role: 'finance' }),
          config: DEFAULT_AUTOPAY_CONFIG,
        autopayEnabled: true,
        },
      )
    const first = await run()
    const firstBody = await first.json()
    expect(firstBody.failures).toHaveLength(1)
    expect(firstBody.failures[0].reason).toContain('transfer_succeeded_ledger_update_failed')
    expect(provider.transfers).toHaveLength(1)
    // Entries stay attached to the unreconciled item: not released.
    expect(store.commissions[0].payoutItemId).not.toBeNull()
    const item = [...store.payoutItems.values()][0]
    expect(item.failureReason).toContain('db_down')
    // A second run must not transfer them again.
    const second = await run()
    expect((await second.json()).transferred).toBe(0)
    expect(provider.transfers).toHaveLength(1)
  })

  it('an already-claimed entry cannot be attached twice', async () => {
    const store = new InMemoryStripeStore([AFFILIATE])
    await store.recordCommissionEntry({
      stripeEventId: 'evt_claim_1',
      stripeObjectId: 'cs_claim',
      affiliateId: AFFILIATE.id,
      tenantId: null,
      productLine: 'book',
      currency: 'USD',
      grossAmountMinor: 20000,
      rateBps: 4000,
      rateVersion: 1,
      commissionAmountMinor: 8000,
    })
    const entryId = store.commissions[0].id
    await store.attachEntriesToPayoutItem([entryId], 'spi_first')
    await expect(store.attachEntriesToPayoutItem([entryId], 'spi_second')).rejects.toThrow(
      'payout_entries_already_claimed',
    )
  })
})

describe('payout planning with transferred entries', () => {
  it('excludes transferred entries from future payout plans', () => {
    const entry = (id: string, status: 'confirmed' | 'transferred', amount: number) => ({
      id,
      stripeEventId: `evt_${id}`,
      stripeObjectId: `cs_${id}`,
      affiliateId: AFFILIATE.id,
      tenantId: null,
      productLine: 'book' as const,
      currency: 'USD',
      grossAmountMinor: amount * 2,
      rateBps: 4000,
      rateVersion: 1,
      commissionAmountMinor: amount,
      status,
      payoutItemId: null,
    })
    const account = {
      id: 'sca_1',
      affiliateId: AFFILIATE.id,
      tenantId: null,
      stripeAccountId: 'acct_1',
      status: 'active' as const,
      chargesEnabled: true,
      payoutsEnabled: true,
      detailsSubmitted: true,
    }
    const plan = planPayouts(
      [entry('e1', 'transferred', 8000), entry('e2', 'confirmed', 1000)],
      [account],
      'USD',
      DEFAULT_AUTOPAY_CONFIG,
    )
    expect(plan.items).toHaveLength(0)
    expect(plan.skipped[0].reason).toBe('below_minimum')
  })
})
