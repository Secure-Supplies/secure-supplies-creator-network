import { z } from 'zod'
import { isDemoMode, json, rateLimit } from '../lib/env'
import { hasSupabaseConfig, serviceClient, auditLog } from '../lib/supabase'
import { requireStaff } from '../lib/staffAuth'
import { buildConnectors, DIRECT_PLATFORMS } from '../lib/social/connectors.ts'
import type { DirectPlatform } from '../lib/social/types.ts'

/**
 * publish-direct — post to Bluesky / Telegram through their official APIs.
 * Staff-only (verified Supabase token). Requires humanApproved: true — an AI agent
 * may prepare the text, but a signed-in human must press publish.
 */
const bodySchema = z.object({
  platform: z.enum(DIRECT_PLATFORMS),
  text: z.string().min(1).max(4096),
  humanApproved: z.literal(true),
  draftedBy: z.string().max(80).optional(), // e.g. 'agent:muse' — recorded for the audit trail
})

export default async (req: Request) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405)
  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return json({ ok: false, error: 'validation_failed_or_missing_human_approval', issues: parsed.error.issues }, 400)
  }
  const b: { platform: DirectPlatform; text: string; draftedBy?: string } = parsed.data
  const connector = buildConnectors(process.env)[b.platform]
  if (isDemoMode() || !hasSupabaseConfig() || !connector) {
    return json({
      ok: true,
      demo_mode: true,
      mode: 'mvp_manual',
      message: `Direct publishing to ${b.platform} is not configured. Copy the text and post it natively, then record the live URL.`,
    })
  }

  const staff = await requireStaff(req)
  if (!staff) return json({ ok: false, error: 'unauthorised' }, 401)
  if (!rateLimit(`publish-direct:${staff.id}`, 10)) return json({ ok: false, error: 'rate_limited' }, 429)
  if (b.text.length > connector.maxLength) {
    return json({ ok: false, error: `text_exceeds_${b.platform}_limit_${connector.maxLength}` }, 400)
  }

  const db = serviceClient()
  try {
    const r = await connector.publish(b.text)
    const { data } = await db
      .from('social_posts')
      .insert({
        platform: b.platform,
        text: b.text,
        status: 'published',
        drafted_by: b.draftedBy ?? null,
        approved_by: staff.id,
        remote_id: r.remoteId,
        remote_ref: r.remoteRef,
        published_at: new Date().toISOString(),
      })
      .select('id')
      .single()
    await auditLog({
      actorId: staff.id,
      actorRole: staff.role,
      action: 'social_publish_direct',
      entityTable: 'social_posts',
      entityId: (data as { id?: string } | null)?.id,
      after: { platform: b.platform, remoteId: r.remoteId, draftedBy: b.draftedBy },
    })
    return json({ ok: true, platform: b.platform, remoteId: r.remoteId })
  } catch (e) {
    const message = e instanceof Error ? e.message : 'publish_failed'
    await db.from('social_posts').insert({
      platform: b.platform,
      text: b.text,
      status: 'failed',
      drafted_by: b.draftedBy ?? null,
      approved_by: staff.id,
      error: message,
    })
    await auditLog({ actorId: staff.id, actorRole: staff.role, action: 'social_publish_failed', entityTable: 'social_posts', reason: message })
    return json({ ok: false, error: message }, 502)
  }
}
