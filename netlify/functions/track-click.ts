import type { Context } from '@netlify/functions'
import { randomUUID, createHmac } from 'node:crypto'
import { demoUnavailable, isDemoMode, json, rateLimit, requireEnv } from '../lib/env'
import { hasSupabaseConfig, serviceClient } from '../lib/supabase'
import {
  buildReferralClickMetadata,
  isEligibleAffiliateStatus,
  normalizeHttpsDestination,
} from '../lib/referral-click'

/**
 * track-click — validates an owner-approved referral link, records a
 * privacy-minimised click, and returns the verified destination.
 *
 * The client redirects only after this endpoint confirms that the click was
 * recorded. A click is not a sale, conversion, commission or payout.
 */
export default async (req: Request, context: Context) => {
  if (req.method !== 'GET') return json({ ok: false, error: 'method_not_allowed' }, 405)

  if (isDemoMode() || !hasSupabaseConfig()) {
    return demoUnavailable('Referral tracking')
  }

  const url = new URL(req.url)
  const partner = url.searchParams.get('partner') ?? ''
  const referralSlug = url.searchParams.get('offer') ?? ''

  if (!/^[A-Z0-9]{4,12}$/.test(partner) || !/^[a-z0-9-]{2,64}$/.test(referralSlug)) {
    return json({ ok: false, error: 'invalid_partner_or_referral' }, 400)
  }
  if (!rateLimit(`click:${context.ip ?? 'unknown'}`, 120)) {
    return json({ ok: false, error: 'rate_limited' }, 429)
  }

  const db = serviceClient()

  const { data: affiliate, error: affiliateError } = await db
    .from('affiliate_profiles')
    .select('id, status')
    .eq('partner_code', partner)
    .maybeSingle()

  if (affiliateError) return json({ ok: false, error: 'affiliate_lookup_failed' }, 503)
  if (!affiliate || !isEligibleAffiliateStatus(affiliate.status)) {
    return json({ ok: false, error: 'affiliate_not_eligible' }, 404)
  }

  // The URL slug is a referral-link slug, not an offer slug. Match it to the
  // partner first so another affiliate's link can never be selected.
  const { data: link, error: linkError } = await db
    .from('referral_links')
    .select('id, affiliate_id, campaign_id, offer_id, destination_url')
    .eq('affiliate_id', affiliate.id)
    .eq('slug', referralSlug)
    .eq('is_active', true)
    .maybeSingle()

  if (linkError) return json({ ok: false, error: 'referral_link_lookup_failed' }, 503)
  if (!link) return json({ ok: false, error: 'active_referral_link_not_found' }, 404)

  const { data: offer, error: offerError } = await db
    .from('offers')
    .select('id')
    .eq('id', link.offer_id)
    .eq('is_active', true)
    .maybeSingle()

  if (offerError) return json({ ok: false, error: 'offer_lookup_failed' }, 503)
  if (!offer) return json({ ok: false, error: 'offer_not_active' }, 404)

  if (link.campaign_id) {
    const { data: campaign, error: campaignError } = await db
      .from('campaigns')
      .select('id, offer_id, is_active, starts_at, ends_at')
      .eq('id', link.campaign_id)
      .maybeSingle()

    if (campaignError) return json({ ok: false, error: 'campaign_lookup_failed' }, 503)
    if (!campaign || !campaign.is_active || campaign.offer_id !== offer.id) {
      return json({ ok: false, error: 'campaign_not_active' }, 404)
    }

    const now = Date.now()
    if (campaign.starts_at && Date.parse(campaign.starts_at) > now) {
      return json({ ok: false, error: 'campaign_not_started' }, 404)
    }
    if (campaign.ends_at && Date.parse(campaign.ends_at) < now) {
      return json({ ok: false, error: 'campaign_ended' }, 404)
    }
  }

  const destinationUrl = normalizeHttpsDestination(link.destination_url)
  if (!destinationUrl) return json({ ok: false, error: 'invalid_referral_destination' }, 422)

  const { data: discountCode, error: discountError } = await db
    .from('discount_codes')
    .select('code')
    .eq('affiliate_id', affiliate.id)
    .eq('offer_id', offer.id)
    .eq('is_active', true)
    .maybeSingle()

  if (discountError) return json({ ok: false, error: 'discount_code_lookup_failed' }, 503)

  const clickId = randomUUID()
  const signature = createHmac('sha256', requireEnv('TOKEN_ENCRYPTION_KEY'))
    .update(clickId)
    .digest('hex')
    .slice(0, 24)
  const signedClickId = `${clickId}.${signature}`

  const metadata = buildReferralClickMetadata(url, req.headers)
  const cookieHeader = req.headers.get('cookie') ?? ''
  const existingVisitor = /ss_vid=([a-f0-9-]+)/.exec(cookieHeader)?.[1]
  const visitorId = metadata.isSuspectedBot ? null : (existingVisitor ?? randomUUID())

  const { error: clickError } = await db.from('click_events').insert({
    click_id: signedClickId,
    referral_link_id: link.id,
    affiliate_id: affiliate.id,
    campaign_id: link.campaign_id,
    offer_id: offer.id,
    utm: metadata.utm,
    landing_page: metadata.landingPage,
    referrer: metadata.referrerOrigin,
    visitor_id: visitorId,
    user_agent_class: metadata.userAgentClass,
    is_suspected_bot: metadata.isSuspectedBot,
  })

  if (clickError) return json({ ok: false, error: 'click_recording_failed' }, 503)

  const headers = new Headers({
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  if (!metadata.isSuspectedBot && visitorId) {
    const thirtyDays = 30 * 24 * 60 * 60
    headers.append(
      'set-cookie',
      `ss_vid=${visitorId}; Max-Age=${thirtyDays}; Path=/; SameSite=Lax; Secure; HttpOnly`,
    )
    headers.append(
      'set-cookie',
      `ss_click=${encodeURIComponent(signedClickId)}:${partner}; Max-Age=${thirtyDays}; Path=/; SameSite=Lax; Secure; HttpOnly`,
    )
  }

  return new Response(
    JSON.stringify({
      ok: true,
      click_id: signedClickId,
      attribution_recorded: true,
      suspected_bot: metadata.isSuspectedBot,
      destination_url: destinationUrl,
      promo_code: discountCode?.code ?? null,
    }),
    { status: 200, headers },
  )
}
