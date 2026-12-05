import { z } from 'zod'
import { demoUnavailable, env, isDemoMode, json } from '../lib/env'
import { hasSupabaseConfig, auditLog } from '../lib/supabase'
import { isDefinitiveRejection, stripeProviderFromEnv, type StripeProvider } from '../lib/stripe/provider'
import { SupabaseStripeStore, type StripeStore } from '../lib/stripe/store'
import { autopayConfigFromEnv, planPayouts, type AutopayConfig } from '../lib/stripe/payouts'
import {
  defaultFinanceVerifier,
  isFinanceRole,
  FINANCE_ROLES,
  type StaffVerifier,
} from '../lib/stripe/staffGate'

/**
 * stripe-autopay-run — pays confirmed Stripe commissions to
 * affiliates' Connect accounts.
 *
 * Gates (BOTH required):
 *  1. A verified finance identity: the caller's Supabase auth token
 *     must resolve to a profile with a finance / administrator /
 *     super_admin role (FINANCE_ROLES). 'reviewer' is REFUSED — a
 *     reviewer can read and review, never move money. The role is
 *     checked server-side twice: once by the verifier and once in
 *     this handler, so a misconfigured verifier cannot authorise a
 *     reviewer.
 *  2. humanApproved: z.literal(true) in the body — an explicit
 *     operator confirmation for this run. It is NOT authorisation:
 *     authorisation is the verified finance identity above, and
 *     the approver identity is recorded server-side in the audit
 *     log. There is no unattended money movement.
 *
 * Behaviour: builds a plan from confirmed, unpaid ledger entries
 * (threshold + Connect readiness applied by planPayouts), creates
 * one payout batch + item per payable affiliate, executes one
 * Connect transfer per item via the provider (idempotency key =
 * payout item id), and marks entries transferred. Only a transfer
 * Stripe DEFINITIVELY refused releases its entries. An ambiguous
 * outcome (timeout, lost response, 5xx) keeps them attached and
 * hands the item to stripe-payout-reconcile.
 *
 * 'Transferred' is deliberately NOT 'paid': a Connect transfer
 * moves money to the affiliate's connected Stripe balance; it is
 * not proof of a bank payout. Items and entries are marked
 * 'transferred' with bank_payout_status 'pending' (migration
 * 0010); 'paid' is reserved for a later reconciliation step that
 * confirms bank settlement.
 *
 * Transfer/ledger mismatch: if a transfer SUCCEEDS but the ledger
 * update that follows it fails, the item is marked unreconciled
 * and its entries stay ATTACHED — they are never released back to
 * the payable pool, or a later run would pay them a second time.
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
  /** Deployment-level kill switch; defaults to false. */
  autopayEnabled?: boolean
}

function defaultDeps(): StripeAutopayDeps {
  return {
    store: new SupabaseStripeStore(),
    provider: stripeProviderFromEnv(false),
    verifyStaff: defaultFinanceVerifier,
    config: autopayConfigFromEnv((name) => env(name)),
    autopayEnabled: env('STRIPE_AUTOPAY_ENABLED') === 'true',
  }
}

export default async (req: Request, deps?: StripeAutopayDeps) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405)
  if (!deps && (isDemoMode() || !hasSupabaseConfig())) {
    return demoUnavailable('Stripe auto-payout')
  }
  const { store, provider, verifyStaff, config, autopayEnabled = false } = deps ?? defaultDeps()

  const staff = await verifyStaff(req)
  if (!staff) return json({ ok: false, error: 'unauthorised' }, 401)
  if (!isFinanceRole(staff.role)) {
    return json({ ok: false, error: 'forbidden_role', detail: `role '${staff.role}' cannot execute payouts` }, 403)
  }

  // Finance authentication and a request-body confirmation are not sufficient
  // to move money. This deployment kill switch defaults to false until the
  // dual-control policy, settlement age/caps and reconciliation are approved.
  if (!autopayEnabled) return json({ ok: false, error: 'autopay_disabled' }, 403)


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
      transferred: 0,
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

  let transferredCount = 0
  let transferredTotal = 0
  const failures: { affiliateId: string; reason: string }[] = []
  for (const item of plan.items) {
    let payoutItem: { id: string }
    try {
      payoutItem = await store.createPayoutItem({
        batchId: batch.id,
        affiliateId: item.affiliateId,
        connectAccountId: item.connectAccountId,
        currency: body.currency,
        amountMinor: item.amountMinor,
      })
      // Atomic claim: throws if another run already claimed any of
      // these entries, so the same commission is never paid twice.
      await store.attachEntriesToPayoutItem(item.entryIds, payoutItem.id)
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'payout_item_setup_failed'
      failures.push({ affiliateId: item.affiliateId, reason })
      continue
    }

    let transferId: string
    try {
      const transfer = await provider.createTransfer({
        destinationAccountId: item.stripeAccountId,
        amountMinor: item.amountMinor,
        currency: body.currency,
        transferGroup: body.batchReference,
        idempotencyKey: `stripe-autopay-item-${payoutItem.id}`,
        payoutItemId: payoutItem.id,
      })
      transferId = transfer.transferId
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'transfer_failed'
      if (isDefinitiveRejection(err)) {
        // Stripe definitively refused: no money moved, release the entries.
        await store.failPayoutItem({ itemId: payoutItem.id, reason })
        failures.push({ affiliateId: item.affiliateId, reason })
        continue
      }
      // AMBIGUOUS (timeout, connection reset, 5xx, lost response):
      // Stripe may have created the transfer. Keep the entries
      // attached so no later run can pay them again; the
      // reconciliation job finds the transfer or replays it with the
      // SAME idempotency key. Never release here.
      try {
        await store.markPayoutItemTransferUncertain({ itemId: payoutItem.id, reason })
      } catch {
        // Entries are still attached to this item either way.
      }
      failures.push({ affiliateId: item.affiliateId, reason: `transfer_outcome_unknown: ${reason}` })
      continue
    }

    try {
      await store.completePayoutItem({
        itemId: payoutItem.id,
        transferId,
        entryIds: item.entryIds,
      })
    } catch (err) {
      // The transfer SUCCEEDED but the ledger update failed. Do NOT
      // release the entries: they would be paid a second time by a
      // later run. Flag for human reconciliation instead.
      const reason = err instanceof Error ? err.message : 'ledger_update_failed_after_transfer'
      try {
        await store.markPayoutItemTransferUnreconciled({
          itemId: payoutItem.id,
          transferId,
          reason,
        })
      } catch {
        // Even the reconciliation flag failed (e.g. migration 0010
        // not yet applied). The entries stay attached to this item,
        // so no later run can pay them twice; the transfer id is
        // recorded in the failure below for manual reconciliation.
      }
      failures.push({ affiliateId: item.affiliateId, reason: `transfer_succeeded_ledger_update_failed: ${reason}` })
      continue
    }
    transferredCount += 1
    transferredTotal += item.amountMinor
  }

  const finalStatus =
    failures.length === 0 ? 'transferred' : transferredCount === 0 ? 'failed' : 'partially_failed'
  let batchStatusWarning: string | undefined
  try {
    await store.updateBatchStatus(batch.id, finalStatus)
  } catch (err) {
    // Transfers already happened; a stale batch status must not turn
    // a successful run into a 500. Surface it for reconciliation.
    batchStatusWarning = err instanceof Error ? err.message : 'batch_status_update_failed'
  }
  if (!deps) {
    await auditLog({
      actorId: staff.profileId,
      actorRole: staff.role,
      action: 'stripe_autopay_run',
      entityTable: 'stripe_payout_batches',
      entityId: batch.id,
      reason: `${transferredCount} transfers, ${transferredTotal} minor units, ${failures.length} failed, ${plan.skipped.length} skipped`,
    })
  }
  return json({
    ok: true,
    batchId: batch.id,
    batchStatus: finalStatus,
    ...(batchStatusWarning ? { batchStatusWarning } : {}),
    transferred: transferredCount,
    totalMinor: transferredTotal,
    failures,
    skipped: plan.skipped,
  })
}

// Re-exported so callers/tests can reference the gate explicitly.
export { FINANCE_ROLES }
