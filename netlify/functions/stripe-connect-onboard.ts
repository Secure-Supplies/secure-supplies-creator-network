import { z } from 'zod'
import { demoUnavailable, env, isDemoMode, json } from '../lib/env'
import { hasSupabaseConfig, auditLog } from '../lib/supabase'
import { stripeProviderFromEnv, type StripeProvider } from '../lib/stripe/provider'
import { SupabaseStripeStore, type StripeStore } from '../lib/stripe/store'
import {
  defaultIdentityResolver,
  isStaffRole,
  type IdentityResolver,
} from '../lib/stripe/staffGate'
import type { ConnectAccountRecord, StripeAccountState } from '../lib/stripe/types'

/**
 * stripe-connect-onboard — affiliate Stripe Connect Express
 * onboarding.
 *
 * Actions:
 *  - 'start': create (or reuse) the affiliate's Connect account and
 *    return a fresh account-onboarding link.
 *  - 'refresh': re-read the account state from Stripe and persist
 *    charges/payouts/details flags + derived status.
 *
 * Identity: the caller must present a Supabase auth token. An
 * affiliate may only onboard THEMSELVES (their affiliate profile is
 * resolved from the token's profile id); staff may act for any
 * affiliate by passing affiliateId. Identity never comes from the
 * body alone.
 */
const bodySchema = z.object({
  action: z.enum(['start', 'refresh']),
  affiliateId: z.string().uuid().optional(),
  countryCode: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .optional(),
})

export interface StripeConnectDeps {
  store: StripeStore
  provider: StripeProvider
  resolveIdentity: IdentityResolver
}

function defaultDeps(): StripeConnectDeps {
  return {
    store: new SupabaseStripeStore(),
    provider: stripeProviderFromEnv(isDemoMode()),
    resolveIdentity: defaultIdentityResolver,
  }
}

function statusFromState(state: StripeAccountState, current: ConnectAccountRecord['status']): ConnectAccountRecord['status'] {
  if (state.disabledReason) return 'disabled'
  if (state.payoutsEnabled && state.detailsSubmitted) return 'active'
  if (state.detailsSubmitted) return 'restricted'
  return current === 'onboarding' ? 'onboarding' : current
}

export default async (req: Request, deps?: StripeConnectDeps) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405)
  if (!deps && (isDemoMode() || !hasSupabaseConfig())) {
    return demoUnavailable('Stripe Connect onboarding')
  }
  const { store, provider, resolveIdentity } = deps ?? defaultDeps()

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return json({ ok: false, error: 'validation_failed' }, 400)
  const body = parsed.data

  const identity = await resolveIdentity(req)
  if (!identity) return json({ ok: false, error: 'unauthorised' }, 401)

  let affiliateId = body.affiliateId
  if (isStaffRole(identity.role)) {
    if (!affiliateId) return json({ ok: false, error: 'affiliate_id_required' }, 400)
  } else {
    const own = await store.findAffiliateByProfileId(identity.profileId)
    if (!own) return json({ ok: false, error: 'affiliate_not_found' }, 404)
    if (affiliateId && affiliateId !== own.id) {
      return json({ ok: false, error: 'forbidden' }, 403)
    }
    affiliateId = own.id
  }

  const baseUrl = env('APP_BASE_URL') ?? new URL(req.url).origin

  if (body.action === 'start') {
    let account = await store.getConnectAccountByAffiliate(affiliateId)
    if (!account) {
      const created = await provider.createConnectAccount({
        affiliateId,
        countryCode: body.countryCode,
      })
      account = await store.upsertConnectAccount({
        affiliateId,
        tenantId: null,
        stripeAccountId: created.accountId,
        status: 'onboarding',
        chargesEnabled: false,
        payoutsEnabled: false,
        detailsSubmitted: false,
      })
    }
    const link = await provider.createAccountLink({
      accountId: account.stripeAccountId,
      refreshUrl: `${baseUrl}/affiliate/payouts?connect=refresh`,
      returnUrl: `${baseUrl}/affiliate/payouts?connect=returned`,
    })
    if (!deps) {
      await auditLog({
        actorId: identity.profileId,
        actorRole: identity.role,
        action: 'stripe_connect_onboarding_started',
        entityTable: 'stripe_connect_accounts',
        entityId: account.id,
      })
    }
    return json({
      ok: true,
      accountId: account.stripeAccountId,
      status: account.status,
      onboardingUrl: link.url,
      expiresAt: link.expiresAt,
    })
  }

  // action === 'refresh'
  const account = await store.getConnectAccountByAffiliate(affiliateId)
  if (!account) return json({ ok: false, error: 'connect_account_not_found' }, 404)
  const state = await provider.retrieveAccount(account.stripeAccountId)
  const updated = await store.upsertConnectAccount({
    affiliateId,
    tenantId: account.tenantId,
    stripeAccountId: account.stripeAccountId,
    status: statusFromState(state, account.status),
    chargesEnabled: state.chargesEnabled,
    payoutsEnabled: state.payoutsEnabled,
    detailsSubmitted: state.detailsSubmitted,
  })
  return json({
    ok: true,
    accountId: updated.stripeAccountId,
    status: updated.status,
    chargesEnabled: updated.chargesEnabled,
    payoutsEnabled: updated.payoutsEnabled,
    detailsSubmitted: updated.detailsSubmitted,
  })
}
