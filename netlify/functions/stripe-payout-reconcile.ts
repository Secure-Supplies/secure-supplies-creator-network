/**
 * stripe-payout-reconcile — hourly (netlify.toml).
 *
 * Resolves payout items whose transfer outcome is unknown. See
 * netlify/lib/stripe/reconcile.ts. By default it only LOOKS UP
 * transfers at Stripe (read-only). Replaying the original transfer
 * with its original idempotency key is enabled only when
 * STRIPE_RECONCILE_REPLAY=true is set by the owner; it never creates
 * a new payout and never uses a new idempotency key.
 *
 * Demo mode / no database: does nothing.
 */
import { env, isDemoMode } from '../lib/env'
import { auditLog, hasSupabaseConfig } from '../lib/supabase'
import { stripeProviderFromEnv } from '../lib/stripe/provider'
import { reconcileUncertainPayouts } from '../lib/stripe/reconcile'
import { SupabaseStripeStore } from '../lib/stripe/store'

export default async () => {
  if (isDemoMode() || !hasSupabaseConfig()) {
    console.log('stripe-payout-reconcile: demo mode or no database; skipped')
    return new Response(null, { status: 200 })
  }
  const results = await reconcileUncertainPayouts(new SupabaseStripeStore(), stripeProviderFromEnv(false), {
    // Replay can move money, so it also obeys the autopay kill switch.
    allowReplay: env('STRIPE_RECONCILE_REPLAY') === 'true' && env('STRIPE_AUTOPAY_ENABLED') === 'true',
  })
  const summary = results.reduce<Record<string, number>>((acc, r) => {
    acc[r.outcome] = (acc[r.outcome] ?? 0) + 1
    return acc
  }, {})
  if (results.length > 0) {
    await auditLog({
      action: 'stripe_payout_reconcile',
      entityTable: 'stripe_payout_items',
      reason: JSON.stringify({ summary, items: results.map((r) => [r.itemId, r.outcome, r.transferId ?? null]) }),
    })
  }
  console.log('stripe-payout-reconcile', JSON.stringify(summary))
  return new Response(null, { status: 200 })
}
