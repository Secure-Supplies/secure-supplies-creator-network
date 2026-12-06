/**
 * Staff gate for Stripe functions.
 *
 * Identity comes ONLY from a verified Supabase auth token — never
 * from an id in the request body — and the caller's profiles.role
 * must be staff (migration 0003: reviewer, finance, administrator,
 * super_admin).
 *
 * TWO DIFFERENT GATES — do not confuse them:
 *  - defaultStaffVerifier: any staff role, including 'reviewer'.
 *    Sufficient for read/act-for-affiliate operations such as
 *    Connect onboarding. NEVER sufficient for money movement.
 *  - defaultFinanceVerifier: finance / administrator / super_admin
 *    only (FINANCE_ROLES, shared with netlify/lib/staffAuth.ts).
 *    This is the ONLY gate that may authorise a payout run. A
 *    reviewer must never be able to execute a transfer.
 *
 * A client-supplied flag such as humanApproved is an explicit
 * operator confirmation, not authorisation: authorisation is the
 * verified finance identity, recorded server-side in the audit log.
 * The verifier is injectable so handlers can be tested without a
 * live Supabase project; handlers ALSO check the returned role
 * against FINANCE_ROLES (defence in depth) so a misconfigured
 * verifier cannot authorise a reviewer.
 */
import { requireRole, FINANCE_ROLES } from '../staffAuth'
import { serviceClient } from '../supabase'

export { FINANCE_ROLES }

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

export function isFinanceRole(role: string | null | undefined): boolean {
  return typeof role === 'string' && (FINANCE_ROLES as readonly string[]).includes(role)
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

/** Finance-gated verifier for money movement. Reviewers are refused. */
export const defaultFinanceVerifier: StaffVerifier = async (req) => {
  const staff = await requireRole(req, FINANCE_ROLES)
  if (!staff) return null
  return { profileId: staff.id, role: staff.role }
}
