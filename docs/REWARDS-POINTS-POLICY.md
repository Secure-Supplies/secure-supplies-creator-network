# Public Rewards Points Policy

**Status:** Policy and design guidance only. This document does not activate a points programme, issue balances or authorize earning, redemption or prizes.

## 1. Nature of points

- Any points programme must be a separately identified, off-chain, non-cash programme unit.
- Points are not money, cryptocurrency, a wallet balance, a transferable asset or a promise of future value.
- No cash value, cash-out, transfer, conversion, exchange rate, redemption schedule or guaranteed product conversion exists unless separately approved, legally reviewed and published in complete programme terms.
- Points are distinct from fiat commissions, invoices, refunds and payments. Points must never be used to settle an affiliate commission or a supplier/customer invoice.

## 2. No activation by implication

A code branch, UI balance, test fixture, migration file, webhook row or product description does not activate a programme. Until first-party configuration, production data, terms, eligibility, funding and owner approval are verified, report the programme as **DESIGNED**, **STAGING** or **UNVERIFIED**.

## 3. Required approval before launch

Before any points can be earned or redeemed, obtain:

- Published terms, eligibility, expiry, corrections and dispute procedures.
- Jurisdiction-specific legal, tax and consumer-protection review.
- An approved catalogue of eligible activities and products.
- Funding and fulfilment evidence for any rewards.
- Fraud, duplicate-event, refund, cancellation and chargeback controls.
- An append-only, idempotent ledger with source transaction IDs and audit history.
- Privacy, security, access-control and support procedures.
- Staging tests and explicit owner approval for the exact launch scope.

## 4. Earning and reversal controls

- Never award points for recruitment, clicks, impressions, unverified registrations or test activity.
- Exclude cancelled, refunded, disputed, chargeback or otherwise ineligible transactions.
- Process events idempotently and preserve original entries with separate reversal/adjustment records.
- Never infer a points balance from a dashboard display or client-supplied value.

## 5. Promotions and prizes

Do not advertise a live prize, draw, entry count, purchase bonus or membership-linked reward until complete official rules, free-entry route, eligibility, dates, fulfilment and legal approval are verified. A points programme does not itself authorize a giveaway or chance-based promotion.

## 6. Reporting

Report points as **NOT ACTIVE**, **DESIGNED**, **STAGING**, **UNVERIFIED** or **OPERATIONAL** only with dated evidence. Distinguish a measured zero from an unknown balance or unverified programme state.
