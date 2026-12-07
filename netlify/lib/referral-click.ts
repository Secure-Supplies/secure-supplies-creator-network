const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const

export type ReferralClickMetadata = {
  utm: Record<string, string>
  landingPage: string
  referrerOrigin: string | null
  userAgentClass: 'bot' | 'mobile' | 'desktop' | 'unknown'
  isSuspectedBot: boolean
}

const ELIGIBLE_AFFILIATE_STATUSES = new Set([
  'authorized_creator',
  'producer',
  'elite_producer',
  'certified_team_lead',
])

export function isEligibleAffiliateStatus(status: unknown): boolean {
  return typeof status === 'string' && ELIGIBLE_AFFILIATE_STATUSES.has(status)
}

export function normalizeHttpsDestination(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048) return null

  try {
    const parsed = new URL(value)
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null
    return parsed.toString()
  } catch {
    return null
  }
}

function classifyUserAgent(userAgent: string): Pick<ReferralClickMetadata, 'userAgentClass' | 'isSuspectedBot'> {
  const normalized = userAgent.toLowerCase()
  if (!normalized) return { userAgentClass: 'unknown', isSuspectedBot: false }

  const botPattern =
    /bot|crawler|spider|slurp|headless|preview|facebookexternalhit|slackbot|discordbot|telegrambot|whatsapp|twitterbot|linkedinbot|monitoring/i

  if (botPattern.test(normalized)) {
    return { userAgentClass: 'bot', isSuspectedBot: true }
  }
  if (/mobile|android|iphone|ipad/.test(normalized)) {
    return { userAgentClass: 'mobile', isSuspectedBot: false }
  }
  return { userAgentClass: 'desktop', isSuspectedBot: false }
}

function containsLikelyPersonalData(value: string): boolean {
  return /@/.test(value) || (value.match(/\d/g) ?? []).length >= 9
}

/**
 * Store only allowlisted UTM values, the landing origin/path and the
 * referrer origin. Never persist raw IP addresses, full referrer URLs,
 * cookies, or the complete user-agent string.
 */
export function buildReferralClickMetadata(url: URL, headers: Headers): ReferralClickMetadata {
  const utm: Record<string, string> = {}
  for (const key of UTM_KEYS) {
    const value = url.searchParams.get(key)?.trim()
    if (!value || containsLikelyPersonalData(value)) continue
    const safe = value.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120)
    if (safe) utm[key] = safe
  }

  let referrerOrigin: string | null = null
  const rawReferrer = headers.get('referer')
  if (rawReferrer) {
    try {
      referrerOrigin = new URL(rawReferrer).origin.slice(0, 255)
    } catch {
      referrerOrigin = null
    }
  }

  const userAgent = headers.get('user-agent') ?? ''
  const classification = classifyUserAgent(userAgent)

  return {
    utm,
    landingPage: `${url.origin}${url.pathname}`.slice(0, 512),
    referrerOrigin,
    ...classification,
  }
}
