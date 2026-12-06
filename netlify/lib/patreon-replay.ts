/**
 * Patreon historical recovery: the 645 stored webhook_events that the
 * old handler marked processed without ever creating a conversion.
 *
 * planPatreonReplay() is PURE: it classifies every stored event using
 * exactly the same rules as patreon-webhook (paid status, entitled
 * tier, VERIFIED tier->offer mapping) and reports:
 *   - would_convert      (verified mapping, no conversion yet)
 *   - already_converted  (conversion row exists: never duplicated)
 *   - unmapped_tier      (tier id listed so Daniel can verify it)
 *   - no_entitled_tier / not_paid (nothing to recover)
 * plus a histogram of tier ids and the recoverable gross amount.
 *
 * executePatreonReplay() writes ONLY the would_convert rows, through
 * the same idempotent insertConversion (unique source +
 * external_transaction_id), checks every write, and stops counting
 * on the first failure so nothing is reported as recovered that was
 * not written. No mapping is ever guessed: an empty verified map
 * means zero writes.
 */
import { hashEmail } from './patreon'
import { primaryEntitledTierId, type PatreonWebhookPayload } from './patreon-tiers'
import type { PatreonConversionInput } from './patreon-store'

export interface StoredPatreonEvent {
  externalEventId: string
  eventType: string
  rawPayload: unknown
}

export type ReplayClass = 'would_convert' | 'already_converted' | 'unmapped_tier' | 'no_entitled_tier' | 'not_paid'

export interface ReplayLine {
  externalEventId: string
  cls: ReplayClass
  tierId: string | null
  offerId: string | null
  grossAmountMinor: number
}

export interface ReplayPlan {
  lines: ReplayLine[]
  counts: Record<ReplayClass, number>
  /** Every tier id seen on a PAID event, with counts and whether it is mapped. */
  tiers: { tierId: string; paidEvents: number; mapped: boolean; grossAmountMinor: number }[]
  recoverableGrossMinor: number
  blockedGrossMinor: number
}

export function planPatreonReplay(
  events: readonly StoredPatreonEvent[],
  verifiedMap: ReadonlyMap<string, string>,
  existingConversionIds: ReadonlySet<string>,
): ReplayPlan {
  const counts: Record<ReplayClass, number> = {
    would_convert: 0, already_converted: 0, unmapped_tier: 0, no_entitled_tier: 0, not_paid: 0,
  }
  const tiers = new Map<string, { paidEvents: number; grossAmountMinor: number }>()
  const lines: ReplayLine[] = []
  let recoverable = 0
  let blocked = 0
  for (const ev of events) {
    const payload = (ev.rawPayload ?? {}) as PatreonWebhookPayload & { data?: { id?: string; attributes?: Record<string, unknown> } }
    const attrs = payload.data?.attributes ?? {}
    const cents = attrs.currently_entitled_amount_cents
    const paid = attrs.last_charge_status === 'Paid' && typeof cents === 'number' && !!payload.data?.id
    const gross = typeof cents === 'number' ? cents : 0
    let line: ReplayLine
    if (!paid) {
      line = { externalEventId: ev.externalEventId, cls: 'not_paid', tierId: null, offerId: null, grossAmountMinor: 0 }
    } else {
      const tierId = primaryEntitledTierId(payload)
      if (tierId) {
        const agg = tiers.get(tierId) ?? { paidEvents: 0, grossAmountMinor: 0 }
        agg.paidEvents += 1
        agg.grossAmountMinor += gross
        tiers.set(tierId, agg)
      }
      const offerId = tierId ? verifiedMap.get(tierId) ?? null : null
      const cls: ReplayClass = !tierId
        ? 'no_entitled_tier'
        : existingConversionIds.has(ev.externalEventId)
          ? 'already_converted'
          : offerId
            ? 'would_convert'
            : 'unmapped_tier'
      line = { externalEventId: ev.externalEventId, cls, tierId, offerId, grossAmountMinor: gross }
      if (cls === 'would_convert') recoverable += gross
      if (cls === 'unmapped_tier' || cls === 'no_entitled_tier') blocked += gross
    }
    counts[line.cls] += 1
    lines.push(line)
  }
  return {
    lines,
    counts,
    tiers: [...tiers.entries()]
      .map(([tierId, v]) => ({ tierId, mapped: verifiedMap.has(tierId), ...v }))
      .sort((a, b) => b.paidEvents - a.paidEvents),
    recoverableGrossMinor: recoverable,
    blockedGrossMinor: blocked,
  }
}

export interface ReplayWriter {
  insertConversion(input: PatreonConversionInput): Promise<{ ok: true } | { ok: false; error: string }>
}

export interface ReplayExecution {
  attempted: number
  written: number
  failed: { externalEventId: string; error: string }[]
}

export async function executePatreonReplay(
  plan: ReplayPlan,
  events: readonly StoredPatreonEvent[],
  writer: ReplayWriter,
): Promise<ReplayExecution> {
  const byId = new Map(events.map((e) => [e.externalEventId, e]))
  const out: ReplayExecution = { attempted: 0, written: 0, failed: [] }
  for (const line of plan.lines) {
    if (line.cls !== 'would_convert' || !line.offerId) continue
    const ev = byId.get(line.externalEventId)
    if (!ev) continue
    const attrs = ((ev.rawPayload as { data?: { attributes?: Record<string, unknown> } })?.data?.attributes ?? {})
    const email = typeof attrs.email === 'string' ? attrs.email : null
    out.attempted += 1
    const res = await writer.insertConversion({
      externalTransactionId: line.externalEventId,
      offerId: line.offerId,
      customerRefHash: email ? hashEmail(email) : null,
      currency: 'USD',
      grossAmountMinor: line.grossAmountMinor,
      occurredAt: typeof attrs.last_charge_date === 'string' ? attrs.last_charge_date : new Date(0).toISOString(),
    })
    if (res.ok) out.written += 1
    else out.failed.push({ externalEventId: line.externalEventId, error: res.error })
  }
  return out
}
