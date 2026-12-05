import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  LiveStripeProvider,
  stripeProviderFromEnv,
  StripeNotConfiguredError,
  StripeSignatureError,
  type StripeClientLike,
} from './provider'

/**
 * LiveStripeProvider tests — the Stripe client is a mocked
 * StripeClientLike; no network, no real Stripe objects. These
 * tests pin the exact SDK call shapes (params + options) the
 * provider must produce at go-live.
 */

const TEST_SECRET_KEY = 'sk_test_only_not_a_real_key'
const TEST_WEBHOOK_SECRET = 'whsec_test_only'

type ConstructEventFn = StripeClientLike['webhooks']['constructEvent']
type AccountsCreateFn = StripeClientLike['accounts']['create']
type AccountsRetrieveFn = StripeClientLike['accounts']['retrieve']
type AccountLinksCreateFn = StripeClientLike['accountLinks']['create']
type TransfersCreateFn = StripeClientLike['transfers']['create']
type SessionsListFn = StripeClientLike['checkout']['sessions']['list']
type LineItemsListFn = StripeClientLike['checkout']['sessions']['listLineItems']

interface FakeCalls {
  constructEvent: ReturnType<typeof vi.fn<ConstructEventFn>>
  accountsCreate: ReturnType<typeof vi.fn<AccountsCreateFn>>
  accountsRetrieve: ReturnType<typeof vi.fn<AccountsRetrieveFn>>
  accountLinksCreate: ReturnType<typeof vi.fn<AccountLinksCreateFn>>
  transfersCreate: ReturnType<typeof vi.fn<TransfersCreateFn>>
  sessionsList: ReturnType<typeof vi.fn<SessionsListFn>>
  lineItemsList: ReturnType<typeof vi.fn<LineItemsListFn>>
}

function fakeClient(overrides: Partial<FakeCalls> = {}): { client: StripeClientLike; calls: FakeCalls } {
  const calls: FakeCalls = {
    constructEvent: vi.fn<ConstructEventFn>(() => ({
      id: 'evt_live_1',
      type: 'checkout.session.completed',
      created: 1_764_000_000,
      data: { object: { id: 'cs_live_1', payment_status: 'paid' } },
    })),
    accountsCreate: vi.fn<AccountsCreateFn>(async () => ({ id: 'acct_live_1' })),
    accountsRetrieve: vi.fn<AccountsRetrieveFn>(async () => ({
      charges_enabled: true,
      payouts_enabled: true,
      details_submitted: true,
      requirements: { disabled_reason: null },
    })),
    accountLinksCreate: vi.fn<AccountLinksCreateFn>(async () => ({
      url: 'https://connect.stripe.com/setup/s/test_link',
      expires_at: 1_764_000_300,
    })),
    transfersCreate: vi.fn<TransfersCreateFn>(async () => ({ id: 'tr_live_1' })),
    sessionsList: vi.fn<SessionsListFn>(async () => ({ data: [{ id: 'cs_live_1' }], has_more: false })),
    lineItemsList: vi.fn<LineItemsListFn>(async () => ({ data: [{ price: 'price_live_1' }], has_more: false })),
    ...overrides,
  }
  const client: StripeClientLike = {
    checkout: { sessions: { list: calls.sessionsList, listLineItems: calls.lineItemsList } },
    webhooks: { constructEvent: calls.constructEvent },
    accounts: { create: calls.accountsCreate, retrieve: calls.accountsRetrieve },
    accountLinks: { create: calls.accountLinksCreate },
    transfers: { create: calls.transfersCreate },
  }
  return { client, calls }
}

function liveProvider(client: StripeClientLike): LiveStripeProvider {
  return new LiveStripeProvider({
    secretKey: TEST_SECRET_KEY,
    webhookSecret: TEST_WEBHOOK_SECRET,
    client,
  })
}

describe('LiveStripeProvider.constructEvent', () => {
  it('delegates to the SDK with payload, header and webhook secret, and maps the event', () => {
    const { client, calls } = fakeClient()
    const provider = liveProvider(client)
    const event = provider.constructEvent('{"id":"evt_live_1"}', 't=1,v1=abc')
    expect(calls.constructEvent).toHaveBeenCalledWith('{"id":"evt_live_1"}', 't=1,v1=abc', TEST_WEBHOOK_SECRET)
    expect(event).toEqual({
      id: 'evt_live_1',
      type: 'checkout.session.completed',
      created: 1_764_000_000,
      data: { object: { id: 'cs_live_1', payment_status: 'paid' } },
    })
  })

  it('rejects a missing signature header without calling the SDK', () => {
    const { client, calls } = fakeClient()
    const provider = liveProvider(client)
    expect(() => provider.constructEvent('{}', null)).toThrow(StripeSignatureError)
    expect(calls.constructEvent).not.toHaveBeenCalled()
  })

  it('maps an SDK signature failure to StripeSignatureError', () => {
    const { client } = fakeClient({
      constructEvent: vi.fn<ConstructEventFn>(() => {
        throw new Error('No signatures found matching the expected signature for payload.')
      }),
    })
    const provider = liveProvider(client)
    expect(() => provider.constructEvent('{}', 't=1,v1=bad')).toThrow(StripeSignatureError)
  })
})

describe('LiveStripeProvider exact Checkout Price resolution', () => {
  it('loads exact line-item Price IDs for a Checkout Session event', async () => {
    const { client, calls } = fakeClient()
    const result = await liveProvider(client).retrieveCheckoutPriceIds({
      id: 'evt_live_1', type: 'checkout.session.completed', livemode: true,
      data: { object: { id: 'cs_live_1' } },
    })
    expect(calls.lineItemsList).toHaveBeenCalledWith('cs_live_1', { limit: 100 })
    expect(result).toEqual({ priceIds: ['price_live_1'], livemode: true })
  })

  it('resolves a Payment Intent through exactly one Checkout Session', async () => {
    const { client, calls } = fakeClient()
    const result = await liveProvider(client).retrieveCheckoutPriceIds({
      id: 'evt_pi', type: 'payment_intent.succeeded', livemode: false,
      data: { object: { id: 'pi_live_1' } },
    })
    expect(calls.sessionsList).toHaveBeenCalledWith({ payment_intent: 'pi_live_1', limit: 2 })
    expect(result).toEqual({ priceIds: ['price_live_1'], livemode: false })
  })
})

describe('LiveStripeProvider Connect onboarding', () => {
  it('creates an Express account tagged with the affiliate id and country', async () => {
    const { client, calls } = fakeClient()
    const provider = liveProvider(client)
    const result = await provider.createConnectAccount({ affiliateId: 'aff-123', countryCode: 'TH' })
    expect(result).toEqual({ accountId: 'acct_live_1' })
    expect(calls.accountsCreate).toHaveBeenCalledWith({
      type: 'express',
      country: 'TH',
      metadata: { affiliate_id: 'aff-123' },
    })
  })

  it('omits country when none is supplied', async () => {
    const { client, calls } = fakeClient()
    const provider = liveProvider(client)
    await provider.createConnectAccount({ affiliateId: 'aff-123' })
    expect(calls.accountsCreate).toHaveBeenCalledWith({
      type: 'express',
      metadata: { affiliate_id: 'aff-123' },
    })
  })

  it('creates an account_onboarding link and converts expires_at to ISO', async () => {
    const { client, calls } = fakeClient()
    const provider = liveProvider(client)
    const link = await provider.createAccountLink({
      accountId: 'acct_live_1',
      refreshUrl: 'https://app.example/affiliate/payouts?connect=refresh',
      returnUrl: 'https://app.example/affiliate/payouts?connect=returned',
    })
    expect(calls.accountLinksCreate).toHaveBeenCalledWith({
      account: 'acct_live_1',
      refresh_url: 'https://app.example/affiliate/payouts?connect=refresh',
      return_url: 'https://app.example/affiliate/payouts?connect=returned',
      type: 'account_onboarding',
    })
    expect(link.url).toBe('https://connect.stripe.com/setup/s/test_link')
    expect(link.expiresAt).toBe(new Date(1_764_000_300 * 1000).toISOString())
  })

  it('maps account state flags and the disabled reason', async () => {
    const { client, calls } = fakeClient({
      accountsRetrieve: vi.fn<AccountsRetrieveFn>(async () => ({
        charges_enabled: false,
        payouts_enabled: false,
        details_submitted: true,
        requirements: { disabled_reason: 'requirements.past_due' },
      })),
    })
    const provider = liveProvider(client)
    const state = await provider.retrieveAccount('acct_live_1')
    expect(calls.accountsRetrieve).toHaveBeenCalledWith('acct_live_1')
    expect(state).toEqual({
      chargesEnabled: false,
      payoutsEnabled: false,
      detailsSubmitted: true,
      disabledReason: 'requirements.past_due',
    })
  })

  it('maps a missing requirements object to a null disabled reason', async () => {
    const { client } = fakeClient({
      accountsRetrieve: vi.fn<AccountsRetrieveFn>(async () => ({
        charges_enabled: true,
        payouts_enabled: true,
        details_submitted: true,
        requirements: null,
      })),
    })
    const provider = liveProvider(client)
    await expect(provider.retrieveAccount('acct_live_1')).resolves.toMatchObject({ disabledReason: null })
  })
})

describe('LiveStripeProvider.createTransfer', () => {
  it('sends minor units, lowercased currency, destination, transfer group and the idempotency key', async () => {
    const { client, calls } = fakeClient()
    const provider = liveProvider(client)
    const result = await provider.createTransfer({
      destinationAccountId: 'acct_live_1',
      amountMinor: 12345,
      currency: 'USD',
      transferGroup: 'batch-2026-12-04',
      idempotencyKey: 'stripe-autopay-item-item-1',
    })
    expect(result).toEqual({ transferId: 'tr_live_1' })
    expect(calls.transfersCreate).toHaveBeenCalledWith(
      {
        amount: 12345,
        currency: 'usd',
        destination: 'acct_live_1',
        transfer_group: 'batch-2026-12-04',
      },
      { idempotencyKey: 'stripe-autopay-item-item-1' },
    )
  })
})

describe('stripeProviderFromEnv', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('selects the live provider when both keys are set', () => {
    vi.stubEnv('STRIPE_SECRET_KEY', TEST_SECRET_KEY)
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', TEST_WEBHOOK_SECRET)
    expect(stripeProviderFromEnv(false).id).toBe('live')
  })

  it('throws StripeNotConfiguredError when keys are missing', () => {
    vi.stubEnv('STRIPE_SECRET_KEY', '')
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', '')
    expect(() => stripeProviderFromEnv(false)).toThrow(StripeNotConfiguredError)
  })

  it('still selects the mock provider in demo mode', () => {
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', TEST_WEBHOOK_SECRET)
    expect(stripeProviderFromEnv(true).id).toBe('mock')
  })
})
