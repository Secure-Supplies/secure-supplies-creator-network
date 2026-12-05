import { describe, expect, it } from 'vitest'
import { evaluatePaymentEvent } from './attribution'
import { InMemoryStripeStore } from './store'

describe('Stripe exact Price ID registry contract', () => {
  const event = {
    id: 'evt_registry_test',
    type: 'checkout.session.completed',
    livemode: false,
    data: { object: {
      id: 'cs_registry_test',
      payment_intent: 'pi_registry_test',
      payment_status: 'paid',
      amount_total: 2500,
      currency: 'usd',
      custom_fields: [],
      metadata: { affiliate_code: 'ABCD' },
    } },
  }

  it('leaves product classification unresolved when metadata is absent', () => {
    const result = evaluatePaymentEvent(event)
    expect(result.kind).toBe('commissionable')
    if (result.kind !== 'commissionable') return
    expect(result.productLine).toBeNull()
  })

  it('keeps explicit product metadata higher priority', () => {
    const result = evaluatePaymentEvent({
      ...event,
      data: { object: { ...event.data.object, metadata: { affiliate_code: 'ABCD', product_line: 'book' } } },
    })
    expect(result.kind).toBe('commissionable')
    if (result.kind !== 'commissionable') return
    expect(result.productLine).toBe('book')
  })

  it('resolves exact Price IDs only in the matching live/test mode', async () => {
    const store = new InMemoryStripeStore([], undefined, new Map([
      ['false:price_test_entry', 'entry_package'],
      ['true:price_live_entry', 'entry_package'],
    ]))
    await expect(store.resolveProductLineByPriceIds(['price_test_entry'], false))
      .resolves.toEqual({ kind: 'resolved', productLine: 'entry_package' })
    await expect(store.resolveProductLineByPriceIds(['price_test_entry'], true))
      .resolves.toEqual({ kind: 'unmapped' })
  })

  it('rejects unknown IDs and mixed product-line baskets', async () => {
    const store = new InMemoryStripeStore([], undefined, new Map([
      ['false:price_entry', 'entry_package'], ['false:price_book', 'book'],
    ]))
    await expect(store.resolveProductLineByPriceIds(['price_unknown'], false))
      .resolves.toEqual({ kind: 'unmapped' })
    await expect(store.resolveProductLineByPriceIds(['price_entry', 'price_book'], false))
      .resolves.toEqual({ kind: 'mixed' })
  })
})
