import { serviceClient } from './supabase'

/**
 * Verifies the caller's Supabase session token (Authorization: Bearer <access_token>)
 * and that their profile role is staff. Identity comes from the verified token,
 * never from the request body.
 */
const STAFF = new Set(['reviewer', 'finance', 'administrator', 'super_admin'])

export async function requireStaff(req: Request): Promise<{ id: string; role: string } | null> {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return null
  const db = serviceClient()
  const { data, error } = await db.auth.getUser(token)
  if (error || !data.user) return null
  const { data: profile } = await db.from('profiles').select('role').eq('id', data.user.id).single()
  const role = (profile as { role?: string } | null)?.role
  return role && STAFF.has(role) ? { id: data.user.id, role } : null
}
