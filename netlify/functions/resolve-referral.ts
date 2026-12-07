import type { Context } from '@netlify/functions'
import trackClick from './track-click'

/**
 * Backward-compatible alias. All referral validation and click recording
 * live in track-click so the two endpoints cannot drift apart.
 */
export default async (req: Request, context: Context) => trackClick(req, context)
