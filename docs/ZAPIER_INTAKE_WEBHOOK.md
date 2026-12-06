# Secure Supplies → Zapier intake contract

This contract is for server-to-server submissions to the private Zapier Catch Hook used by **SSG Inbound Commercial & Affiliate Webhook Intake**.

## Required environment

- `ZAPIER_INTAKE_ENABLED=false` by default.
- `ZAPIER_INTAKE_HOOK_URL` is the private Catch Hook URL. Store it only in Netlify's server-side environment. Never put it in browser code, client bundles, public pages, GitHub issues or chat.

The helper at `netlify/lib/automation/zapier-intake.ts` validates the URL, accepts only the two supported record types, rejects common PII/credential patterns and transmits an allowlisted payload.

## Payload schema

```json
{
  "event_id": "evt_20261206_0001",
  "record_type": "b2b_lead",
  "department": "Fuel & Energy",
  "public_summary": "Fleet operator is exploring recurring ULSD supply for multiple depots.",
  "source_ref": "secure-supplies-private-intake",
  "submitted_at": "2026-12-06T00:00:00Z",
  "referral_id": "AGENT-1001",
  "utm_source": "telegram",
  "utm_campaign": "fleet-fuel"
}
```

Allowed `record_type` values:

- `b2b_lead`
- `affiliate_application`

Use a unique, stable `event_id` for retries. The Zapier workflow uses that ID to deduplicate before creating a GitHub issue.

## Data restrictions

The Catch Hook and public GitHub issue receive only generic, public-safe summaries and non-sensitive attribution metadata. Do not include:

- Customer or counterparty names unless already public and specifically approved for publication
- Personal email addresses, phone numbers, private names or personal identifiers
- Private facility addresses, exact delivery sites or customer-specific consumption/volume data
- Contract prices, negotiated discounts, credit terms, bid information, supply availability or delivery commitments
- Bank/payment data, account numbers, passwords, API keys, tokens or other credentials

The helper blocks common PII and credential patterns. It cannot determine whether a commercial summary is confidential; the calling backend must construct a generic summary before calling it. Confidential lead records must remain in the approved private customer system.

## Workflow lifecycle

1. A server-side intake route validates the form and stores confidential data only in the approved private system.
2. It calls `sendZapierIntakeEvent` with a sanitized summary and stable event ID.
3. Zapier deduplicates, creates a public-safe GitHub issue, notifies the internal Slack review channel and appends a row to the SSG Agent Operations Register.
4. A human qualifies the lead or affiliate application. This workflow does not approve affiliates, set commission rates, issue quotes, create contracts or pay commissions.

Do not set `ZAPIER_INTAKE_ENABLED=true` until the Catch Hook workflow is reviewed, published and the hook URL is set in Netlify.
