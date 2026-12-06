# BTCSEC Points and On-Chain Token Separation

**Status:** Proposed policy; documentation only.  
**Scope:** Secure Supplies Group rewards and membership systems.  
**Production effect:** None. This document does not create balances, issue tokens, connect wallets, alter payment links, or change production databases.

## Decision

Use **BTCSEC Points** as the member-facing name for an off-chain rewards points unit during the initial rollout. Points have no monetary value, are not cryptocurrency, and are not represented as an ERC-20 balance.

Keep any future **BTCSEC on-chain token** as a separate instrument. Prior project notes describe an ERC-20 BTCSEC token as planned, not publicly launched. This review has not verified a deployed contract address, chain, supply, liquidity pool, or current on-chain status. Do not claim that a live token or pool exists until the owner supplies the exact contract/network and it is independently verified on a block explorer.

There is no automatic or promised conversion between BTCSEC Points and any future BTCSEC token, ETH, BTC, USD, or any other asset. Any future exchange, conversion, redemption, transfer, sale, or token distribution requires a separate written approval and legal, tax, jurisdictional, security, custody, and technical review.

## Separate ledgers

Do not combine these balances or reuse their identifiers:

| Ledger | Meaning | Initial controls |
|---|---|---|
| SSG XP | Non-spendable engagement/experience score | No transfer, sale, cash redemption, or financial value |
| BTCSEC Points | Off-chain rewards points | No monetary value; no wallet; no transfer; no cash-out; no crypto exchange |
| DEF Tokens | Separate DEF-specific operational/rewards unit, if enabled under its own approved terms | Never assume parity with BTCSEC Points or physical DEF |
| BTCSEC token | Possible future on-chain crypto asset | No issuance, sale, bridge, swap, or points conversion under this policy |

A user interface must label each balance and its ledger clearly. Never display BTCSEC Points as a token balance or show a crypto ticker, exchange rate, USD estimate, or wallet address for points.

## Points earning and redemption

The points ledger may be designed for future rewards on eligible, verified activities such as qualifying purchases, approved membership benefits, or approved platform participation. No earn rate, point-to-product conversion, membership multiplier, or redemption schedule is approved by this document.

Before enabling earning or redemption:
- Publish complete programme terms, eligibility, expiry, corrections, fraud controls, and dispute handling.
- Define the eligible product and transaction catalogue.
- Confirm that rewards are funded and commercially sustainable.
- Obtain jurisdiction-specific legal and tax review.
- Ensure any promotional prize, sweepstakes, or chance-based mechanic has its own compliance review.
- Do not award points on refunded, disputed, cancelled, test, or otherwise ineligible transactions.
- Use idempotent event processing and an immutable adjustment/audit trail.

## Technical requirements

If implemented, use an off-chain, append-only ledger with:
- Unique member/account ID and a separate verified human-owner identity reference.
- Distinct event types: earned, reversed, expired, redeemed, adjusted.
- Source transaction ID, source system, product line, policy version, timestamp, and idempotency key.
- Atomic balance updates and reversal caps.
- Explicit pending, available, held, reversed, expired, and redeemed states where applicable.
- Admin adjustments requiring a reason, actor identity, and audit record.
- RLS and least-privilege access; members can read only their own balances and history.
- No client-side balance writes and no public exposure of customer or payment data.

The authoritative ledger must not infer rewards from clicks, impressions, GitHub activity, agent instances, webhook receipt, or unverified registrations.

## Release gates

Do not apply production migrations or enable live earning/redemption until all are true:
1. A staging schema and migration baseline are reproducible and reviewed.
2. RLS policies and security advisors are reviewed; no public balance-write path exists.
3. Earn, refund, dispute, cancellation, duplicate-event, replay, expiry, and redemption tests pass.
4. The points ledger reconciles to eligible source transactions.
5. Legal, tax, promotional and consumer terms are approved for each launch jurisdiction.
6. Product owners approve the exact earning and redemption schedule.
7. Production release is reviewed, backed up, monitored, and independently verified.

## Future token integration — separate approval only

A future BTCSEC token integration may be considered independently. Before any integration, verify the token contract, chain, decimals, ownership/admin controls, supply, liquidity, custody, security audit, sanctions/AML obligations, tax treatment, and applicable legal classification. Require a separately approved conversion ratio and explicit member consent if conversion is ever offered.

Until then, keep blockchain wallet connection, token transfers, swaps, liquidity operations, and ETH/BTC conversion disabled.

## Acceptance criteria

- The product uses the label **BTCSEC Points** for off-chain points only.
- SSG XP, BTCSEC Points, DEF Tokens, and any future BTCSEC on-chain token remain distinct.
- Points have no displayed or implied monetary value.
- No automatic conversion or redemption into crypto or cash exists.
- No unverified contract or liquidity pool is represented as live.
- No production database or payment configuration is changed by this documentation PR.
- Tests cover duplicate events, refund/dispute reversal caps, and member isolation before release.
