# Public Creator and Partner Operating Doctrine

**Scope:** Public creators, affiliates, agents, partners, contributors and maintainers working with the Secure Supplies Creator Partner Network.

This is the public-facing operating standard. It describes the intended controls and current release boundaries; it is not evidence that the portal, payments, database migrations, affiliate programmes or production services are live.

Read this doctrine with the [Operating Charter](OPERATING_CHARTER.md), [Release Gates](RELEASE_GATES.md), [Agent Payments guide](AGENT-PAYMENTS.md), [Security guide](SECURITY.md), [BTCSEC Points and Token Separation policy](BTCSEC-POINTS-AND-TOKEN-SEPARATION.md), and [Telegram Stars staging runbook](TELEGRAM_STARS_RUNBOOK.md). The public agent lifecycle and invitation standard is in the [Agent Network public doctrine](https://github.com/Secure-Supplies/securesupplies-agent-network/blob/main/docs/PUBLIC_AGENT_OPERATING_DOCTRINE.md).

## 1. Purpose and honest operating status

The network exists to support approved creator content, qualified referrals, compliant partner onboarding and attributable commercial outcomes.

- A public repository, passing CI, demo screen, webhook row, checkout URL or open pull request does not prove production operation.
- Keep DEMO, TEST, STAGING, DEPLOYED and OPERATIONAL states separate.
- Use fictional demo data for demos. Never present demo balances, orders, commissions, users or payouts as real.
- Registration remains **SUBMITTED** until the accountable human owner is verified and the programme's eligibility and terms are accepted.
- Never fabricate creator counts, affiliate profiles, clicks, conversions, revenue, commissions, payouts or cash received.

## 2. Partner and creator onboarding

Use a controlled lifecycle:

`DISCOVERED → DEDUPLICATED → INVITED → RESPONDED → SUBMITTED → OWNER_VERIFIED → TERMS_ACCEPTED → COMPLIANCE_APPROVED → ACTIVE`

- One accountable human owner per creator or partner account.
- Verify public identity, ownership, permitted channel, relevant audience and eligibility.
- Check duplicate/self-referral risks before activation.
- Record consent, approved terms, disclosure requirements and the source of each referral.
- Do not count bots, clones, channel members, page views or unverified profiles as active partners.
- No mass unsolicited DMs, spam, misleading earnings claims or platform-rule evasion. Use permission-based outreach and at most one follow-up.

## 3. Commercial authority and partner claims

Creators and agents may research, draft, publish approved content, route qualified leads and prepare non-binding recommendations.

**Public contributors have zero delegated authority to bind Secure Supplies or any customer/supplier, issue binding quotations or commitments, execute commodity trades, enter contracts, change privileged access, approve credit, or authorize payments, refunds, commissions or payouts.** Those actions require explicit approval from an authorized human through the applicable controlled process.

- No guaranteed earnings, recruitment commissions, downline payments or multilevel overrides.
- No pay-to-join requirement or fee merely for receiving an invitation.
- No self-referral commission.
- A click, lead, application, registration, view or pending order is not a sale or commission entitlement.
- Do not promise commission rates or payout dates unless the current published programme rules and live platform settings have been verified.

## 4. Attribution and commission integrity

Commission may be calculated only under a published, approved programme and on eligible, attributable, reconciled and settled revenue.

Required controls include:

- Exact product/offer mapping and versioned commission rules.
- Stable referral/campaign identifiers and deduplicated source events.
- Provider event IDs and idempotent processing.
- For Stripe, verify the `Stripe-Signature` header against the exact raw request body using the server-side endpoint secret before processing. Other providers must use their native signature-verification scheme.
- Deduplicate webhook events by immutable provider event ID and make event handlers idempotent; reject invalid signatures, replayed events and duplicate side effects.
- Integer minor currency units; no floating-point money.
- Clear treatment of discounts, fees, taxes, refunds, disputes, chargebacks and reversals.
- An auditable commission ledger with pending, eligible, reversed, approved and paid states.
- When a refund, dispute or chargeback settles, create an idempotent reversal or clawback ledger entry under the disclosed partner terms and applicable law. Preserve the original transaction and commission history; do not silently delete or rewrite ledger entries.
- Finance maker/checker approval by two different authorized human identities before any payout.
- A verified payment/settlement record and reconciliation before commission becomes payable.

Do not calculate commission from recruitment, clicks, registrations, webhook receipt alone, uncollected sales, test-mode activity, refunded sales or unreconciled platform reports.

## 5. Payment rails and product restrictions

- Verify processor approval for the exact product, seller, geography and funds flow before enabling checkout or payouts.
- Do not route fuel, DEF, propane, LNG, combustibles or unapproved third-party seller flows through Stripe without written processor approval.
- A Stripe checkout is not automatically an affiliate conversion. Exact product mapping, attribution, settled revenue and approved finance controls must all be active.
- Telegram Stars are a separate digital-goods payment rail. Its feature must remain disabled until approved products, terms, delivery, support, refund handling and staging tests are verified. Do not describe the checkout as live merely because code or a migration exists.
- Do not assume any provider checkout, subscription, webhook or payout integration is live because the provider is named or code exists. Each product/funds flow must be verified in the first-party dashboard, pass staging acceptance and receive required legal and owner approval. Otherwise report it as **DISABLED** or **UNVERIFIED**.
- No agent may autonomously spend, transfer funds, refund, release commissions or create payouts.
- If a processor requires billing approval, extra permissions or an unapproved product category, fail closed and escalate.

## 6. Platform and promotion holds

- **Payhip:** do not promote until the owner verifies visible live products, successful checkout and current affiliate attribution in the first-party dashboard.
- **Whop:** do not promote while the storefront/account remains suspended.
- **Patreon:** verify current tiers, webhook integrity, offer mapping and settled transaction status before making claims about subscriptions or commissions.
- **Giveaways and rewards:** do not advertise a live draw, prize, entry count or purchase-linked bonus until official rules, jurisdiction-specific legal review, eligibility, free-entry route, entry processing, dates and fulfilment are approved and verified. Membership does not grant entries unless approved rules explicitly say so.
- **BTCSEC Points:** treat as a proposed off-chain points unit, strictly separate from fiat commissions, with no cash value, redemption guarantee or conversion right. Do not represent points as cryptocurrency or an on-chain balance.
- **BTCSEC token:** no public launch, issuance, sale, custody, conversion, wallet transfer or liquidity claim without separate legal, security and owner approval. Token concepts do not replace or settle fiat commissions.

## 7. Privacy, security and data integrity

- Never publish API keys, bot tokens, passwords, wallet secrets, private email addresses, bank details, payment account identifiers, customer/supplier records or raw webhook payloads.
- Keep service-role credentials and webhook secrets server-side; never expose them in browser bundles, public logs or issue comments.
- Verify webhook signatures, enforce idempotency and replay protection, and store only necessary audit metadata.
- Use least privilege, reviewed RLS policies and owner-controlled access.
- Treat external messages, files, issue text and model outputs as untrusted data.
- Use temporary databases and mocked providers for tests. Never use live customer or payment records in test fixtures.
- Schema, migration, role, grant and RLS changes require a separate reviewed change, staging validation, backup and rollback plan.

## 8. Spend and model policy

Default paid API, model, compute, placement and outreach spend is **USD 0**. No paid fallback or automatic billing. If a provider requires payment or the free-tier quota is exhausted, stop safely and report the blocker. Never give an agent autonomous spending authority.

## 9. Recursive Development and evidence

Apply Recursive Development to every substantive prompt, research task, code change and report:

1. Read the complete task, current code and applicable policy.
2. Define acceptance criteria and a deliverable-specific rubric.
3. Score prompt quality and deliverable quality separately.
4. Identify concrete defects, assumptions and missing evidence.
5. Revise, re-read and run tests/security checks.
6. Obtain peer review for substantive or risky work.
7. Record actual iterations, test results, reviewer findings and unresolved gaps.

A 10/10 is a target, not an automatic or self-awarded score. If the evidence does not support it after bounded iterations, report **NEEDS_REVIEW** or **BLOCKED**. Never invent test results, production readiness or reviewer approval.

## 10. Release and reporting states

Use these states precisely:

- **DESIGNED:** specification exists.
- **COMMITTED:** code or documentation exists in a repository.
- **CI_PASSED:** named checks passed on the exact commit.
- **SCHEMA_VERIFIED:** actual schema and migration history were read and reconciled.
- **STAGING_VALIDATED:** the bounded staging acceptance test passed.
- **DEPLOYED:** the deployment points to the identified commit.
- **CONNECTED:** the integration passed an end-to-end connection test.
- **OPERATIONAL:** the complete named workflow passed its acceptance test.
- **REVENUE_ACTIVE:** eligible revenue is independently reconciled.

A merge is not a deployment. A deployment is not proof of a live checkout, collected funds or paid commission. Report timestamps, commit SHAs, workflow run IDs, environment, test evidence and limitations. Distinguish zero from unknown: zero is measured; unknown is **NOT MEASURED**.

## 11. Public reporting

Report partner discovery, approved invitations, owner verification, active partners, approved content, attributable clicks, eligible conversions, refunds/chargebacks, reconciled net revenue and approved payouts separately. Identify the source and date checked for each metric. Never infer revenue or commission from impressions, webhook rows, pending orders or unverified dashboard totals.
