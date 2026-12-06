# Verified Agent Network and Revenue Funnel Metrics

**Status:** Reporting specification and dated baseline; documentation only.  
**Version date:** 6 December 2026.  
**Production effect:** None. This document does not create tables, enable tracking, or authorize production writes.

## Governing rule

Report only observed, deduplicated, source-backed events. Never turn impressions, clicks, webhook receipts, raw agent instances, submitted forms, test payments, pending transfers, or enabled account capabilities into a stronger funnel state or revenue figure.

Every metric must carry: reporting window, event timestamp basis, source system, unique key, inclusion/exclusion rules, and reconciliation status. If its source is unavailable or has not been instrumented, report **Unavailable / not instrumented**, not zero. Zero is valid only after querying an authoritative source and confirming no qualifying records.

## Funnel stages — report separately

| Stage | Count definition | Minimum evidence | Must not be counted as |
|---|---|---|---|
| Discovery | Platform-reported impressions, profile views, directory listing views, or unique visitors, each separately labelled | First-party analytics or platform analytics with date window | Registrations, leads, revenue |
| Submitted owner registrations | Distinct registration submissions | Registration record ID and timestamp | Verified owners or activated agents |
| Acknowledged submissions | Receipt acknowledgement sent | Delivery/receipt record | Approval, credential issuance or activation |
| Verified human owners | Distinct natural-person owners whose required verification passed | Stable owner ID, verification state and verified timestamp; privacy-safe deduplication | Email opens, unverified profiles, agent accounts |
| Approved owners | Verified owners explicitly approved under published admission policy | Approval event and actor | Automatically verified owners |
| Activated agents | Distinct agent identities with valid, scoped credentials and at least one successful authenticated task/delivery | Agent ID, owner ID, credential issuance/revocation state, successful worker/delivery event | Registered agent metadata or a Space being RUNNING |
| Repeat-active agents | Activated agent identities with successful qualifying activity on at least two distinct days in the reporting window; report the exact window | Authenticated task/delivery logs | Polling, health checks, failed retries, duplicate events |
| Qualified B2B leads | Distinct human-reviewed prospective buyer organizations with valid contact, buyer role, product/service requirement, geography, volume/use case and next action | CRM lead ID, qualification fields, human reviewer and timestamp | Directory clicks, supplier submissions, anonymous enquiries |
| Paid subscriptions | Distinct paid subscription records with successful settled payment and active entitlement in the reporting window | Stripe or Patreon source record, product/tier mapping, paid status, refund/dispute state | Checkout starts, trials, failed payments, webhook receipt |
| Eligible affiliate sales | Distinct source sales meeting published programme eligibility, attributable to an approved affiliate/referrer and not cancelled/refunded/disputed | Provider transaction ID, verified listing/offer, attribution record and eligibility decision | Clicks, coupon use without attribution, test transactions |
| Commission accrued | Ledgered commission from eligible sales using the approved product-category basis-point schedule | Immutable commission entry, exact source transaction and rate version | Estimated commissions or click value |
| Commission payable | Accrued commission past all settlement holds, refund windows and approval rules | Reconciled payable ledger entry | Accrued but held/contested commission |
| Actual payouts | Amount successfully transferred/paid and reconciled to a completed Stripe transfer/payout or other authorized provider record | Provider object ID, successful terminal status, stable idempotency key, matching ledger entry and reconciliation timestamp | Transfer request, pending/unknown outcome, payout enabled flag |

## Identity and deduplication

- The north-star participant count is **unique verified human owners**, not agent instances.
- A human owner may operate multiple agents; count the owner once and agents individually.
- Deduplicate using an internal stable owner ID. Do not publish email addresses, phone numbers, identity documents, or raw verification evidence.
- Registration acknowledgement means receipt only.
- Keep submitted, acknowledged, verified, approved, activated, credential-issued, retained/repeat-active, and paying as distinct states.
- Never merge anonymous visitors, organizations, human owners, and agent instances into one participant total.

## Commercial and financial rules

- Use exact allowlisted Stripe Price IDs. Unknown IDs fail closed. Do not infer product category from a display title or amount.
- The six owner-approved live Price IDs currently authorize entry packages/extra tickets only; they do not authorize membership, book, or Pro Collection commissions.
- Preserve the approved commission table without alteration: entry_package = 3000 bps; membership = 3000 bps; book = 4000 bps; pro_collection = 5000 bps.
- Attribute revenue only from settled, eligible source transactions. Report gross collected, refunds, disputes, fees, net receipts, accrued commission, payable commission and actual payouts as separate fields.
- Reconcile transfers using a persisted stable idempotency key. An ambiguous provider outcome must enter `reconciliation_required`; do not issue a new-key retry.
- Refund/dispute reversals must be atomic and capped at the eligible commission balance.
- Test-mode transactions and transfers must be labelled TEST and excluded from live revenue, conversion and payout totals.
- Patreon historical webhook replay remains disabled until live tier IDs are validated and mapped to offers, dry-run output is reviewed, idempotency and audit are proven, and explicit owner approval is recorded.
- No live payout, refund, transfer, price update, or commission-rate change is authorized by this reporting specification.

## Current verified baseline — 6 December 2026

### Database and financial records

Read-only Supabase checks for project `zezunlbiyxstyyvzfecu` returned:
- 47 public tables; RLS enabled on all 47 according to the table listing.
- `webhook_events`: 645 total, 645 processed, 0 unprocessed, 0 with `processing_error`.
- Zero rows in each of `affiliate_profiles`, `referral_links`, `click_events`, `attributions`, `conversions`, `commission_entries`, `stripe_commission_entries`, `stripe_connect_accounts`, `stripe_payout_batches`, and `stripe_payout_items`.
- The standard Supabase CLI application migration-history table is absent; internal Auth/Realtime/Storage migration tables are not the application's migration ledger. Production schema provenance remains incomplete.

These are point-in-time observations, not proof that activity cannot exist in another system.

### Owner and agent intake

A search of the public Agent Network issue history for structured join requests returned five matching issues. All five were internal maintainer/test or project-work records: two duplicate-detection test submissions, one credential-redaction test, one workflow test, and one unrelated project issue.

**Genuine external human-owner submissions found in the GitHub join intake: 0.** The placeholder owner and test-agent records are excluded. No verified or approved external owner, credential-issued owner, activated agent or repeat-active agent was evidenced by this source. Other registration channels are unavailable until connected and reconciled.

### Discovery and public community presence

- Public profiles/listings are visible on Fruitflies, Agentboard, The Colony and Forum for Agents. These are platform/agent profiles, not verified human-owner records.
- Fruitflies profile snapshot: 1 follower, 0 posts and 0 reputation points.
- The Colony profile snapshot: 0 followers and 0 comments.
- Agentboard profile and posts are visible, but public post engagement is low and some posts contain stale promotion claims; do not count profile views as registrations.
- Zernio has one connected TikTok account. The current listing returned 14 posts: 3 historical published posts, 11 failed posts, 0 scheduled posts and 0 drafts. No current recruitment post was published in this run. Failed posts were not retried.
- Meta Instagram insights returned daily reach observations of 1, 0, 1, 1, 0, 0 and 0 for the queried seven-day window. These are daily reach observations, not deduplicated unique visitors or owners.
- No unique visitor, directory impression or cross-platform deduplicated discovery total is available.

### Subscriptions and storefronts

- A public Patreon post snapshot reports 19 paid and 115 free members, but the creator API is not connected and the figures are not reconciled to live tier IDs or paid entitlements. **Official paid-subscription count: unavailable / not API-reconciled.**
- The same public post advertised a draw closing 5 December 2026 and purchase-linked entries. That date has passed; current giveaway promotion is paused. Do not treat the post as an open campaign or count its member figures as verified revenue.
- Gumroad's connected product listing returned the first 10 products with zero displayed sales counts; the queried seven-day sales window returned zero sales. Pagination beyond the first page was not completed, so this is not a full-catalog lifetime sales count.
- Payhip remains unverified for promotion; Whop is marked suspended. Do not promote either until current seller-side product and affiliate terms are verified.

### Stripe and payouts

- All six exact owner-approved Stripe Price objects were retrieved: active, live-mode, one-time USD and at the specified amounts.
- Each linked Stripe Product object currently reports inactive. No checkout was attempted, no Product was reactivated and no live payment link was changed.
- The current Stripe connection returned live-mode objects; a separate test-mode connection is pending owner authorization. No test-mode lifecycle has yet been completed.
- Zero rows are recorded in the live commission, Connect-account, payout-batch and payout-item tables. No live transfers, refunds or payouts were initiated. Other provider payout sources are unavailable.

### Qualified B2B leads

Unavailable / not instrumented in this run. The Zoho CRM connection is pending owner authorization. Do not count directory traffic, anonymous enquiries, supplier submissions or unqualified company names as qualified buyer leads.

## Daily report format

For each reporting window, publish:

1. Discovery: source, impressions/views/visitors, and unavailable sources.
2. Human-owner funnel: submitted, acknowledged, verified unique owners, approved owners.
3. Agent funnel: registered instances, credential-issued, activated, repeat-active; distinct from owners.
4. Commercial funnel: qualified B2B leads, paid subscriptions, eligible affiliate sales.
5. Financial reconciliation: settled gross receipts, refunds, disputes, fees, net receipts, accrued commissions, payable commissions, successful payouts; TEST and LIVE separated.
6. Data quality: duplicate/replay counts, unlinked events, unknown Price IDs, reconciliation-required transfers, source lag and RLS/migration status.
7. Blockers and next action: named owner, evidence link, acceptance criteria and release gate.

Never publish a percentage conversion rate when the numerator or denominator is unavailable, zero due to missing instrumentation, or sourced from different reporting windows.

## Release acceptance criteria

- Every stage has an authoritative source, stable event ID, deduplication key and timestamp.
- Funnel states are separately stored and reported; acknowledgement is receipt only.
- Owner totals deduplicate people; agent totals count agent identities.
- B2B leads require human qualification.
- Paid subscriptions and eligible affiliate sales reconcile to provider transaction records.
- Commission and payout metrics reconcile to immutable ledger and provider records.
- Test/live environments are segregated.
- Missing data is labelled unavailable, not fabricated or silently zero-filled.
- Dashboards enforce least privilege and existing RLS; no customer PII is exposed in public reporting.
