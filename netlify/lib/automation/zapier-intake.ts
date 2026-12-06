export type ZapierIntakeRecordType = "b2b_lead" | "affiliate_application";

export interface ZapierIntakeEvent {
  eventId: string;
  recordType: ZapierIntakeRecordType;
  department: string;
  publicSummary: string;
  sourceRef: string;
  submittedAt?: string;
  referralId?: string;
  utmSource?: string;
  utmCampaign?: string;
}

export interface ZapierIntakeResult {
  sent: boolean;
  reason?: "disabled" | "missing_hook_url" | "invalid_hook_url" | "invalid_event" | "sensitive_data" | "delivery_failed";
  eventId?: string;
}

type Env = Record<string, string | undefined>;

const SENSITIVE_PATTERNS = [
  /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i,
  /\+?\d[\d\s().-]{7,}\d/,
  /(?:gh[pousr]_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|\d{8,10}:[A-Za-z0-9_-]{25,})/,
  /\b(?:bank account|routing number|iban|swift|password|private key|api key|secret token)\b/i,
  /(?:[$€£฿]\s*\d|\b(?:USD|EUR|GBP|THB)\s*\d)/i,
  /\b\d[\d,]*(?:\.\d+)?\s?(?:gal(?:lons?)?|bbl|barrels?|mt|tonnes?|tons?|kg|lit(?:er|re)s?|scf|mcf|mm?btu|dth)\b/i,
  /\b(?:price|pricing|quote|quotation|bid|margin|spread|net\s*\d+|credit terms|payment terms|contract price|contract rate|fob|cif|take-or-pay|volume commitment|delivery address|site address)\b/i,
  /\b\d{1,5}\s+[A-Z0-9 .'-]+(?:street|st|road|rd|avenue|ave|boulevard|blvd|drive|dr|suite|unit)\b/i,
];

function clean(value: string, max: number): string {
  return value.trim().replace(/\s+/g, " ").slice(0, max);
}

function hasSensitiveData(value: string): boolean {
  return SENSITIVE_PATTERNS.some((pattern) => pattern.test(value));
}

export async function sendZapierIntakeEvent(
  event: ZapierIntakeEvent,
  options: { env?: Env; fetchImpl?: typeof fetch } = {},
): Promise<ZapierIntakeResult> {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? fetch;
  if (env.ZAPIER_INTAKE_ENABLED !== "true") return { sent: false, reason: "disabled" };

  const hookUrl = env.ZAPIER_INTAKE_HOOK_URL;
  if (!hookUrl) return { sent: false, reason: "missing_hook_url" };

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(hookUrl);
  } catch {
    return { sent: false, reason: "invalid_hook_url" };
  }
  if (parsedUrl.protocol !== "https:" || !parsedUrl.hostname.endsWith(".zapier.com") || parsedUrl.username || parsedUrl.password) {
    return { sent: false, reason: "invalid_hook_url" };
  }

  const eventId = clean(event.eventId, 100);
  const department = clean(event.department, 80);
  const publicSummary = clean(event.publicSummary, 500);
  const sourceRef = clean(event.sourceRef, 120);
  const referralId = clean(event.referralId ?? "", 100);
  const utmSource = clean(event.utmSource ?? "", 80);
  const utmCampaign = clean(event.utmCampaign ?? "", 100);

  if (
    eventId.length < 8 ||
    publicSummary.length < 12 ||
    !department ||
    !sourceRef ||
    !["b2b_lead", "affiliate_application"].includes(event.recordType)
  ) {
    return { sent: false, reason: "invalid_event" };
  }

  if ([eventId, department, publicSummary, sourceRef, referralId, utmSource, utmCampaign].some(hasSensitiveData)) {
    return { sent: false, reason: "sensitive_data" };
  }

  const payload = {
    event_id: eventId,
    record_type: event.recordType,
    department,
    public_summary: publicSummary,
    source_ref: sourceRef,
    submitted_at: event.submittedAt ?? new Date().toISOString(),
    referral_id: referralId,
    utm_source: utmSource,
    utm_campaign: utmCampaign,
  };

  try {
    const response = await fetchImpl(parsedUrl.toString(), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!response.ok) return { sent: false, reason: "delivery_failed", eventId };
    return { sent: true, eventId };
  } catch {
    return { sent: false, reason: "delivery_failed", eventId };
  }
}
