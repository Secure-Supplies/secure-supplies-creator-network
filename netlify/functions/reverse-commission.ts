import { requireRole, FINANCE_ROLES } from '../lib/staffAuth'
import { z } from 'zod'
import { isDemoMode, json, demoUnavailable } from '../lib/env'
import { hasSupabaseConfig, serviceClient, auditLog } from '../lib/supabase'
import { reverseCommission } from '../../src/lib/commission/engine'
import type { CommissionResult } from '../../src/lib/commission/types'
import { applyBps } from '../../src/lib/money'
import { SupabaseStripeStore } from '../lib/stripe/store'

const bodySchema = z.object({
  commissionEntryId: z.string().uuid(),
  refundedMinor: z.number().int().min(0),
  kind: z.enum(['refund', 'chargeback']).default('refund'),
  reason: z.string().min(3),
})

/**
 * reverse-commission — refund/chargeback clawback.
 *
 * Creates a negative reversal entry in the LEGACY ledger; negative
 * balances carry forward. If the same conversion also has entries
 * in the Stripe ledger (stripe_commission_entries, migration 0005),
 * those are reversed in the Stripe ledger too, with the same
 * proportional amount — a refund must never leave a commission
 * standing in one ledger while it is clawed back in the other.
 *
 * Idempotent: repeating the same reversal (same conversion, reason
 * and amount) returns the original reversal instead of inserting a
 * second one.
 */
export default async (req: Request) => {
  const staff = await requireRole(req, FINANCE_ROLES)
  if (!staff) return json({ ok: false, error: 'unauthorised' }, 401)
  if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405)
  if (isDemoMode() || !hasSupabaseConfig()) return demoUnavailable('Commission reversal')

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return json({ ok: false, error: 'validation_failed' }, 400)

  const db = serviceClient()
  const { data: entry } = await db
    .from('commission_entries')
    .select('*')
    .eq('id', parsed.data.commissionEntryId)
    .maybeSingle()
  if (!entry) return json({ ok: false, error: 'entry_not_found' }, 404)
  if (entry.entry_kind === 'reversal') return json({ ok: false, error: 'already_a_reversal' }, 422)

  const { data: conv } = await db
    .from('conversions')
    .select('external_transaction_id, net_collected_revenue_minor')
    .eq('id', entry.conversion_id)
    .maybeSingle()

  const original: CommissionResult = {
    conversionId: entry.conversion_id,
    ruleVersion: entry.rule_version,
    currency: entry.currency,
    netCollectedRevenueMinor: conv?.net_collected_revenue_minor ?? 0,
    rateBps: entry.rate_bps,
    commissionAmountMinor: entry.commission_amount_minor,
    status: entry.status,
    reason: 'stored',
  }
  const reversal = reverseCommission(original, parsed.data.refundedMinor, parsed.data.kind)

  // Idempotency: the same refund must not create a second reversal.
  const { data: existingReversal } = await db
    .from('commission_entries')
    .select('id')
    .eq('conversion_id', entry.conversion_id)
    .eq('entry_kind', 'reversal')
    .eq('adjustment_reason', parsed.data.reason)
    .eq('commission_amount_minor', reversal.reversalAmountMinor)
    .maybeSingle()
  if (existingReversal) {
    return json({ ok: true, duplicate: true, reversalId: existingReversal.id, reversal })
  }

  const { data: created, error } = await db
    .from('commission_entries')
    .insert({
      conversion_id: entry.conversion_id,
      affiliate_id: entry.affiliate_id,
      rule_version: entry.rule_version,
      entry_kind: 'reversal',
      currency: entry.currency,
      rate_bps: entry.rate_bps,
      commission_amount_minor: reversal.reversalAmountMinor,
      status: 'reversed',
      adjustment_reason: parsed.data.reason,
    })
    .select('id')
    .single()
  if (error) return json({ ok: false, error: error.message }, 500)

  const { error: updateError } = await db
    .from('commission_entries')
    .update({ status: 'reversed' })
    .eq('id', entry.id)
  if (updateError) {
    return json(
      { ok: false, error: `reversal recorded (${created.id}) but original status update failed: ${updateError.message}` },
      500,
    )
  }

  // Cross-ledger: reverse any matching Stripe-ledger entries for the
  // same underlying payment. The legacy conversion's external id is
  // the Stripe object id when the conversion came from Stripe; for
  // Patreon/CSV conversions this lookup simply finds nothing.
  const stripeReversals: { entryId: string; result: string; commissionDeltaMinor: number }[] = []
  if (conv?.external_transaction_id) {
    const stripeStore = new SupabaseStripeStore()
    const stripeEntry = await stripeStore.findCommissionByStripeObjectId(conv.external_transaction_id)
    if (stripeEntry) {
      const delta = -Math.min(
        applyBps(parsed.data.refundedMinor, stripeEntry.rateBps),
        stripeEntry.commissionAmountMinor,
      )
      const stripeResult = await stripeStore.recordCommissionReversal({
        stripeEventId: `manual-reversal:${created.id}`,
        stripeObjectId: conv.external_transaction_id,
        reversesEntryId: stripeEntry.id,
        affiliateId: stripeEntry.affiliateId,
        tenantId: stripeEntry.tenantId,
        productLine: stripeEntry.productLine,
        currency: stripeEntry.currency,
        grossAmountMinor: parsed.data.refundedMinor,
        rateBps: stripeEntry.rateBps,
        rateVersion: stripeEntry.rateVersion,
        commissionAmountMinor: delta,
        kind: parsed.data.kind,
      })
      stripeReversals.push({
        entryId: stripeEntry.id,
        result: stripeResult,
        commissionDeltaMinor: delta,
      })
    }
  }

  await auditLog({
    actorId: staff.id,
    actorRole: staff.role,
    action: 'reverse_commission',
    entityTable: 'commission_entries',
    entityId: created.id,
    before: entry,
    after: reversal,
    reason: parsed.data.reason,
  })
  return json({ ok: true, reversal, stripeReversals })
}
