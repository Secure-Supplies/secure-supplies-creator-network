# Affiliate payout policy — DRAFT for owner and finance approval

**Status:** draft (6 December 2026). Not in force. Every number marked **[owner to set]** is a placeholder proposal, not an approved rate or limit. This draft changes no commission rate.

## 1. Principles

- **Two people approve every payout batch.** The person who creates a batch cannot approve it. Approvals are recorded in `audit_logs` with names and timestamps.
- **No money moves automatically** until this policy is approved and `STRIPE_AUTOPAY_ENABLED` is deliberately set by the owner.
- **Test mode first.** The full flow (sale → commission → partial refund → reversal → payout → reconcile) must pass in Stripe test mode with evidence posted to Issue #10.

## 2. When a commission becomes payable

| Rule | Proposal |
|---|---|
| Settlement hold after the sale | 14 days **[owner to set]**, at least as long as the refund window |
| Refund or chargeback inside the hold | Commission reversed automatically (migration 0013 guards concurrent refunds) |
| Refund after payout | Recovered from the partner's next payouts; never pulled back from their bank |
| Minimum payout | US$25 per partner per batch **[owner to set]**; smaller balances roll over |

## 3. Limits

| Limit | Proposal |
|---|---|
| Per-partner per-batch cap | US$500 **[owner to set]**; above it needs a second finance review |
| Daily total across all partners | US$2,000 **[owner to set]** |
| New partner | First payout only after identity/tax checks in Stripe Connect are complete and 30 days **[owner to set]** have passed since the first sale |

## 4. Who can do what

| Role | Can | Cannot |
|---|---|---|
| Finance user 1 | Create a batch, review partner lines | Approve own batch |
| Finance user 2 (owner or delegate) | Approve or reject a batch | Edit batch lines |
| AI agents | Prepare reports and reconciliation notes | Create, approve or send any payout; change rates |

## 5. Failures and lost responses

- If Stripe definitively refuses a transfer, the commission is released for the next batch.
- If the outcome is unknown (timeout or lost response), the commission stays claimed. The hourly reconcile job finds the transfer or retries with the same idempotency key (PR #21). Retries also need `STRIPE_RECONCILE_REPLAY=true`.

## 6. Records

- Keep batch, approval and transfer records for 7 years **[owner to confirm with accountant]**.
- Each partner can see their own confirmed, reversed, owed and paid totals.

## 7. Approval

| Name | Role | Date | Signature |
|---|---|---|---|
| Daniel Donatelli | Owner | | |
| | Finance reviewer | | |
