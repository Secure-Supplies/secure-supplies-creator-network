import { requireRole, ADMIN_ROLES } from '../lib/staffAuth'
import { env, isDemoMode, isFeatureEnabled, json, demoUnavailable } from '../lib/env'
import {
  createPatreonMemberSnapshotId,
  fetchCampaignMembers,
  fetchCreatorCampaignId,
  sanitizePatreonMemberSnapshot,
} from '../lib/patreon'
import { hasSupabaseConfig, serviceClient, auditLog } from '../lib/supabase'

/**
 * patreon-sync-members — records privacy-minimized Patreon membership snapshots:
 * patron status, charge status, last charge date, entitled amount and tier IDs.
 * Run daily via scheduled-member-sync, or manually by an administrator.
 */
export default async (req: Request) => {
  const staff = await requireRole(req, ADMIN_ROLES)
  if (!staff) return json({ ok: false, error: 'unauthorised' }, 401)
  return run()
}

/** Called directly by the scheduler; not reachable over HTTP on its own. */
export const run = async () => {
  if (!isFeatureEnabled('PATREON_MEMBER_SYNC_ENABLED')) {
    return json({ ok: true, disabled: true, reason: 'patreon_member_sync_not_enabled' })
  }
  if (isDemoMode() || !hasSupabaseConfig()) return demoUnavailable('Patreon member sync')

  const accessToken = env('PATREON_CREATOR_ACCESS_TOKEN')
  if (!accessToken) {
    return json({ ok: false, error: 'missing_patreon_creator_token' }, 500)
  }

  const configuredCampaignId = env('PATREON_CAMPAIGN_ID')?.trim()
  let campaignId: string
  try {
    campaignId = await fetchCreatorCampaignId(accessToken, configuredCampaignId)
  } catch {
    await auditLog({
      action: 'patreon_campaign_discovery_failed',
      entityTable: 'system_settings',
      reason: 'Creator campaign lookup did not resolve exactly one campaign.',
    })
    return json({ ok: false, error: 'patreon_campaign_discovery_failed' }, 503)
  }

  let cursor: string | undefined
  let synced = 0
  const db = serviceClient()
  do {
    const page = await fetchCampaignMembers(accessToken, campaignId, cursor)
    for (const member of page.data) {
      if (!member?.id) throw new Error('Patreon member response omitted its ID')

      const { error } = await db.from('webhook_events').upsert(
        {
          source: 'patreon',
          event_type: 'sync:member_snapshot',
          external_event_id: createPatreonMemberSnapshotId(member),
          // This is an authenticated API pull, not a signed inbound webhook.
          signature_verified: false,
          raw_payload: sanitizePatreonMemberSnapshot(member),
          processed_at: new Date().toISOString(),
        },
        { onConflict: 'source,external_event_id', ignoreDuplicates: true },
      )
      if (error) {
        await auditLog({
          action: 'patreon_member_snapshot_persist_failed',
          entityTable: 'webhook_events',
          reason: 'A membership snapshot could not be persisted.',
        })
        return json({ ok: false, error: 'patreon_member_snapshot_persist_failed' }, 500)
      }
      synced += 1
    }
    cursor = page.meta?.pagination?.cursors?.next
  } while (cursor)

  const { error: settingsError } = await db.from('system_settings').upsert(
    { key: 'patreon_last_member_sync', value: { at: new Date().toISOString(), synced } },
    { onConflict: 'key' },
  )
  if (settingsError) {
    return json({ ok: false, error: 'patreon_sync_marker_persist_failed' }, 500)
  }

  const campaignIdSource = configuredCampaignId ? 'environment' : 'creator_api'
  await auditLog({
    action: 'patreon_member_sync',
    entityTable: 'webhook_events',
    reason: `${synced} privacy-minimized member snapshots; campaign ID source: ${campaignIdSource}`,
  })
  return json({ ok: true, synced, campaign_id_source: campaignIdSource })
}
