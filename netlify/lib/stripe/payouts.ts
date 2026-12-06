/**
 * Stripe auto-payout planning — pure functions, no I/O.
 *
 * Given confirmed (unpaid) ledger entries and Connect accounts,
 * decide who gets paid what. Rules:
 *  - Entries net per affiliate (reversal entries carry negative
 *    amounts and reduce the balance; a net-negative balance carries
 *    forward and is never paid).
 *  - An affiliate is paid only when their net confirmed balance for
 *    the batch currency reaches the configured minimum threshold
 *    (config, default $50 — matching create-payout-batch).
 *  - An affiliate is paid only into a Connect account whose
 *    payouts_enabled flag is true; otherwise the balance is held
 *    with an explicit reason, never silently dropped.
 * Execution (transfers, DB writes) lives in the function layer.
 */
import type { CommissionEntryRecord, ConnectAccountRecord } from './types'

export interface AutopayConfig {
  /** Minimum net balance per affiliate per run, in minor units. */
  minimumPayoutMinor: number
}

export const DEFAULT_AUTOPAY_CONFIG: AutopayConfig = {
  minimumPayoutMinor: 5000, // $50 — matches create-payout-batch MINIMUM_PAYOUT_MINOR
}

export function autopayConfigFromEnv(read: (name: string) => string | undefined): AutopayConfig {
  const raw = read('STRIPE_AUTOPAY_MINIMUM_MINOR')
  const parsed = raw ? Number(raw) : NaN
  return {
    minimumPayoutMinor:
      Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_AUTOPAY_CONFIG.minimumPayoutMinor,
  }
}

export interface PayoutPlanItem {
  affiliateId: string
  connectAccountId: string
  stripeAccountId: string
  amountMinor: number
  entryIds: string[]
}

export interface PayoutSkip {
  affiliateId: string
  amountMinor: number
  reason: 'below_minimum' | 'negative_balance_carried' | 'no_connect_account' | 'payouts_not_enabled'
}

export interface PayoutPlan {
  items: PayoutPlanItem[]
  skipped: PayoutSkip[]
  totalMinor: number
}

export function planPayouts(
  entries: readonly CommissionEntryRecord[],
  accounts: readonly ConnectAccountRecord[],
  currency: string,
  config: AutopayConfig,
): PayoutPlan {
  const accountByAffiliate = new Map(accounts.map((a) => [a.affiliateId, a]))
  const byAffiliate = new Map<string, { total: number; entryIds: string[] }>()

  for (const entry of entries) {
    if (entry.status !== 'confirmed' || entry.payoutItemId !== null) continue
    if (entry.currency !== currency) continue
    const bucket = byAffiliate.get(entry.affiliateId) ?? { total: 0, entryIds: [] }
    bucket.total += entry.commissionAmountMinor
    bucket.entryIds.push(entry.id)
    byAffiliate.set(entry.affiliateId, bucket)
  }

  const items: PayoutPlanItem[] = []
  const skipped: PayoutSkip[] = []
  for (const [affiliateId, bucket] of byAffiliate) {
    if (bucket.total < 0) {
      skipped.push({ affiliateId, amountMinor: bucket.total, reason: 'negative_balance_carried' })
      continue
    }
    if (bucket.total < config.minimumPayoutMinor) {
      skipped.push({ affiliateId, amountMinor: bucket.total, reason: 'below_minimum' })
      continue
    }
    const account = accountByAffiliate.get(affiliateId)
    if (!account) {
      skipped.push({ affiliateId, amountMinor: bucket.total, reason: 'no_connect_account' })
      continue
    }
    if (!account.payoutsEnabled) {
      skipped.push({ affiliateId, amountMinor: bucket.total, reason: 'payouts_not_enabled' })
      continue
    }
    items.push({
      affiliateId,
      connectAccountId: account.id,
      stripeAccountId: account.stripeAccountId,
      amountMinor: bucket.total,
      entryIds: bucket.entryIds,
    })
  }

  items.sort((a, b) => a.affiliateId.localeCompare(b.affiliateId))
  return { items, skipped, totalMinor: items.reduce((sum, i) => sum + i.amountMinor, 0) }
}
