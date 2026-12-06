import { serviceClient } from './supabase'

/**
 * Verifies the caller's Supabase session token (Authorization: Bearer <access_token>)
 * and that their profile role is staff. Identity comes from the verified token,
 * never from the request body.
 */
export const STAFF_ROLES = ['reviewer', 'finance', 'administrator', 'super_admin']
export const FINANCE_ROLES = ['finance', 'administrator', 'super_admin']
export const ADMIN_ROLES = ['administrator', 'super_admin']
export const SIGNED_IN_ROLES = ['creator', ...STAFF_ROLES]

/**
 * Verifies the caller's Supabase session token and that their profile role
 * is one of `roles`. Returns the verified identity, or null when refused.
 */
export async function requireRole(
  req: Request,
  roles: readonly string[],
): Promise<{ id: string; role: string } | null> {
  const allowed = new Set(roles)
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return null
  const db = serviceClient()
  const { data, error } = await db.auth.getUser(token)
  if (error || !data.user) return null
  const { data: profile } = await db.from('profiles').select('role').eq('id', data.user.id).single()
  const role = (profile as { role?: string } | null)?.role
  return role && allowed.has(role) ? { id: data.user.id, role } : null
}

export async function requireStaff(req: Request): Promise<{ id: string; role: string } | null> {
  return requireRole(req, STAFF_ROLES)
}
