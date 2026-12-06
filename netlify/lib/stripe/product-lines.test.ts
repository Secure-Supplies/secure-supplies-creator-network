import { describe, expect, it } from 'vitest'
import { resolveProductLine } from './attribution'
import {
  PAYMENT_LINK_PRODUCT_LINES,
  PRODUCT_LINE_CONFIG,
  PRODUCT_LINE_METADATA_KEY,
} from './product-lines'
import { DEFAULT_RATE_TABLE, PRODUCT_LINES } from './types'

/**
 * Product-line config consistency: the metadata mapping in
 * product-lines.ts must stay in lockstep with the rate data
 * (DEFAULT_RATE_TABLE / migrations 0005+0006) and the published
 * terms in docs/AGENT-PAYMENTS.md (books 40%, Pro Collection 50%,
 * memberships 30%, entry packages 30%).
 */
describe('PRODUCT_LINE_CONFIG', () => {
  it('covers exactly the known product lines', () => {
    expect([...PRODUCT_LINE_CONFIG.keys()].sort()).toEqual([...PRODUCT_LINES].sort())
  })

  it('uses the product line itself as the metadata value under the product_line key', () => {
    expect(PRODUCT_LINE_METADATA_KEY).toBe('product_line')
    for (const [line, config] of PRODUCT_LINE_CONFIG) {
      expect(config.metadataValue).toBe(line)
    }
  })

  it('matches the published rates: book 40%, pro_collection 50%, membership 30%, entry_package 30%', () => {
    expect(PRODUCT_LINE_CONFIG.get('book')?.rateBps).toBe(4000)
    expect(PRODUCT_LINE_CONFIG.get('pro_collection')?.rateBps).toBe(5000)
    expect(PRODUCT_LINE_CONFIG.get('membership')?.rateBps).toBe(3000)
    expect(PRODUCT_LINE_CONFIG.get('entry_package')?.rateBps).toBe(3000)
  })

  it('agrees with DEFAULT_RATE_TABLE wherever a default rate exists', () => {
    for (const [line, config] of PRODUCT_LINE_CONFIG) {
      const rate = DEFAULT_RATE_TABLE.get(line)
      if (config.rateBps === null) {
        expect(rate, `${line} must not gain a default rate silently`).toBeUndefined()
      } else {
        expect(rate?.rateBps, `${line} rate drift between config and rate table`).toBe(config.rateBps)
      }
    }
  })

  it("gives 'other' no rate, so unclassified sales are recorded and skipped, never guessed", () => {
    expect(PRODUCT_LINE_CONFIG.get('other')?.rateBps).toBeNull()
    expect(DEFAULT_RATE_TABLE.has('other')).toBe(false)
  })
})

describe('resolveProductLine with the extended lines', () => {
  it('resolves membership and other from payment metadata', () => {
    expect(resolveProductLine({ metadata: { product_line: 'membership' } })).toBe('membership')
    expect(resolveProductLine({ metadata: { product_line: 'other' } })).toBe('other')
  })

  it('still rejects unknown metadata values', () => {
    expect(resolveProductLine({ metadata: { product_line: 'gold_plated' } })).toBeNull()
    expect(resolveProductLine({ metadata: {} })).toBeNull()
  })
})

describe('PAYMENT_LINK_PRODUCT_LINES (go-live metadata application list)', () => {
  it('lists all 17 book links and all 6 entry-package links from AGENT-PAYMENTS', () => {
    const books = PAYMENT_LINK_PRODUCT_LINES.filter((l) => l.productLine === 'book')
    const packages = PAYMENT_LINK_PRODUCT_LINES.filter((l) => l.productLine === 'entry_package')
    expect(books).toHaveLength(17)
    expect(packages).toHaveLength(6)
  })

  it('has unique Stripe payment-link URLs', () => {
    const urls = PAYMENT_LINK_PRODUCT_LINES.map((l) => l.url)
    expect(new Set(urls).size).toBe(urls.length)
    for (const url of urls) expect(url.startsWith('https://buy.stripe.com/')).toBe(true)
  })
})
