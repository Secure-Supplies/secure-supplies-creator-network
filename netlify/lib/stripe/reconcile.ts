/**
 * Reconciliation of payout items whose transfer outcome is UNKNOWN
 * (Stripe may have accepted the transfer but the response was lost).
 *
 * For each uncertain item, in order:
 *  1. Look the transfer up at Stripe (transfer_group = batch
 *     reference, metadata.payout_item_id = item id). Found -> record
 *     it as transferred. This is read-only and always safe.
 *  2. Not found, item younger than the replay window (23h; Stripe
 *     keeps idempotency keys for 24h) AND replay is allowed -> call
 *     createTransfer again with the SAME idempotency key and the SAME
 *     parameters. Stripe guarantees at most one transfer per key, so
 *     this either returns the original transfer or creates the one
 *     that never happened. Never a second payment.
 *       - definitive refusal -> release the entries (no money moved)
 *       - ambiguous again    -> leave it for the next run
 *  3. Otherwise -> 'needs_human': the entries stay attached (they can
 *     never be paid twice) and finance staff decide.
 *
 * Nothing here creates a NEW payout or a new idempotency key.
 */
import { isDefinitiveRejection, type StripeProvider } from './provider'
import type { StripeStore, UncertainPayoutItem } from './store'

export const REPLAY_WINDOW_MS = 23 * 60 * 60 * 1000

export type ReconcileOutcome =
  | 'found_transfer'
  | 'completed_on_replay'
  | 'released_rejected'
  | 'still_unknown'
  | 'needs_human'
  | 'error'

export interface ReconcileResult {
  itemId: string
  outcome: ReconcileOutcome
  transferId?: string
  detail?: string
}

export async function reconcileUncertainPayouts(
  store: StripeStore,
  provider: StripeProvider,
  opts: { allowReplay: boolean; now?: number } = { allowReplay: false },
): Promise<ReconcileResult[]> {
  const now = opts.now ?? Date.now()
  const items = await store.listUncertainPayoutItems()
  const results: ReconcileResult[] = []
  for (const item of items) {
    try {
      results.push(await reconcileOne(store, provider, item, opts.allowReplay, now))
    } catch (err) {
      results.push({ itemId: item.id, outcome: 'error', detail: err instanceof Error ? err.message : String(err) })
    }
  }
  return results
}

async function reconcileOne(
  store: StripeStore,
  provider: StripeProvider,
  item: UncertainPayoutItem,
  allowReplay: boolean,
  now: number,
): Promise<ReconcileResult> {
  const found = await provider.findTransferForPayoutItem(item.batchReference, item.id)
  if (found) {
    await store.completePayoutItem({ itemId: item.id, transferId: found, entryIds: item.entryIds })
    return { itemId: item.id, outcome: 'found_transfer', transferId: found }
  }

  const age = now - Date.parse(item.createdAt)
  if (!allowReplay || !(age >= 0 && age < REPLAY_WINDOW_MS)) {
    return {
      itemId: item.id,
      outcome: 'needs_human',
      detail: allowReplay ? 'outside the 24h idempotency window' : 'replay disabled',
    }
  }

  try {
    const { transferId } = await provider.createTransfer({
      destinationAccountId: item.stripeAccountId,
      amountMinor: item.amountMinor,
      currency: item.currency,
      transferGroup: item.batchReference,
      idempotencyKey: `stripe-autopay-item-${item.id}`, // SAME key as the original attempt
      payoutItemId: item.id,
    })
    await store.completePayoutItem({ itemId: item.id, transferId, entryIds: item.entryIds })
    return { itemId: item.id, outcome: 'completed_on_replay', transferId }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    if (isDefinitiveRejection(err)) {
      await store.failPayoutItem({ itemId: item.id, reason: `rejected_on_replay: ${detail}` })
      return { itemId: item.id, outcome: 'released_rejected', detail }
    }
    return { itemId: item.id, outcome: 'still_unknown', detail }
  }
}
