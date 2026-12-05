import { z } from 'zod'
import { demoUnavailable, isDemoMode, json } from '../lib/env'
import { auditLog, hasSupabaseConfig, serviceClient } from '../lib/supabase'
import { SupabasePatreonStore } from '../lib/patreon-store'
import { executePatreonReplay, planPatreonReplay, type ReplayWriter, type StoredPatreonEvent } from '../lib/patreon-replay'
import { defaultFinanceVerifier, isFinanceRole, type StaffVerifier } from '../lib/stripe/staffGate'

/**
 * patreon-replay — finance-only recovery of historical Patreon events.
 *
 *   GET  -> dry run: classification counts, tier-id histogram (so the
 *           owner can verify each tier against the live Patreon API),
 *           recoverable vs blocked gross. Writes nothing.
 *   POST {"execute": true, "humanApproved": true}
 *        -> writes conversions ONLY for events whose tier has a
 *           VERIFIED mapping in patreon_tier_offer_map. Idempotent.
 *
 * Reads fail closed: if any read fails the request fails; it never
 * replays from a partial picture.
 */
export interface ReplaySource {
  listPatreonEvents(): Promise<StoredPatreonEvent[]>
  loadVerifiedTierMap(): Promise<Map<string, string>>
  existingPatreonConversionIds(): Promise<Set<string>>
}

export interface PatreonReplayDeps {
  source: ReplaySource
  writer: ReplayWriter
  verifyStaff: StaffVerifier
}

const PAGE = 500

class SupabaseReplaySource implements ReplaySource {
  async listPatreonEvents(): Promise<StoredPatreonEvent[]> {
    const out: StoredPatreonEvent[] = []
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await serviceClient()
        .from('webhook_events')
        .select('external_event_id, event_type, raw_payload')
        .eq('source', 'patreon')
        .order('created_at', { ascending: true })
        .range(from, from + PAGE - 1)
      if (error) throw new Error(`webhook_events read failed: ${error.message}`)
      const rows = (data ?? []) as { external_event_id: string | null; event_type: string; raw_payload: unknown }[]
      for (const r of rows) {
        if (r.external_event_id) out.push({ externalEventId: r.external_event_id, eventType: r.event_type, rawPayload: r.raw_payload })
      }
      if (rows.length < PAGE) return out
    }
  }

  async loadVerifiedTierMap(): Promise<Map<string, string>> {
    const { data, error } = await serviceClient()
      .from('patreon_tier_offer_map')
      .select('patreon_tier_id, offer_id')
      .eq('verified', true)
    if (error) throw new Error(`patreon_tier_offer_map read failed (is migration 0009 applied?): ${error.message}`)
    return new Map(((data ?? []) as { patreon_tier_id: string; offer_id: string }[]).map((r) => [r.patreon_tier_id, r.offer_id]))
  }

  async existingPatreonConversionIds(): Promise<Set<string>> {
    const ids = new Set<string>()
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await serviceClient()
        .from('conversions')
        .select('external_transaction_id')
        .eq('source', 'patreon_membership')
        .range(from, from + PAGE - 1)
      if (error) throw new Error(`conversions read failed: ${error.message}`)
      const rows = (data ?? []) as { external_transaction_id: string }[]
      for (const r of rows) ids.add(r.external_transaction_id)
      if (rows.length < PAGE) return ids
    }
  }
}

const executeSchema = z.object({ execute: z.literal(true), humanApproved: z.literal(true) })

export default async (req: Request, deps?: PatreonReplayDeps) => {
  if (req.method !== 'GET' && req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405)
  if (!deps && (isDemoMode() || !hasSupabaseConfig())) return demoUnavailable('Patreon replay')
  const { source, writer, verifyStaff } = deps ?? {
    source: new SupabaseReplaySource(),
    writer: new SupabasePatreonStore(),
    verifyStaff: defaultFinanceVerifier,
  }

  const staff = await verifyStaff(req)
  if (!staff) return json({ ok: false, error: 'unauthorised' }, 401)
  if (!isFinanceRole(staff.role)) return json({ ok: false, error: 'forbidden_role' }, 403)

  let execute = false
  if (req.method === 'POST') {
    const parsed = executeSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return json({ ok: false, error: 'validation_failed', detail: 'POST requires {"execute":true,"humanApproved":true}' }, 400)
    execute = true
  }

  const [events, map, existing] = await Promise.all([
    source.listPatreonEvents(),
    source.loadVerifiedTierMap(),
    source.existingPatreonConversionIds(),
  ])
  const plan = planPatreonReplay(events, map, existing)
  const summary = {
    events: events.length,
    counts: plan.counts,
    tiers: plan.tiers,
    recoverableGrossMinor: plan.recoverableGrossMinor,
    blockedGrossMinor: plan.blockedGrossMinor,
    verifiedMappings: map.size,
  }
  if (!execute) return json({ ok: true, mode: 'dry_run', ...summary })

  const result = await executePatreonReplay(plan, events, writer)
  if (!deps) {
    await auditLog({
      actorId: staff.profileId,
      actorRole: staff.role,
      action: 'patreon_replay_execute',
      entityTable: 'conversions',
      reason: `${result.written}/${result.attempted} conversions written, ${result.failed.length} failed`,
    })
  }
  return json({ ok: result.failed.length === 0, mode: 'execute', ...summary, result }, result.failed.length === 0 ? 200 : 500)
}
