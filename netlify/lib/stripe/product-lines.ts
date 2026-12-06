/**
 * Product-line metadata mapping — the contract between the Stripe
 * catalogue and the webhook (netlify/functions/stripe-webhook.ts).
 *
 * Every Stripe payment link / price that can carry an affiliate
 * sale MUST set metadata:
 *
 *     product_line = book | pro_collection | membership |
 *                    entry_package | other
 *
 * (key: PRODUCT_LINE_METADATA_KEY). The webhook resolves the line
 * via resolveProductLine() in attribution.ts and looks the rate up
 * in stripe_product_line_rates — the DATABASE table is the runtime
 * source of truth for rates (staff can version new rates without a
 * deploy). The rateBps values below are the published programme
 * terms (docs/AGENT-PAYMENTS.md, the single public source) mirrored
 * for documentation and consistency-tested against
 * DEFAULT_RATE_TABLE; they are never read by business logic.
 *
 * Published terms (AGENT-PAYMENTS.md):
 *   book           40% (4000 bps) — all individual book links
 *   pro_collection 50% (5000 bps) — the Pro Collection bundle
 *   membership     30% (3000 bps) — SSG+ / Fleet+ membership sales
 *   entry_package  30% (3000 bps) — giveaway entry packages
 *   other          no default rate — recorded and skipped by the
 *                  webhook until staff configure a rate on purpose
 *
 * PAYMENT_LINK_PRODUCT_LINES is the go-live application list: each
 * live buy.stripe.com link and the product_line metadata value it
 * must carry. Links copied verbatim from docs/AGENT-PAYMENTS.md
 * (2026-12-04). A link missing from this list, or missing its
 * metadata, earns NO commission — by design, never by guess.
 */
import type { ProductLine } from './types'

export const PRODUCT_LINE_METADATA_KEY = 'product_line'

export interface ProductLineConfig {
  productLine: ProductLine
  /** Value to set in Stripe metadata under PRODUCT_LINE_METADATA_KEY. */
  metadataValue: string
  /** Published rate in basis points, or null when no default rate exists. */
  rateBps: number | null
  description: string
}

export const PRODUCT_LINE_CONFIG: ReadonlyMap<ProductLine, ProductLineConfig> = new Map([
  [
    'book',
    {
      productLine: 'book',
      metadataValue: 'book',
      rateBps: 4000,
      description: 'Individual e-book sales (all BK titles and standalone manuals).',
    },
  ],
  [
    'pro_collection',
    {
      productLine: 'pro_collection',
      metadataValue: 'pro_collection',
      rateBps: 5000,
      description: 'The Pro Collection bundle ($99 full-catalogue bundle).',
    },
  ],
  [
    'membership',
    {
      productLine: 'membership',
      metadataValue: 'membership',
      rateBps: 3000,
      description: 'SSG+ / Fleet+ website membership subscriptions.',
    },
  ],
  [
    'entry_package',
    {
      productLine: 'entry_package',
      metadataValue: 'entry_package',
      rateBps: 3000,
      description: 'Giveaway entry packages ($10–$500).',
    },
  ],
  [
    'other',
    {
      productLine: 'other',
      metadataValue: 'other',
      rateBps: null,
      description:
        'Anything unclassified. Resolves as a line but earns nothing until staff set a rate in stripe_product_line_rates.',
    },
  ],
])

export interface PaymentLinkAssignment {
  label: string
  url: string
  productLine: ProductLine
}

/**
 * Go-live metadata application list — every live Stripe payment
 * link from docs/AGENT-PAYMENTS.md and the product_line metadata it
 * must carry. Membership / pro-collection Stripe links are added
 * here when those checkouts are created; until then those lines
 * are configured in data but have no live link.
 */
export const PAYMENT_LINK_PRODUCT_LINES: readonly PaymentLinkAssignment[] = [
  // --- Books (product_line=book, 40%) ---
  { label: 'BK-01 Stacked Nano-Bubble Water Fuel Cell', url: 'https://buy.stripe.com/6oU4gAg6Ncsz0U99Qp6EU1f', productLine: 'book' },
  { label: 'BK-02 2026 References and Formulas', url: 'https://buy.stripe.com/00w8w0f2J5O746l6Ed6EU1g', productLine: 'book' },
  { label: 'BK-03 Donatelli Nano-Bubble Chart Guide', url: 'https://buy.stripe.com/7sYcN6cUB78f46ld2B6EU1h', productLine: 'book' },
  { label: 'BK-04 Nano-Bubble Water Fuel GMS', url: 'https://buy.stripe.com/aFa9AUbQx0JR9qFfaJ6EU1i', productLine: 'book' },
  { label: 'BK-05 Technologies Reframed', url: 'https://buy.stripe.com/cNi7sMcUBfEL46l1jT6EU1j', productLine: 'book' },
  { label: 'BK-06 GMS Teensy VIC v2.3 User Guide', url: 'https://buy.stripe.com/14AcN62fX9gn46l8Ml6EU1k', productLine: 'book' },
  { label: 'BK-07 Calculator Overview', url: 'https://buy.stripe.com/aFa9AU8El9gngT74w56EU1l', productLine: 'book' },
  { label: 'BK-08 The Donatelli Cycle', url: 'https://buy.stripe.com/3ciEVe1bT3W3dGVaUt6EU1m', productLine: 'book' },
  { label: 'BK-09 EPG Formulas and Magnetic Fluid Rotors', url: 'https://buy.stripe.com/bJedRa7Ahakr46lgeN6EU1n', productLine: 'book' },
  { label: 'BK-10 Modernizing the VIC', url: 'https://buy.stripe.com/dRmdRa5s9fEL9qFbYx6EU1o', productLine: 'book' },
  { label: 'BK-11 Resonant Water', url: 'https://buy.stripe.com/bJe28s2fXcsz9qFd2B6EU1p', productLine: 'book' },
  { label: 'BK-12 Live Long with Good DNA', url: 'https://buy.stripe.com/dRmaEYg6NeAHdGV0fP6EU1q', productLine: 'book' },
  { label: 'BK-13 The Popular Engine & Power Plant Index 2000-2026', url: 'https://buy.stripe.com/7sYcN6f2J2RZ46l0fP6EU1r', productLine: 'book' },
  { label: 'The Donatelli Cycle V2 — Patron Edition', url: 'https://buy.stripe.com/9B6bJ2O7P2RZ8mB5A96EU1s', productLine: 'book' },
  { label: 'Mercury-Argon Gas Rotor & the Stanley Meyer EPG', url: 'https://buy.stripe.com/dRm28s6wdbovfP36Ed6EU1t', productLine: 'book' },
  { label: "The Hydrogen Hot Rodder's Engine Guide V2", url: 'https://buy.stripe.com/3cIdRa4o5bovbyN1jT6EU1u', productLine: 'book' },
  { label: "Donatelli's Guide to AI: 2D to 3D", url: 'https://buy.stripe.com/aFa7sM9IpbovdGV9Qp6EU1v', productLine: 'book' },
  // --- Giveaway entry packages (product_line=entry_package, 30%) ---
  { label: '$10 Entry Package — 10 entries', url: 'https://buy.stripe.com/00w28s3k1bov9qF8Ml6EU1e', productLine: 'entry_package' },
  { label: '$30 Bronze Package — 30 entries', url: 'https://buy.stripe.com/eVqfZi2fXfELgT75A96EU1w', productLine: 'entry_package' },
  { label: '$50 Silver Package — 50 entries', url: 'https://buy.stripe.com/aFa00k9Ip0JR6et7Ih6EU1x', productLine: 'entry_package' },
  { label: '$100 Gold Package — 100 entries', url: 'https://buy.stripe.com/8x2eVe8El9gn6et5A96EU1y', productLine: 'entry_package' },
  { label: '$200 Elite Package — 200 entries', url: 'https://buy.stripe.com/aFa8wQdYF1NV0U9d2B6EU1z', productLine: 'entry_package' },
  { label: '$500 Platinum Package — 500 entries', url: 'https://buy.stripe.com/bJefZi5s9507fP3bYx6EU1A', productLine: 'entry_package' },
]
