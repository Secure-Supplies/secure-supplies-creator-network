# Verified Agent Network and Revenue Funnel Metrics

**Status:** Reporting specification; documentation only.  
**Version date:** 6 December 2026.  
**Production effect:** None. This document defines reporting semantics; it does not create tables, enable tracking, or authorize production writes.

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
- Reconcile transfers using a persisted stable idempotency key. An ambiguous provider outcome must enter reconciliation_required; do not issue a new-key retry.
- Refund/dispute reversals must be atomic and capped at the eligible commission balance.
- Test-mode transactions and transfers must be labelled TEST and excluded from live revenue, conversion and payout totals.
- Patreon historical webhook replay remains disabled until live tier IDs are validated and mapped to offers, dry-run output is reviewed, idempotency and audit are proven, and explicit owner approval is recorded.
- No live payout, refund, transfer, price update, or commission-rate change is authorized by this reporting specification.

## Current verified baseline (6 December 2026)

Read-only Supabase checks for project zezunlbiyxstyyvzfecu returned:
- 47 public tables; RLS enabled on all 47 according to the table listing.
- webhook_events: 645 total, 645 processed, 0 unprocessed, 0 with processing_error.
- Zero rows in each of affiliate_profiles, referral_links, click_events, attributions, conversions, commission_entries, stripe_commission_entries, stripe_connect_accounts, stripe_payout_batches, and stripe_payout_items.
- The migration-listing endpoint returned an empty list. This is a migration-lineage evidence gap, not proof that no schema migrations have ever been applied.

The above counts are point-in-time observations, not a claim that registration or affiliate activity cannot exist in another system. Until those sources are connected and reconciled, report the corresponding funnel stages as **Unavailable / not instrumented**.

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
