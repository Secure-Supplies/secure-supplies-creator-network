import { z } from 'zod'
import { isDemoMode, json, demoUnavailable, rateLimit } from '../lib/env'
import { hasSupabaseConfig, serviceClient, auditLog } from '../lib/supabase'
import { requireStaff } from '../lib/staffAuth'
import { buildConnectors } from '../lib/social/connectors.ts'
import type { DirectPlatform } from '../lib/social/types.ts'

/**
 * social-inbox-reply — two actions on one inbox item:
 *  - action 'draft': save a proposed reply (e.g. written by an AI agent). Sends nothing.
 *  - action 'send' : a signed-in staff member approves and sends the saved draft
 *                    (humanApproved: true required). Threaded on the platform.
 *  - action 'dismiss': close without replying.
 */
const bodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('draft'), inboxId: z.string().uuid(), text: z.string().min(1).max(4096), draftedBy: z.string().max(80).optional() }),
  z.object({ action: z.literal('send'), inboxId: z.string().uuid(), humanApproved: z.literal(true) }),
  z.object({ action: z.literal('dismiss'), inboxId: z.string().uuid() }),
])

interface InboxRow {
  id: string
  platform: DirectPlatform
  remote_id: string
  remote_ref: Record<string, unknown>
  status: string
  reply_text: string | null
}

export default async (req: Request) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405)
  if (isDemoMode() || !hasSupabaseConfig()) return demoUnavailable('Social inbox replies')
  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return json({ ok: false, error: 'validation_failed_or_missing_human_approval', issues: parsed.error.issues }, 400)
  const staff = await requireStaff(req)
  if (!staff) return json({ ok: false, error: 'unauthorised' }, 401)

  const b = parsed.data
  const db = serviceClient()
  const { data: row } = await db.from('social_inbox').select('*').eq('id', b.inboxId).single()
  const item = row as InboxRow | null
  if (!item) return json({ ok: false, error: 'not_found' }, 404)

  if (b.action === 'dismiss') {
    await db.from('social_inbox').update({ status: 'dismissed' }).eq('id', item.id)
    await auditLog({ actorId: staff.id, actorRole: staff.role, action: 'social_inbox_dismiss', entityTable: 'social_inbox', entityId: item.id })
    return json({ ok: true, status: 'dismissed' })
  }

  const connector = buildConnectors(process.env)[item.platform]
  if (!connector) return json({ ok: false, error: `${item.platform}_not_configured` }, 501)

  if (b.action === 'draft') {
    if (!['open', 'reply_drafted'].includes(item.status)) return json({ ok: false, error: `item_is_${item.status}` }, 409)
    if (b.text.length > connector.maxLength) return json({ ok: false, error: `text_exceeds_limit_${connector.maxLength}` }, 400)
    await db
      .from('social_inbox')
      .update({ status: 'reply_drafted', reply_text: b.text, reply_drafted_by: b.draftedBy ?? `staff:${staff.id}` })
      .eq('id', item.id)
    await auditLog({ actorId: staff.id, actorRole: staff.role, action: 'social_reply_draft', entityTable: 'social_inbox', entityId: item.id, after: { draftedBy: b.draftedBy } })
    return json({ ok: true, status: 'reply_drafted' })
  }

  // send
  if (item.status !== 'reply_drafted' || !item.reply_text) return json({ ok: false, error: 'no_drafted_reply' }, 409)
  if (!rateLimit(`social-reply:${staff.id}`, 20)) return json({ ok: false, error: 'rate_limited' }, 429)
  // Atomically claim the item so a double click / two staff members cannot send twice.
  const { data: claimed } = await db
    .from('social_inbox')
    .update({ status: 'sending' })
    .eq('id', item.id)
    .eq('status', 'reply_drafted')
    .select('id')
  if (!claimed?.length) return json({ ok: false, error: 'already_sending_or_sent' }, 409)
  try {
    const r = await connector.reply({ remoteId: item.remote_id, remoteRef: item.remote_ref }, item.reply_text)
    await db
      .from('social_inbox')
      .update({ status: 'replied', reply_approved_by: staff.id, reply_remote_id: r.remoteId, replied_at: new Date().toISOString() })
      .eq('id', item.id)
    await auditLog({ actorId: staff.id, actorRole: staff.role, action: 'social_reply_send', entityTable: 'social_inbox', entityId: item.id, after: { remoteId: r.remoteId } })
    return json({ ok: true, status: 'replied', remoteId: r.remoteId })
  } catch (e) {
    await db.from('social_inbox').update({ status: 'reply_drafted' }).eq('id', item.id) // release claim
    return json({ ok: false, error: e instanceof Error ? e.message : 'reply_failed' }, 502)
  }
}
