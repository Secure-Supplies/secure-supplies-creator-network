import { describe, expect, it } from 'vitest'
import {
  buildReferralClickMetadata,
  isEligibleAffiliateStatus,
  normalizeHttpsDestination,
} from './referral-click'

describe('referral click metadata', () => {
  it('keeps allowlisted UTM values and strips referrer paths and query strings', () => {
    const url = new URL(
      'https://securesupplies.us/.netlify/functions/track-click?partner=ABCD&offer=book&utm_source=github&utm_campaign=agents&email=private@example.com',
    )
    const headers = new Headers({
      referer: 'https://example.org/path?email=private@example.com',
      'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) Chrome/120',
    })

    const result = buildReferralClickMetadata(url, headers)

    expect(result.utm).toEqual({ utm_source: 'github', utm_campaign: 'agents' })
    expect(result.landingPage).toBe('https://securesupplies.us/.netlify/functions/track-click')
    expect(result.referrerOrigin).toBe('https://example.org')
    expect(result.userAgentClass).toBe('desktop')
    expect(result.isSuspectedBot).toBe(false)
    expect(JSON.stringify(result)).not.toContain('private@example.com')
  })

  it('rejects email-like and phone-like UTM values', () => {
    const result = buildReferralClickMetadata(
      new URL('https://securesupplies.us/ref?utm_source=person%40example.com&utm_campaign=123456789'),
      new Headers(),
    )
    expect(result.utm).toEqual({})
  })

  it('classifies social previews and crawlers as suspected bots', () => {
    const result = buildReferralClickMetadata(
      new URL('https://securesupplies.us/ref'),
      new Headers({ 'user-agent': 'Twitterbot/1.0' }),
    )
    expect(result.userAgentClass).toBe('bot')
    expect(result.isSuspectedBot).toBe(true)
  })

  it('classifies mobile browsers without storing the raw user agent', () => {
    const result = buildReferralClickMetadata(
      new URL('https://securesupplies.us/ref'),
      new Headers({ 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' }),
    )
    expect(result.userAgentClass).toBe('mobile')
    expect(JSON.stringify(result)).not.toContain('iPhone')
  })

  it('rejects non-HTTPS, malformed and credential-bearing destinations', () => {
    expect(normalizeHttpsDestination('http://example.org')).toBeNull()
    expect(normalizeHttpsDestination('javascript:alert(1)')).toBeNull()
    expect(normalizeHttpsDestination('https://user:pass@example.org')).toBeNull()
    expect(normalizeHttpsDestination('not a URL')).toBeNull()
    expect(normalizeHttpsDestination('https://example.org')).toBe('https://example.org/')
  })

  it('allows only commercially approved affiliate statuses', () => {
    expect(isEligibleAffiliateStatus('authorized_creator')).toBe(true)
    expect(isEligibleAffiliateStatus('producer')).toBe(true)
    expect(isEligibleAffiliateStatus('applied')).toBe(false)
    expect(isEligibleAffiliateStatus('suspended')).toBe(false)
    expect(isEligibleAffiliateStatus(null)).toBe(false)
  })
})
