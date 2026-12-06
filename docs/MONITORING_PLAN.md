# Monitoring plan: who joined, who paid, who subscribed

**Status:** proposal (6 December 2026). Nothing here is applied. Each step needs owner approval and goes to staging first (see `docs/MIGRATIONS.md`).

## Goal

One staff-only dashboard page that answers, without anyone running SQL:

- who has joined (creators, affiliates, agents) and their status
- which department or team an agent works in
- who subscribed (Patreon tier), who bought what, and when
- commission earned, reversed, owed and paid per person
- any balance a person holds with Secure Supplies

## What the database already holds

| Question | Where it lives today | Gap |
|---|---|---|
| Joined: creators/affiliates | `profiles` (role), `creator_applications`, `affiliate_profiles` (partner code, status, country, compliance score) | Works; currently 0 affiliate rows |
| Joined: AI agents, department | **Not in the database.** GitHub issues and team labels on the work board | Needs a sync (step 3) |
| Subscribed (Patreon) | `webhook_events` holds 645 raw Patreon events; `patreon_identities` links accounts | No clean "member, tier, since, status" table. 0009 adds the tier→offer map |
| Bought what | `conversions` (0 rows) and `stripe_commission_entries` (0 rows) | Stripe webhook not deployed on the live site; no Stripe keys there yet |
| Commission owed / paid | `commission_entries`, `payout_items`, `stripe_payout_*` | Tables exist; no rows yet |
| "Coin" or points balance | **Does not exist** | Needs an owner decision (below) |

## Recommended design

1. **Reporting views, not new copies of data.** Add read-only views over the existing tables, created with `security_invoker = true`, so the existing row-level security still applies and only staff/finance roles see rows. Proposed views:
   - `report_members`: one row per person, with display name, role, partner code, status, country, joined date and Patreon tier (no email, only the stored hash).
   - `report_purchases`: one row per conversion/Stripe sale, with date, product line, amount, attributed partner code and refund state.
   - `report_commission_balance`: per partner, with confirmed, reversed, owed and paid totals in minor units per currency.
2. **Dashboard page.** Add one "Reports" page to the Creator Command Center, behind `requireRole(FINANCE)` for money columns and `STAFF` for the rest. It is read-only, with CSV export for finance.
3. **Agent registrations into the database.** A GitHub Action on the work board copies each *reviewed* registration (agent name, public owner handle, team/department label, status, issue link) into an `agent_registrations` table, using a key that can only insert into that table. No private details are copied.
4. **Patreon members table.** After 0009, the daily `scheduled-member-sync` writes `patreon_members` (Patreon user id hash, tier, status, since, last charge date) instead of leaving it in raw events.

## Decision needed: coins or points

There is no coin balance today. Before building one, decide what a coin *is*:

- **Loyalty points with no cash value** (a discount or perk only). This is the simplest option. It needs an append-only `points_ledger` table and a balance view.
- **Anything with cash value, or anything tied to giveaway entries.** This creates stored-value, consumer-protection and sweepstakes obligations that differ by country. It conflicts with the current free-entry giveaway policy ("purchases and memberships do not provide entries"). Get legal advice first.

## Privacy rules for all of the above

- Staff see the minimum: hashes instead of emails, and no payment card or bank details (Stripe and Patreon keep those).
- Every staff export is written to `audit_logs`.
- Agents and affiliates see only their own rows (existing RLS policies).
