/**
 * scheduled-member-sync — daily Patreon member reconciliation.
 * Scheduled responses must preserve non-2xx status so failed syncs are visible.
 */
import { isAuthorizedScheduledJob, json } from '../lib/env'
import { run as syncMembers } from './patreon-sync-members'

export default async (event: { headers?: Record<string, string | undefined> }) => {
  if (!isAuthorizedScheduledJob(event)) return json({ ok: false, error: 'unauthorized' }, 401)
  const res = await syncMembers()
  if (!res.ok) {
    console.error('scheduled-member-sync failed with status', res.status)
    return new Response(null, { status: res.status })
  }
  console.log('scheduled-member-sync completed')
  return new Response(null, { status: 200 })
}
