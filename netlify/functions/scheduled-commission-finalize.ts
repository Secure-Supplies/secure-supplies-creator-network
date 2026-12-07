/**
 * scheduled-commission-finalize — daily commission lifecycle advancement.
 * Schedule configured in netlify.toml (`@daily`).
 */
import { isAuthorizedScheduledJob, json } from '../lib/env'
import { run as finalize } from './finalize-commissions'

export default async (event: { headers?: Record<string, string | undefined> }) => {
  if (!isAuthorizedScheduledJob(event)) return json({ ok: false, error: 'unauthorized' }, 401)
  const res = await finalize()
  console.log('scheduled-commission-finalize completed with status', res.status)
  return new Response(null, { status: 200 })
}
