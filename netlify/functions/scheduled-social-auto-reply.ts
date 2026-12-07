import { json, isDemoMode, isAuthorizedScheduledJob } from '../lib/env'
import { auditLog, hasSupabaseConfig, serviceClient } from '../lib/supabase'
import { buildConnectors, DIRECT_PLATFORMS } from '../lib/social/connectors.ts'
import { buildAutoReply } from '../lib/social/auto-reply.ts'
import type { DirectPlatform } from '../lib/social/types.ts'

/**
 * Scheduled social inbox worker.
 *
 * Disabled unless SOCIAL_AUTOREPLY_ENABLED=true AND an explicit
 * SOCIAL_AUTOREPLY_PLATFORMS allowlist is configured. Uses official
 * connector APIs only. Replies are fixed, non-binding templates.
 */
export default async (event: { headers?: Record<string, string | undefined> }) => {
  if (!isAuthorizedScheduledJob(event)) return json({ ok: false, error: 'unauthorized' }, 401)
  if (process.env.SOCIAL_AUTOREPLY_ENABLED !== 'true') {
    return json({ ok: true, disabled: true, reason: 'social_autoreply_not_enabled' })
  }
  if (isDemoMode() || !hasSupabaseConfig()) {
    return json({ ok: false, error: 'social_autoreply_requires_live_supabase' }, 503)
  }

  const allowed = new Set(
    (process.env.SOCIAL_AUTOREPLY_PLATFORMS ?? '')
      .split(',')
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean),
  )
  const platforms = DIRECT_PLATFORMS.filter((platform) => allowed.has(platform))
  if (!platforms.length) {
    return json({ ok: true, disabled: true, reason: 'no_platform_allowlist' })
  }

  const connectors = buildConnectors(process.env)
  const db = serviceClient()
  const result: Record<string, { synced: number; sent: number; skipped: number; failed: number }> = {}

  for (const platform of platforms as readonly DirectPlatform[]) {
    const counts = (result[platform] = { synced: 0, sent: 0, skipped: 0, failed: 0 })
    const connector = connectors[platform]
    if (!connector) {
      counts.skipped += 1
      continue
    }

    try {
      const { data: state, error: stateError } = await db
        .from('social_sync_state')
        .select('cursor')
        .eq('platform', platform)
        .maybeSingle()
      // A failed cursor read must stop this platform's run; never silently
      // restart ingestion from the beginning on an uncertain sync state.
      if (stateError) throw stateError

      const { items, cursor } = await connector.fetchInbox(
        (state as { cursor?: string | null } | null)?.cursor ?? null,
      )

      if (items.length) {
        const { error } = await db.from('social_inbox').upsert(
          items.map((item) => ({
            platform,
            remote_id: item.remoteId,
            remote_ref: item.remoteRef,
            author: item.author,
            text: item.text,
            received_at: item.receivedAt,
          })),
          { onConflict: 'platform,remote_id', ignoreDuplicates: true },
        )
        if (error) throw error
        counts.synced = items.length
      }

      const { error: cursorError } = await db
        .from('social_sync_state')
        .upsert({ platform, cursor, synced_at: new Date().toISOString() })
      if (cursorError) throw cursorError

      // Process both newly ingested and previously failed open rows.
      const { data: pending, error: pendingError } = await db
        .from('social_inbox')
        .select('id,remote_id,remote_ref,author,text')
        .eq('platform', platform)
        .eq('status', 'open')
        .order('received_at', { ascending: true })
        .limit(50)
      if (pendingError) throw pendingError

      for (const row of pending ?? []) {
        const reply = buildAutoReply(row.text)
        if (!reply || !row.author) {
          counts.skipped += 1
          continue
        }

        const cooldownSince = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
        const { data: recent, error: cooldownError } = await db
          .from('social_inbox')
          .select('id')
          .eq('platform', platform)
          .eq('author', row.author)
          .eq('status', 'replied')
          .gte('replied_at', cooldownSince)
          .limit(1)
        // Fail closed: if the cooldown lookup fails, do not send an automated reply.
        if (cooldownError) throw cooldownError
        if (recent?.length) {
          counts.skipped += 1
          continue
        }

        // Compare-and-set claim prevents concurrent workers/staff from double-sending.
        const { data: claimed, error: claimError } = await db
          .from('social_inbox')
          .update({
            status: 'sending',
            reply_text: reply.text,
            reply_drafted_by: 'system:auto-reply',
          })
          .eq('id', row.id)
          .eq('status', 'open')
          .select('id')
        if (claimError) throw claimError
        if (!claimed?.length) {
          counts.skipped += 1
          continue
        }

        try {
          const sent = await connector.reply(
            { remoteId: row.remote_id, remoteRef: row.remote_ref ?? {} },
            reply.text,
          )
          const { error: updateError } = await db
            .from('social_inbox')
            .update({
              status: 'replied',
              reply_remote_id: sent.remoteId,
              replied_at: new Date().toISOString(),
              // No staff approval is represented: this is a system reply.
              reply_approved_by: null,
            })
            .eq('id', row.id)
            .eq('status', 'sending')
          if (updateError) throw updateError
          await auditLog({
            actorRole: 'system',
            action: 'social_auto_reply_sent',
            entityTable: 'social_inbox',
            entityId: row.id,
            after: { platform, kind: reply.kind, templateOnly: true },
          })
          counts.sent += 1
        } catch (error) {
          // Do not auto-retry an ambiguous platform send: preserve the draft for staff review.
          await db
            .from('social_inbox')
            .update({ status: 'reply_drafted', reply_drafted_by: 'system:auto-reply-review' })
            .eq('id', row.id)
            .eq('status', 'sending')
          await auditLog({
            actorRole: 'system',
            action: 'social_auto_reply_needs_review',
            entityTable: 'social_inbox',
            entityId: row.id,
            reason: error instanceof Error ? error.message : 'auto_reply_failed',
          })
          counts.failed += 1
        }
      }
    } catch (error) {
      counts.failed += 1
      await auditLog({
        actorRole: 'system',
        action: 'social_auto_reply_worker_failed',
        entityTable: 'social_sync_state',
        reason: error instanceof Error ? error.message : 'worker_failed',
        after: { platform },
      })
    }
  }

  return json({ ok: true, platforms: result })
}
