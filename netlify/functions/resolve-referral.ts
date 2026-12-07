import { randomUUID } from 'node:crypto'
import { json, isDemoMode } from '../lib/env'
import { hasSupabaseConfig, serviceClient } from '../lib/supabase'
import {
  buildReferralClickMetadata,
  isEligibleAffiliateStatus,
  normalizeHttpsDestination,
} from '../lib/referral-click'

/**
 * resolve-referral — resolves only an active, verified referral link and
 * records a privacy-minimised click event before returning its destination.
 *
 * This endpoint records a click, not a sale or commission. Conversions and
 * commissions still require independent evidence and the existing review flow.
 */
export default async (req: Request) => {
  if (req.method !== 'GET') return json({ ok: false, error: 'method_not_allowed' }, 405)

  const url = new URL(req.url)
  const partner = url.searchParams.get('partner') ?? ''
  const offer = url.searchParams.get('offer') ?? ''

  if (!/^[A-Z0-9]{4,12}$/.test(partner) || !/^[a-z0-9-]{2,64}$/.test(offer)) {
    return json({ ok: false, error: 'invalid_parameters' }, 400)
  }

  // Demo mode must never fabricate an affiliate code or claim that a click
  // was recorded. The destination is informational only.
  if (isDemoMode() || !hasSupabaseConfig()) {
    return json({
      ok: true,
      demo_mode: true,
      attribution_recorded: false,
      destination_url: 'https://www.patreon.com/cw/securesupplies',
      promo_code: null,
    })
  }

  const db = serviceClient()

  const { data: offerRow, error: offerError } = await db
    .from('offers')
    .select('id')
    .eq('slug', offer)
    .eq('is_active', true)
    .maybeSingle()

  if (offerError) return json({ ok: false, error: 'offer_lookup_failed' }, 503)
  if (!offerRow) return json({ ok: false, error: 'offer_not_found' }, 404)

  const { data: affiliate, error: affiliateError } = await db
    .from('affiliate_profiles')
    .select('id, status')
    .eq('partner_code', partner)
    .maybeSingle()

  if (affiliateError) return json({ ok: false, error: 'affiliate_lookup_failed' }, 503)
  if (!affiliate || !isEligibleAffiliateStatus(affiliate.status)) {
    return json({ ok: false, error: 'affiliate_not_eligible' }, 403)
  }

  const { data: referralLink, error: referralError } = await db
    .from('referral_links')
    .select('id, campaign_id, destination_url')
    .eq('affiliate_id', affiliate.id)
    .eq('offer_id', offerRow.id)
    .eq('is_active', true)
    .maybeSingle()

  if (referralError) return json({ ok: false, error: 'referral_link_lookup_failed' }, 503)
  if (!referralLink) return json({ ok: false, error: 'active_referral_link_not_found' }, 404)

  if (referralLink.campaign_id) {
    const { data: campaign, error: campaignError } = await db
      .from('campaigns')
      .select('id, offer_id, is_active, starts_at, ends_at')
      .eq('id', referralLink.campaign_id)
      .maybeSingle()

    if (campaignError) return json({ ok: false, error: 'campaign_lookup_failed' }, 503)
    if (!campaign || !campaign.is_active || campaign.offer_id !== offerRow.id) {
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

  const destinationUrl = normalizeHttpsDestination(referralLink.destination_url)
  if (!destinationUrl) return json({ ok: false, error: 'invalid_referral_destination' }, 422)

  const { data: code, error: codeError } = await db
    .from('discount_codes')
    .select('code')
    .eq('affiliate_id', affiliate.id)
    .eq('offer_id', offerRow.id)
    .eq('is_active', true)
    .maybeSingle()

  if (codeError) return json({ ok: false, error: 'discount_code_lookup_failed' }, 503)

  const clickId = randomUUID()
  const metadata = buildReferralClickMetadata(url, req.headers)

  const { error: clickError } = await db.from('click_events').insert({
    click_id: clickId,
    referral_link_id: referralLink.id,
    affiliate_id: affiliate.id,
    campaign_id: referralLink.campaign_id,
    offer_id: offerRow.id,
    utm: metadata.utm,
    landing_page: metadata.landingPage,
    referrer: metadata.referrerOrigin,
    visitor_id: null,
    user_agent_class: metadata.userAgentClass,
    is_suspected_bot: metadata.isSuspectedBot,
  })

  // Fail closed: do not return a destination if the click could not be
  // attributed to the active referral link.
  if (clickError) return json({ ok: false, error: 'click_recording_failed' }, 503)

  return json({
    ok: true,
    demo_mode: false,
    attribution_recorded: true,
    click_id: clickId,
    destination_url: destinationUrl,
    promo_code: code?.code ?? null,
    suspected_bot: metadata.isSuspectedBot,
  })
}
