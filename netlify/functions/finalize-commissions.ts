import { requireRole, FINANCE_ROLES } from '../lib/staffAuth'
import { isDemoMode, isFeatureEnabled, json, demoUnavailable } from '../lib/env'
import { hasSupabaseConfig, serviceClient, auditLog } from '../lib/supabase'

/**
 * finalize-commissions — moves commissions through the lifecycle:
 *   estimated → attributed → pending_payment → held → approved → payable
 * Hold periods: 30–45 days standard web, up to 90 days for iOS-related
 * transactions. Runs daily via scheduled-commission-finalize.
 *
 * Auth note: the HTTP default export is finance-gated (requireRole,
 * FINANCE_ROLES). The scheduler calls the exported run() directly —
 * scheduled-commission-finalize (Netlify cron) has no staff token, so the
 * cron path bypasses HTTP auth by construction, never by a body-supplied
 * identity. The audit entry is recorded as actor 'system'.
 */
export default async (req: Request) => {
  const staff = await requireRole(req, FINANCE_ROLES)
  if (!staff) return json({ ok: false, error: 'unauthorised' }, 401)
  return run()
}

/** Called directly by the scheduler; not reachable over HTTP on its own. */
export const run = async () => {
  if (!isFeatureEnabled('COMMISSION_FINALIZATION_ENABLED')) {
    return json({ ok: true, disabled: true, reason: 'commission_finalization_not_enabled' })
  }
  if (isDemoMode() || !hasSupabaseConfig()) return demoUnavailable('Commission finalization')
  const db = serviceClient()
  const now = new Date().toISOString()

  const { data: released, error } = await db
    .from('commission_entries')
    .update({ status: 'payable' })
    .eq('status', 'held')
    .lte('hold_release_at', now)
    .select('id')
  if (error) return json({ ok: false, error: error.message }, 500)

  await auditLog({
    action: 'finalize_commissions',
    entityTable: 'commission_entries',
    reason: `${released?.length ?? 0} entries released to payable`,
  })
  return json({ ok: true, released: released?.length ?? 0 })
}
