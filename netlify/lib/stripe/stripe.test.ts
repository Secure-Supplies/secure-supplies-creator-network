import { describe, expect, it } from 'vitest'
import {
  evaluatePaymentEvent,
  extractAffiliateCode,
  resolveProductLine,
} from './attribution'
import { MockStripeProvider, signStripePayload } from './provider'
import { InMemoryStripeStore } from './store'
import { planPayouts, DEFAULT_AUTOPAY_CONFIG } from './payouts'
import { DEFAULT_RATE_TABLE, type AffiliateRecord, type RateTable, type StripeEventLike } from './types'
import webhookHandler from '../../functions/stripe-webhook'
import autopayHandler from '../../functions/stripe-autopay-run'
import connectHandler from '../../functions/stripe-connect-onboard'

const SECRET = 'whsec_test_only'

const AFFILIATE: AffiliateRecord = {
  id: 'aff11111-1111-4111-8111-111111111111',
  partnerCode: 'AGENT1',
  profileId: 'prof1111-1111-4111-8111-111111111111',
  status: 'authorized_creator',
}
const AFFILIATE_2: AffiliateRecord = {
  id: 'aff22222-2222-4222-8222-222222222222',
  partnerCode: 'AGENT2',
  profileId: 'prof2222-2222-4222-8222-222222222222',
  status: 'authorized_creator',
}

function checkoutEvent(overrides: Record<string, unknown> = {}, eventId = 'evt_1'): StripeEventLike {
  return {
    id: eventId,
    type: 'checkout.session.completed',
    livemode: false,
    data: {
      object: {
        id: 'cs_test_1',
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
        ...overrides,
      },
    },
  }
}

function signedRequest(event: StripeEventLike, secret = SECRET): Request {
  const body = JSON.stringify(event)
  return new Request('https://example.netlify.app/.netlify/functions/stripe-webhook', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'stripe-signature': signStripePayload(body, secret) },
    body,
  })
}

describe('attribution parsing', () => {
  it('reads the code from the checkout custom field and normalises case', () => {
    expect(extractAffiliateCode(checkoutEvent().data.object)).toBe('AGENT1')
  })

  it('reads aff_ prefixed client_reference_id', () => {
    const obj = { client_reference_id: 'aff_AGENT2', metadata: {} }
    expect(extractAffiliateCode(obj)).toBe('AGENT2')
  })

  it('reads metadata affiliate_code / partner_code', () => {
    expect(extractAffiliateCode({ metadata: { affiliate_code: 'agent2' } })).toBe('AGENT2')
    expect(extractAffiliateCode({ metadata: { partner_code: 'AGENT1' } })).toBe('AGENT1')
  })

  it('rejects malformed codes instead of guessing', () => {
    expect(extractAffiliateCode({ metadata: { affiliate_code: 'x' } })).toBeNull()
    expect(extractAffiliateCode({ metadata: { affiliate_code: 'has spaces!' } })).toBeNull()
    expect(extractAffiliateCode({ metadata: {} })).toBeNull()
    expect(extractAffiliateCode({})).toBeNull()
  })

  it('resolves product lines from metadata only', () => {
    expect(resolveProductLine({ metadata: { product_line: 'book' } })).toBe('book')
    expect(resolveProductLine({ metadata: { product_line: 'pro_collection' } })).toBe('pro_collection')
    expect(resolveProductLine({ metadata: { entry_package: 'true' } })).toBe('entry_package')
    expect(resolveProductLine({ metadata: { product_line: 'nonsense' } })).toBeNull()
    expect(resolveProductLine({ metadata: {} })).toBeNull()
  })
})

describe('payment gate (evaluatePaymentEvent)', () => {
  it('accepts a paid checkout session', () => {
    const result = evaluatePaymentEvent(checkoutEvent())
    expect(result.kind).toBe('commissionable')
    if (result.kind === 'commissionable') {
      expect(result.grossAmountMinor).toBe(10000)
      expect(result.currency).toBe('USD')
      expect(result.affiliateCode).toBe('AGENT1')
      expect(result.productLine).toBe('entry_package')
    }
  })

  it('ignores an unpaid checkout session', () => {
    const result = evaluatePaymentEvent(checkoutEvent({ payment_status: 'unpaid' }))
    expect(result.kind).toBe('ignore')
  })

  it('ignores a payment intent that has not succeeded', () => {
    const event: StripeEventLike = {
      id: 'evt_pi',
      type: 'payment_intent.succeeded',
      data: { object: { id: 'pi_1', status: 'requires_payment_method', amount_received: 0, metadata: {} } },
    }
    expect(evaluatePaymentEvent(event).kind).toBe('ignore')
  })

  it('accepts a succeeded payment intent using amount_received', () => {
    const event: StripeEventLike = {
      id: 'evt_pi2',
      type: 'payment_intent.succeeded',
      data: {
        object: {
          id: 'pi_2',
          status: 'succeeded',
          amount_received: 2499,
          currency: 'usd',
          metadata: { affiliate_code: 'AGENT1', product_line: 'book' },
        },
      },
    }
    const result = evaluatePaymentEvent(event)
    expect(result.kind).toBe('commissionable')
    if (result.kind === 'commissionable') {
      expect(result.grossAmountMinor).toBe(2499)
      expect(result.productLine).toBe('book')
    }
  })

  it('ignores unsupported event types', () => {
    const event: StripeEventLike = {
      id: 'evt_x',
      type: 'checkout.session.expired',
      data: { object: { id: 'cs_x', payment_status: 'paid', amount_total: 100 } },
    }
    expect(evaluatePaymentEvent(event).kind).toBe('ignore')
  })
})

describe('stripe-webhook handler', () => {
  function setup(rates: RateTable = DEFAULT_RATE_TABLE, priceRegistry: ReadonlyMap<string, import('./types').ProductLine> = new Map()) {
    const store = new InMemoryStripeStore([AFFILIATE, AFFILIATE_2], rates, priceRegistry)
    const provider = new MockStripeProvider(SECRET)
    return { store, provider }
  }

  it('records a 30% entry-package commission from a verified paid event', async () => {
    const { store, provider } = setup()
    const res = await webhookHandler(signedRequest(checkoutEvent()), { store, provider })
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.commission).toBe(true)
    expect(body.commissionAmountMinor).toBe(3000)
    expect(store.commissions).toHaveLength(1)
    expect(store.commissions[0].rateBps).toBe(3000)
    expect(store.commissions[0].status).toBe('confirmed')
  })

  it('applies the 40% book rate and 50% Pro Collection rate', async () => {
    const { store, provider } = setup()
    // Distinct checkout sessions: one session id is one payment, so
    // two purchases need two session ids (the canonical dedupe
    // treats a repeated session id as the same payment).
    const book = checkoutEvent({ id: 'cs_book', metadata: { product_line: 'book' } }, 'evt_book')
    await webhookHandler(signedRequest(book), { store, provider })
    const pro = checkoutEvent({ id: 'cs_pro', metadata: { product_line: 'pro_collection' } }, 'evt_pro')
    await webhookHandler(signedRequest(pro), { store, provider })
    expect(store.commissions.map((c) => c.commissionAmountMinor)).toEqual([4000, 5000])
  })

  it('uses rates from config data, not constants (custom rate table wins)', async () => {
    const custom = new Map(DEFAULT_RATE_TABLE)
    custom.set('entry_package', { productLine: 'entry_package', rateBps: 1234, version: 7 })
    const { store, provider } = setup(custom)
    const res = await webhookHandler(signedRequest(checkoutEvent()), { store, provider })
    const body = await res.json()
    expect(body.commissionAmountMinor).toBe(1234)
    expect(store.commissions[0].rateVersion).toBe(7)
  })

  it('is idempotent: the same event delivered twice yields exactly one commission', async () => {
    const { store, provider } = setup()
    const req = () => signedRequest(checkoutEvent())
    const first = await webhookHandler(req(), { store, provider })
    expect((await first.json()).commission).toBe(true)
    const second = await webhookHandler(req(), { store, provider })
    const secondBody = await second.json()
    expect(secondBody.duplicate).toBe(true)
    expect(store.commissions).toHaveLength(1)
  })

  it('creates NOTHING from an unverified (bad signature) event', async () => {
    const { store, provider } = setup()
    const body = JSON.stringify(checkoutEvent())
    const req = new Request('https://example.netlify.app/.netlify/functions/stripe-webhook', {
      method: 'POST',
      headers: { 'stripe-signature': signStripePayload(body, 'whsec_wrong_secret') },
      body,
    })
    const res = await webhookHandler(req, { store, provider })
    expect(res.status).toBe(401)
    expect(store.commissions).toHaveLength(0)
    expect(store.webhookEvents.size).toBe(0)
  })

  it('creates NO commission from an unpaid checkout event', async () => {
    const { store, provider } = setup()
    const res = await webhookHandler(signedRequest(checkoutEvent({ payment_status: 'unpaid' })), {
      store,
      provider,
    })
    expect(res.status).toBe(200)
    expect(store.commissions).toHaveLength(0)
  })

  it('creates NO commission for an unknown affiliate code', async () => {
    const { store, provider } = setup()
    const event = checkoutEvent({ custom_fields: [], metadata: { product_line: 'book', affiliate_code: 'ZZZZ9' } })
    const res = await webhookHandler(signedRequest(event), { store, provider })
    const body = await res.json()
    expect(body.commission).toBe(false)
    expect(body.reason).toBe('unknown_affiliate_code')
    expect(store.commissions).toHaveLength(0)
  })

  it('resolves a metadata-free checkout through its exact registered Price ID', async () => {
    const { store, provider } = setup(DEFAULT_RATE_TABLE, new Map([['false:price_test_entry', 'entry_package']]))
    const event = checkoutEvent({ metadata: {}, line_items: { data: [{ price: { id: 'price_test_entry' } }] } })
    const res = await webhookHandler(signedRequest(event), { store, provider })
    expect(res.status).toBe(200)
    expect((await res.json()).commission).toBe(true)
    expect(store.commissions).toHaveLength(1)
  })

  it('keeps unknown Price IDs retryable and rejects mixed baskets without commission', async () => {
    const { store, provider } = setup()
    const unknown = checkoutEvent({ metadata: {}, line_items: { data: [{ price: 'price_unknown' }] } })
    const retry = await webhookHandler(signedRequest(unknown), { store, provider })
    expect(retry.status).toBe(500)
    expect([...store.webhookEvents.values()][0].processedAt).toBeNull()
    expect(store.commissions).toHaveLength(0)

    const mixedSetup = setup(DEFAULT_RATE_TABLE, new Map([
      ['false:price_entry', 'entry_package'], ['false:price_book', 'book'],
    ]))
    const mixed = checkoutEvent({ metadata: {}, line_items: { data: [{ price: 'price_entry' }, { price: 'price_book' }] } }, 'evt_mixed_basket')
    const mixedResponse = await webhookHandler(signedRequest(mixed), mixedSetup)
    expect(mixedResponse.status).toBe(200)
    expect((await mixedResponse.json()).reason).toBe('mixed_product_lines_no_commission')
    expect(mixedSetup.store.commissions).toHaveLength(0)
  })
})

describe('payout planning', () => {
  const account = (affiliateId: string, payoutsEnabled = true) => ({
    id: `sca_${affiliateId}`,
    affiliateId,
    tenantId: null,
    stripeAccountId: `acct_${affiliateId}`,
    status: 'active' as const,
    chargesEnabled: true,
    payoutsEnabled,
    detailsSubmitted: true,
  })
  const entry = (affiliateId: string, amount: number, id: string) => ({
    id,
    stripeEventId: `evt_${id}`,
    stripeObjectId: 'cs_x',
    affiliateId,
    tenantId: null,
    productLine: 'book' as const,
    currency: 'USD',
    grossAmountMinor: amount * 2,
    rateBps: 4000,
    rateVersion: 1,
    commissionAmountMinor: amount,
    status: 'confirmed' as const,
    payoutItemId: null,
  })

  it('pays affiliates at or above the threshold with a ready account', () => {
    const plan = planPayouts(
      [entry(AFFILIATE.id, 5000, 'e1'), entry(AFFILIATE.id, 2500, 'e2')],
      [account(AFFILIATE.id)],
      'USD',
      DEFAULT_AUTOPAY_CONFIG,
    )
    expect(plan.items).toHaveLength(1)
    expect(plan.items[0].amountMinor).toBe(7500)
    expect(plan.totalMinor).toBe(7500)
  })

  it('holds balances below the minimum threshold', () => {
    const plan = planPayouts([entry(AFFILIATE.id, 4999, 'e1')], [account(AFFILIATE.id)], 'USD', DEFAULT_AUTOPAY_CONFIG)
    expect(plan.items).toHaveLength(0)
    expect(plan.skipped[0].reason).toBe('below_minimum')
  })

  it('holds balances with no Connect account or payouts disabled, with reasons', () => {
    const noAccount = planPayouts([entry(AFFILIATE.id, 9000, 'e1')], [], 'USD', DEFAULT_AUTOPAY_CONFIG)
    expect(noAccount.skipped[0].reason).toBe('no_connect_account')
    const disabled = planPayouts(
      [entry(AFFILIATE.id, 9000, 'e1')],
      [account(AFFILIATE.id, false)],
      'USD',
      DEFAULT_AUTOPAY_CONFIG,
    )
    expect(disabled.skipped[0].reason).toBe('payouts_not_enabled')
  })

  it('nets negative reversal entries and carries a negative balance forward', () => {
    const plan = planPayouts(
      [entry(AFFILIATE.id, 9000, 'e1'), entry(AFFILIATE.id, -12000, 'e2')],
      [account(AFFILIATE.id)],
      'USD',
      DEFAULT_AUTOPAY_CONFIG,
    )
    expect(plan.items).toHaveLength(0)
    expect(plan.skipped[0].reason).toBe('negative_balance_carried')
  })

  it('respects a custom threshold from config', () => {
    const plan = planPayouts(
      [entry(AFFILIATE.id, 1500, 'e1')],
      [account(AFFILIATE.id)],
      'USD',
      { minimumPayoutMinor: 1000 },
    )
    expect(plan.items).toHaveLength(1)
  })
})

describe('stripe-autopay-run handler', () => {
  async function setup() {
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
    const staff = async () => ({ profileId: 'staff-1', role: 'finance' })
    return { store, provider, staff }
  }

  function runRequest(body: unknown): Request {
    return new Request('https://example.netlify.app/.netlify/functions/stripe-autopay-run', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  }

  it('pays the confirmed balance via a Connect transfer and marks entries transferred (not bank-paid)', async () => {
    const { store, provider, staff } = await setup()
    const res = await autopayHandler(
      runRequest({ currency: 'USD', batchReference: 'AUTO-2026-12-04', humanApproved: true }),
      { store, provider, verifyStaff: staff, config: DEFAULT_AUTOPAY_CONFIG, autopayEnabled: true },
    )
    const body = await res.json()
    expect(body.ok).toBe(true)
    expect(body.transferred).toBe(1)
    expect(body.batchStatus).toBe('transferred')
    expect(body.totalMinor).toBe(8000)
    expect(provider.transfers).toHaveLength(1)
    expect(provider.transfers[0].amountMinor).toBe(8000)
    expect(store.commissions[0].status).toBe('transferred')
    const item = [...store.payoutItems.values()][0]
    expect(item.status).toBe('transferred')
    expect(item.bankPayoutStatus).toBe('pending')

    // A second run must not pay the same entries again.
    const res2 = await autopayHandler(
      runRequest({ currency: 'USD', batchReference: 'AUTO-2026-12-05', humanApproved: true }),
      { store, provider, verifyStaff: staff, config: DEFAULT_AUTOPAY_CONFIG, autopayEnabled: true },
    )
    expect((await res2.json()).transferred).toBe(0)
    expect(provider.transfers).toHaveLength(1)
  })

  it('refuses finance callers while the deployment payout kill switch is off', async () => {
    const { store, provider, staff } = await setup()
    const res = await autopayHandler(
      runRequest({ currency: 'USD', batchReference: 'AUTO-OFF', humanApproved: true }),
      { store, provider, verifyStaff: staff, config: DEFAULT_AUTOPAY_CONFIG },
    )
    expect(res.status).toBe(403)
    expect((await res.json()).error).toBe('autopay_disabled')
    expect(provider.transfers).toHaveLength(0)
  })

  it('refuses non-staff callers', async () => {
    const { store, provider } = await setup()
    const res = await autopayHandler(
      runRequest({ currency: 'USD', batchReference: 'AUTO-X', humanApproved: true }),
      { store, provider, verifyStaff: async () => null, config: DEFAULT_AUTOPAY_CONFIG },
    )
    expect(res.status).toBe(401)
    expect(provider.transfers).toHaveLength(0)
  })

  it('refuses a run without explicit human approval', async () => {
    const { store, provider, staff } = await setup()
    const res = await autopayHandler(runRequest({ currency: 'USD', batchReference: 'AUTO-X' }), {
      store,
      provider,
      verifyStaff: staff,
      config: DEFAULT_AUTOPAY_CONFIG,
      autopayEnabled: true,
    })
    expect(res.status).toBe(400)
    expect(provider.transfers).toHaveLength(0)
  })
})

describe('stripe-connect-onboard handler', () => {
  function setup() {
    const store = new InMemoryStripeStore([AFFILIATE, AFFILIATE_2])
    const provider = new MockStripeProvider(SECRET)
    const asAffiliate = async () => ({ profileId: AFFILIATE.profileId, role: 'creator' })
    return { store, provider, asAffiliate }
  }

  function onboardRequest(body: unknown): Request {
    return new Request('https://example.netlify.app/.netlify/functions/stripe-connect-onboard', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  }

  it('starts onboarding for the caller’s own affiliate profile and returns a link', async () => {
    const { store, provider, asAffiliate } = setup()
    const res = await connectHandler(onboardRequest({ action: 'start' }), {
      store,
      provider,
      resolveIdentity: asAffiliate,
    })
    const body = await res.json()
    expect(body.ok).toBe(true)
    expect(body.onboardingUrl).toContain(body.accountId)
    const saved = await store.getConnectAccountByAffiliate(AFFILIATE.id)
    expect(saved?.stripeAccountId).toBe(body.accountId)
    expect(saved?.status).toBe('onboarding')
  })

  it('forbids an affiliate from onboarding someone else', async () => {
    const { store, provider, asAffiliate } = setup()
    const res = await connectHandler(onboardRequest({ action: 'start', affiliateId: AFFILIATE_2.id }), {
      store,
      provider,
      resolveIdentity: asAffiliate,
    })
    expect(res.status).toBe(403)
  })

  it('refresh picks up completed onboarding and marks the account active', async () => {
    const { store, provider, asAffiliate } = setup()
    const start = await connectHandler(onboardRequest({ action: 'start' }), {
      store,
      provider,
      resolveIdentity: asAffiliate,
    })
    const { accountId } = await start.json()
    provider.setAccountState(accountId, {
      chargesEnabled: true,
      payoutsEnabled: true,
      detailsSubmitted: true,
      disabledReason: null,
    })
    const res = await connectHandler(onboardRequest({ action: 'refresh' }), {
      store,
      provider,
      resolveIdentity: asAffiliate,
    })
    const body = await res.json()
    expect(body.status).toBe('active')
    expect(body.payoutsEnabled).toBe(true)
  })
})
