/**
 * Staff gate for Stripe auto-pay functions.
 *
 * Mirrors the requireStaff contract established by the Agentic
 * Growth Network step-1 work (netlify/lib/staffAuth.ts on
 * feature/agn-social-inbox): identity comes ONLY from a verified
 * Supabase auth token — never from an id in the request body — and
 * the caller's profiles.role must be staff (migration 0003:
 * reviewer, finance, administrator, super_admin).
 *
 * A local implementation lives here because staffAuth.ts does not
 * exist on this branch yet; when the branches merge, this gate
 * should be replaced by the shared one. The verifier is injectable
 * so handlers can be tested without a live Supabase project.
 */
import { serviceClient } from '../supabase'

export interface StaffContext {
  profileId: string
  role: string
}

export type StaffVerifier = (req: Request) => Promise<StaffContext | null>
export type IdentityResolver = (req: Request) => Promise<{ profileId: string; role: string } | null>

const STAFF_ROLES = new Set(['reviewer', 'finance', 'administrator', 'super_admin'])

export function isStaffRole(role: string | null | undefined): boolean {
  return typeof role === 'string' && STAFF_ROLES.has(role)
}

async function resolveIdentity(req: Request): Promise<{ profileId: string; role: string } | null> {
  const header = req.headers.get('authorization')
  const token = header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : null
  if (!token) return null
  const db = serviceClient()
  const { data: userData, error } = await db.auth.getUser(token)
  if (error || !userData.user) return null
  const { data: profile } = await db
    .from('profiles')
    .select('id, role')
    .eq('id', userData.user.id)
    .maybeSingle()
  if (!profile) return null
  return { profileId: profile.id as string, role: profile.role as string }
}

export const defaultIdentityResolver: IdentityResolver = resolveIdentity

export const defaultStaffVerifier: StaffVerifier = async (req) => {
  const identity = await resolveIdentity(req)
  if (!identity || !isStaffRole(identity.role)) return null
  return identity
}
