import { describe, expect, it } from 'vitest'
import { LiveStripeProvider, MockStripeProvider, TransferRejectedError, isDefinitiveRejection, type StripeClientLike } from './provider'
import { InMemoryStripeStore } from './store'
import { reconcileUncertainPayouts, REPLAY_WINDOW_MS } from './reconcile'
import { DEFAULT_AUTOPAY_CONFIG } from './payouts'
import type { AffiliateRecord } from './types'
import autopayHandler from '../../functions/stripe-autopay-run'

/**
 * The "Stripe accepted the transfer but the response was lost" case.
 * A commission must be paid exactly once, whatever happens.
 */
const SECRET = 'whsec_test_only'
const AFFILIATE: AffiliateRecord = {
  id: 'aff11111-1111-4111-8111-111111111111',
  partnerCode: 'AGENT1',
  profileId: 'prof1111-1111-4111-8111-111111111111',
  status: 'authorized_creator',
}

async function setup() {
  const store = new InMemoryStripeStore([AFFILIATE])
  const provider = new MockStripeProvider(SECRET)
  const { accountId } = await provider.createConnectAccount({ affiliateId: AFFILIATE.id })
  provider.setAccountState(accountId, { chargesEnabled: true, payoutsEnabled: true, detailsSubmitted: true, disabledReason: null })
  await store.upsertConnectAccount({
    affiliateId: AFFILIATE.id, tenantId: null, stripeAccountId: accountId, status: 'active',
    chargesEnabled: true, payoutsEnabled: true, detailsSubmitted: true,
  })
  await store.recordCommissionEntry({
    stripeEventId: 'evt_seed_1', stripeObjectId: 'pi_seed', affiliateId: AFFILIATE.id, tenantId: null,
    productLine: 'entry_package', currency: 'USD', grossAmountMinor: 50000, rateBps: 3000, rateVersion: 1,
    commissionAmountMinor: 15000,
  })
  return { store, provider, accountId }
}

function run(store: InMemoryStripeStore, provider: MockStripeProvider, ref: string) {
  return autopayHandler(
    new Request('https://x.netlify.app/.netlify/functions/stripe-autopay-run', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ currency: 'USD', batchReference: ref, humanApproved: true }),
    }),
    { store, provider, verifyStaff: async () => ({ profileId: 'fin-1', role: 'finance' }), config: DEFAULT_AUTOPAY_CONFIG, autopayEnabled: true },
  )
}

describe('ambiguous transfer outcome (accepted, response lost)', () => {
  it('keeps the claim: a second run does NOT pay again', async () => {
    const { store, provider } = await setup()
    provider.loseNextTransferResponse = true
    const first = await (await run(store, provider, 'AUTO-1')).json()
    expect(first.transferred).toBe(0)
    expect(first.failures[0].reason).toContain('transfer_outcome_unknown')
    expect(provider.transfers).toHaveLength(1) // money DID move at Stripe
    expect(store.commissions[0].payoutItemId).not.toBeNull() // still claimed

    const second = await (await run(store, provider, 'AUTO-2')).json()
    expect(second.transferred).toBe(0)
    expect(provider.transfers).toHaveLength(1) // never paid twice
  })

  it('reconcile (lookup only) finds the lost transfer and marks it transferred', async () => {
    const { store, provider } = await setup()
    provider.loseNextTransferResponse = true
    await run(store, provider, 'AUTO-1')
    const results = await reconcileUncertainPayouts(store, provider, { allowReplay: false })
    expect(results).toHaveLength(1)
    expect(results[0].outcome).toBe('found_transfer')
    expect(results[0].transferId).toBe(provider.transfers[0].transferId)
    const item = [...store.payoutItems.values()][0]
    expect(item.status).toBe('transferred')
    expect(item.bankPayoutStatus).toBe('pending') // transfer != bank payout
    expect(store.commissions[0].status).toBe('transferred')
    expect(await reconcileUncertainPayouts(store, provider, { allowReplay: false })).toHaveLength(0)
    expect(provider.transfers).toHaveLength(1)
  })

  it('transfer never reached Stripe: replay with the SAME key pays exactly once', async () => {
    const { store, provider } = await setup()
    provider.failNextTransferAmbiguously = true
    await run(store, provider, 'AUTO-1')
    expect(provider.transfers).toHaveLength(0)
    const lookupOnly = await reconcileUncertainPayouts(store, provider, { allowReplay: false })
    expect(lookupOnly[0].outcome).toBe('needs_human')
    expect(provider.transfers).toHaveLength(0)
    const replay = await reconcileUncertainPayouts(store, provider, { allowReplay: true })
    expect(replay[0].outcome).toBe('completed_on_replay')
    expect(provider.transfers).toHaveLength(1)
    const itemId = [...store.payoutItems.keys()][0]
    expect(provider.transfers[0].idempotencyKey).toBe(`stripe-autopay-item-${itemId}`)
    expect(store.commissions[0].status).toBe('transferred')
  })

  it('replay never runs outside the 24h idempotency window', async () => {
    const { store, provider } = await setup()
    provider.failNextTransferAmbiguously = true
    await run(store, provider, 'AUTO-1')
    const later = Date.now() + REPLAY_WINDOW_MS + 60_000
    const r = await reconcileUncertainPayouts(store, provider, { allowReplay: true, now: later })
    expect(r[0].outcome).toBe('needs_human')
    expect(provider.transfers).toHaveLength(0)
    expect(store.commissions[0].payoutItemId).not.toBeNull()
  })

  it('a definitive refusal on replay releases the entries (no money moved)', async () => {
    const { store, provider, accountId } = await setup()
    provider.failNextTransferAmbiguously = true
    await run(store, provider, 'AUTO-1')
    provider.setAccountState(accountId, { chargesEnabled: true, payoutsEnabled: false, detailsSubmitted: true, disabledReason: 'requirements.past_due' })
    const r = await reconcileUncertainPayouts(store, provider, { allowReplay: true })
    expect(r[0].outcome).toBe('released_rejected')
    expect(store.commissions[0].payoutItemId).toBeNull()
    expect(store.commissions[0].status).toBe('confirmed')
  })

  it('a definitive refusal in the run itself still releases immediately', async () => {
    const { store, provider, accountId } = await setup()
    provider.setAccountState(accountId, { chargesEnabled: true, payoutsEnabled: false, detailsSubmitted: true, disabledReason: null })
    await run(store, provider, 'AUTO-1')
    expect(store.commissions[0].payoutItemId).toBeNull()
    expect(await store.listUncertainPayoutItems()).toHaveLength(0)
  })
})

describe('error classification', () => {
  it('4xx (not 409) is definitive; 409, 5xx, network and unknown are ambiguous', () => {
    expect(isDefinitiveRejection(new TransferRejectedError('x', 400))).toBe(true)
    expect(isDefinitiveRejection(Object.assign(new Error('bad'), { statusCode: 400 }))).toBe(true)
    expect(isDefinitiveRejection(Object.assign(new Error('rate'), { statusCode: 429 }))).toBe(true)
    expect(isDefinitiveRejection(Object.assign(new Error('idem'), { statusCode: 409 }))).toBe(false)
    expect(isDefinitiveRejection(Object.assign(new Error('srv'), { statusCode: 500 }))).toBe(false)
    expect(isDefinitiveRejection(new Error('ECONNRESET'))).toBe(false)
    expect(isDefinitiveRejection(undefined)).toBe(false)
  })

  it('LiveStripeProvider maps a 4xx to TransferRejectedError, passes network errors through, and stamps metadata', async () => {
    const calls: Record<string, unknown>[] = []
    let mode: 'reject' | 'network' | 'ok' = 'reject'
    const client = {
      transfers: {
        async create(params: Record<string, unknown>) {
          calls.push(params)
          if (mode === 'reject') throw Object.assign(new Error('No such destination'), { statusCode: 400 })
          if (mode === 'network') throw Object.assign(new Error('socket hang up'), { type: 'StripeConnectionError' })
          return { id: 'tr_1' }
        },
        async list() {
          return { data: [{ id: 'tr_9', metadata: { payout_item_id: 'spi_7' } }], has_more: false }
        },
      },
    } as unknown as StripeClientLike
    const p = new LiveStripeProvider({ secretKey: 'sk_test_x', webhookSecret: SECRET, client })
    const input = { destinationAccountId: 'acct_1', amountMinor: 100, currency: 'USD', transferGroup: 'G', idempotencyKey: 'k', payoutItemId: 'spi_7' }
    await expect(p.createTransfer(input)).rejects.toThrow(TransferRejectedError)
    mode = 'network'
    let err: unknown
    try { await p.createTransfer(input) } catch (e) { err = e }
    expect(err instanceof TransferRejectedError).toBe(false)
    mode = 'ok'
    expect((await p.createTransfer(input)).transferId).toBe('tr_1')
    expect(calls[2]).toMatchObject({ metadata: { payout_item_id: 'spi_7' }, transfer_group: 'G' })
    expect(await p.findTransferForPayoutItem('G', 'spi_7')).toBe('tr_9')
    expect(await p.findTransferForPayoutItem('G', 'spi_x')).toBeNull()
  })
})
