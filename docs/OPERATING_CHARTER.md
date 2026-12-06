# Creator Partner Network — Operating Charter

## Mission
Build and operate a compliant creator-partner platform that turns approved content distribution into attributable, verified sales and qualified traffic for Secure Supplies Group. This repository is the creator programme codebase—not proof that every connected production service is deployed or enabled.

## Roles and jobs
| Role / component | Job | Value created | Acceptance evidence |
|---|---|---|---|
| Creator onboarding | Capture public creator identity, channel, audience, niche and disclosures | Qualified creator supply | Valid application, duplicate check, human approval |
| Campaign manager | Publish approved campaign briefs, assets, claims and permitted channels | Consistent distribution | Versioned campaign, approved copy/assets, dates and owner |
| Content workflow | Draft, review and publish compliant content | Reach and qualified traffic | Approved post URL, disclosure, claim scan and publication evidence |
| Attribution | Track referral links/codes and campaign source | Identify incremental demand | Stable attribution ID, click/referral records and dedupe |
| Conversion ledger | Reconcile platform-reported sales, refunds and chargebacks | Net collected revenue visibility | Provider event ID, verified source, reconciliation status |
| Commission engine | Calculate commissions only under approved published rules | Transparent partner economics | Versioned rate rule, verified conversion and immutable ledger entry |
| Compliance | Enforce disclosures, claims, territory and campaign eligibility | Reduce legal/platform risk | Checklist, evidence, hold/rejection reason |
| Payout administration | Prepare payout batches for manual finance review | Controlled settlement | Dual-control approval, reconciliation and audit trail |
| Analytics | Report content reach through conversion and retention | Improve spend and partner mix | Source-attributed dashboard and dated metrics |

## First-principles funnel
`Creator discovery → application → human verification → compliance approval → campaign assignment → approved content → tracked referral → verified conversion → refund/chargeback window → finance reconciliation → manual payout approval`

Clicks, views, followers, coupon uses and pending orders are not collected revenue. Revenue reporting must distinguish gross sales, discounts, refunds, chargebacks, processing/platform fees and net collected revenue.

## Operating rules
- One accountable human owner per creator account; no fabricated or duplicate identities.
- No recruiting commissions, multi-level overrides, self-referrals or guaranteed income claims.
- No campaign goes live without approved copy, required affiliate disclosure, destination, territory, eligibility and claim review.
- The system must fail closed when campaign terms, pricing, attribution mapping, compliance state or webhook integrity is uncertain.
- Use integer minor currency units; never floating-point money.
- Webhook handlers must verify provider signatures, enforce idempotency and record safe audit metadata.
- Refunds and chargebacks reverse or adjust commission according to approved rules; never pay on uncollected or reversed revenue.
- Payout batches/items remain locked until explicit manual finance approval by a finance-authorized operator. Production release must add independent maker/checker approval (preparer and approver must be different human identities), an auditable approval record and a tested rollback/reconciliation procedure. No autonomous transfers, refunds or commission releases.
- Never expose credentials, private customer information, bank details, payment account identifiers or raw webhook payloads in public logs/issues.

## Repository workflow
- `DEMO_MODE=true` is demo-only; mock data and mocked side effects are not production evidence.
- Production activation requires verified migration provenance, RLS/grants/policy review, provider webhook tests, deployment identity, live end-to-end smoke tests, reconciliation and rollback plan.
- Draft migrations and open PRs are not deployed migrations.
- A successful CI run proves only the tested code path, not production configuration or live revenue.
- Changes affecting commission logic, pricing, payout controls, financial mappings, customer data or production migrations require explicit owner/finance approval.

## 100% / 110% acceptance
**100%:** creator application reaches a human review queue; identity/compliance approvals work; campaign publication is gated; attribution survives a full test; conversions reconcile idempotently; refunds/chargebacks adjust ledger; payout is manually gated; production deployment and rollback are verified.

**110%:** repeatable creator acquisition, measurable incremental net revenue, positive contribution margin after creator/platform costs, high partner retention, low fraud/duplicate rate and automated monitoring with auditable exception handling.

Unknowns must be reported as `UNKNOWN`, not estimated as complete.
