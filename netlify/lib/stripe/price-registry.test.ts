import { describe, expect, it } from 'vitest'
import { evaluatePaymentEvent } from './attribution'
import { InMemoryStripeStore } from './store'

describe('Stripe payment-link registry fallback contract', () => {
  const event = {
    id: 'evt_registry_test',
    type: 'checkout.session.completed',
    data: { object: {
      id: 'cs_registry_test',
      payment_intent: 'pi_registry_test',
      payment_link: 'plink_verified_test',
      payment_status: 'paid',
      amount_total: 2500,
      currency: 'usd',
      custom_fields: [],
      metadata: { affiliate_code: 'ABCD' },
    } },
  }

  it('extracts Payment Link ID when product-line metadata is missing', () => {
    const result = evaluatePaymentEvent(event)
    expect(result.kind).toBe('commissionable')
    if (result.kind !== 'commissionable') return
    expect(result.paymentLinkId).toBe('plink_verified_test')
    expect(result.productLine).toBeNull()
  })

  it('keeps explicit metadata higher priority than registry lookup', () => {
    const result = evaluatePaymentEvent({
      ...event,
      data: { object: { ...event.data.object, metadata: { affiliate_code: 'ABCD', product_line: 'book' } } },
    })
    expect(result.kind).toBe('commissionable')
    if (result.kind !== 'commissionable') return
    expect(result.productLine).toBe('book')
    expect(result.paymentLinkId).toBe('plink_verified_test')
  })

  it('resolves only a registered mapping in the in-memory store', async () => {
    const store = new InMemoryStripeStore([], undefined, new Map([['plink_verified_test', 'entry_package']]))
    await expect(store.findProductLineByPaymentLinkId('plink_verified_test')).resolves.toBe('entry_package')
    await expect(store.findProductLineByPaymentLinkId('plink_unknown')).resolves.toBeNull()
  })
})
