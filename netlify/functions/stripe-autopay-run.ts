import { z } from 'zod'
import { demoUnavailable, env, isDemoMode, json } from '../lib/env'
import { hasSupabaseConfig, auditLog } from '../lib/supabase'
import { stripeProviderFromEnv, type StripeProvider } from '../lib/stripe/provider'
import { SupabaseStripeStore, type StripeStore } from '../lib/stripe/store'
import { autopayConfigFromEnv, planPayouts, type AutopayConfig } from '../lib/stripe/payouts'
import { defaultStaffVerifier, type StaffVerifier } from '../lib/stripe/staffGate'

/**
 * stripe-autopay-run — pays confirmed Stripe commissions to
 * affiliates' Connect accounts.
 *
 * Gates (both required, mirroring the network's staff pattern):
 *  1. A verified staff identity (requireStaff contract — identity
 *     from the Supabase auth token, staff role required). An id in
 *     the body is never trusted.
 *  2. humanApproved: z.literal(true) in the body — a human staff
 *     member must explicitly approve each run. There is no
 *     unattended money movement.
 *
 * Behaviour: builds a plan from confirmed, unpaid ledger entries
 * (threshold + Connect readiness applied by planPayouts), creates
 * one payout batch + item per payable affiliate, executes one
 * Connect transfer per item via the provider (idempotency key =
 * payout item id), and marks entries paid. A failed transfer
 * releases its entries back to the confirmed pool for a later run;
 * it never marks them paid.
 */
const bodySchema = z.object({
  currency: z.string().regex(/^[A-Z]{3}$/),
  batchReference: z.string().min(4).max(64),
  humanApproved: z.literal(true),
})

export interface StripeAutopayDeps {
  store: StripeStore
  provider: StripeProvider
  verifyStaff: StaffVerifier
  config: AutopayConfig
}

function defaultDeps(): StripeAutopayDeps {
  return {
    store: new SupabaseStripeStore(),
    provider: stripeProviderFromEnv(false),
    verifyStaff: defaultStaffVerifier,
    config: autopayConfigFromEnv((name) => env(name)),
  }
}

export default async (req: Request, deps?: StripeAutopayDeps) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405)
  if (!deps && (isDemoMode() || !hasSupabaseConfig())) {
    return demoUnavailable('Stripe auto-payout')
  }
  const { store, provider, verifyStaff, config } = deps ?? defaultDeps()

  const staff = await verifyStaff(req)
  if (!staff) return json({ ok: false, error: 'unauthorised' }, 401)

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return json({ ok: false, error: 'validation_failed' }, 400)
  const body = parsed.data

  const entries = await store.listConfirmedEntries(body.currency)
  const affiliateIds = [...new Set(entries.map((e) => e.affiliateId))]
  const accounts = await store.listConnectAccounts(affiliateIds)
  const plan = planPayouts(entries, accounts, body.currency, config)

  if (plan.items.length === 0) {
    return json({
      ok: true,
      paid: 0,
      totalMinor: 0,
      skipped: plan.skipped,
      message: 'No affiliate met the payout threshold with a payout-ready Connect account.',
    })
  }

  const batch = await store.createPayoutBatch({
    batchReference: body.batchReference,
    currency: body.currency,
    totalAmountMinor: plan.totalMinor,
    createdBy: staff.profileId,
    approvedBy: staff.profileId,
  })

  let paidCount = 0
  let paidTotal = 0
  const failures: { affiliateId: string; reason: string }[] = []
  for (const item of plan.items) {
    const payoutItem = await store.createPayoutItem({
      batchId: batch.id,
      affiliateId: item.affiliateId,
      connectAccountId: item.connectAccountId,
      currency: body.currency,
      amountMinor: item.amountMinor,
    })
    await store.attachEntriesToPayoutItem(item.entryIds, payoutItem.id)
    try {
      const transfer = await provider.createTransfer({
        destinationAccountId: item.stripeAccountId,
        amountMinor: item.amountMinor,
        currency: body.currency,
        transferGroup: body.batchReference,
        idempotencyKey: `stripe-autopay-item-${payoutItem.id}`,
      })
      await store.completePayoutItem({
        itemId: payoutItem.id,
        transferId: transfer.transferId,
        entryIds: item.entryIds,
      })
      paidCount += 1
      paidTotal += item.amountMinor
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'transfer_failed'
      await store.failPayoutItem({ itemId: payoutItem.id, reason })
      failures.push({ affiliateId: item.affiliateId, reason })
    }
  }

  const finalStatus =
    failures.length === 0 ? 'paid' : paidCount === 0 ? 'failed' : 'partially_failed'
  await store.updateBatchStatus(batch.id, finalStatus, new Date().toISOString())
  if (!deps) {
    await auditLog({
      actorId: staff.profileId,
      actorRole: staff.role,
      action: 'stripe_autopay_run',
      entityTable: 'stripe_payout_batches',
      entityId: batch.id,
      reason: `${paidCount} transfers, ${paidTotal} minor units, ${failures.length} failed, ${plan.skipped.length} skipped`,
    })
  }
  return json({
    ok: true,
    batchId: batch.id,
    batchStatus: finalStatus,
    paid: paidCount,
    totalMinor: paidTotal,
    failures,
    skipped: plan.skipped,
  })
}
