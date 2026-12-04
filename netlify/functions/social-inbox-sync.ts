import { z } from 'zod'
import { isDemoMode, json, demoUnavailable } from '../lib/env'
import { hasSupabaseConfig, serviceClient, auditLog } from '../lib/supabase'
import { requireStaff } from '../lib/staffAuth'
import { buildConnectors, DIRECT_PLATFORMS } from '../lib/social/connectors.ts'
import type { DirectPlatform } from '../lib/social/types.ts'

/**
 * social-inbox-sync — pull replies / mentions / discussion messages into social_inbox.
 * Read-only towards the platforms. Staff-only. Duplicate items are ignored.
 */
const bodySchema = z.object({ platform: z.enum(DIRECT_PLATFORMS) })

export default async (req: Request) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405)
  if (isDemoMode() || !hasSupabaseConfig()) return demoUnavailable('Social inbox sync')
  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return json({ ok: false, error: 'validation_failed' }, 400)
  const staff = await requireStaff(req)
  if (!staff) return json({ ok: false, error: 'unauthorised' }, 401)

  const platform: DirectPlatform = parsed.data.platform
  const connector = buildConnectors(process.env)[platform]
  if (!connector) return json({ ok: false, error: `${platform}_not_configured` }, 501)

  const db = serviceClient()
  const { data: state } = await db.from('social_sync_state').select('cursor').eq('platform', platform).maybeSingle()
  try {
    const { items, cursor } = await connector.fetchInbox((state as { cursor?: string } | null)?.cursor ?? null)
    let added = 0
    if (items.length) {
      const { data, error } = await db
        .from('social_inbox')
        .upsert(
          items.map((i) => ({
            platform,
            remote_id: i.remoteId,
            remote_ref: i.remoteRef,
            author: i.author,
            text: i.text,
            received_at: i.receivedAt,
          })),
          { onConflict: 'platform,remote_id', ignoreDuplicates: true },
        )
        .select('id')
      if (error) return json({ ok: false, error: error.message }, 500)
      added = data?.length ?? 0
    }
    await db.from('social_sync_state').upsert({ platform, cursor, synced_at: new Date().toISOString() })
    await auditLog({ actorId: staff.id, actorRole: staff.role, action: 'social_inbox_sync', entityTable: 'social_inbox', after: { platform, added } })
    return json({ ok: true, platform, added })
  } catch (e) {
    return json({ ok: false, error: e instanceof Error ? e.message : 'sync_failed' }, 502)
  }
}
