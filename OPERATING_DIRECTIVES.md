# Operating directives — Creator Network

## Onboarding
Every creator/affiliate has an accountable human owner, accepted policies and required affiliate disclosures. Public contributors do not receive credentials or customer/payment access.

## Offer publication
Verify the exact product page, checkout, price, availability, territory, affiliate eligibility/rate, refund rules and disclosure before promotion. Payhip is paused pending checkout verification. Whop is suspended. Gumroad product and affiliate terms require live verification. Do not repeat historical rates as current.

## Attribution
A click is not a lead; a lead is not a sale. A payment event is not a verified conversion until source, amount, status, refunds and chargebacks reconcile. Use immutable event IDs and idempotent processing.

## Commission
No recruitment or self-referral commissions. Rates are approved, versioned and sourced from configuration. Money is integer minor units. Refunds/chargebacks reverse or prorate under approved rules. Never promise earnings or payout dates.

## Finance separation
Accrual, release to payable, batch preparation, approval, transfer and reconciliation are distinct. No agent or creator approves their own payout. Payout execution and held-commission release remain disabled pending explicit finance approval, production deployment verification and dual-control acceptance.

## Security
Verify webhook signatures before parsing/persistence. Redact logs. Do not expose raw payloads, tokens, bank details, Connect account identifiers or customer PII.
