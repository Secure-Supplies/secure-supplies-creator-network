# Creator Partner Network — Security & Release Audit

**Audit date:** 2026-12-06  
**Scope:** Connected Supabase project `zezunlbiyxstyyvzfecu`, Creator Partner Network repository `main`, connected Netlify project `secure-supplies-fuel` and public `securesupplies.us` routes.  
**Mode:** Read-only inspection; no migrations, payout operations, refunds, transfers, production form submissions or destructive changes were performed.

## Executive decision

**NO-GO for production creator onboarding, Stripe/Patreon webhook activation, affiliate commission release or payouts.** The source contains useful signature and authorization controls, but the inspected Netlify deployment is not the Creator Partner Network deployment, Supabase has no deployed Edge Functions, and the database migration history/schema provenance remains unreconciled. Read-only Agent Network MCP onboarding is separately accepted at protocol/tool-call level.

## Supabase RLS and grants

All 11 in-scope tables have Row-Level Security enabled:

- `creator_applications`
- `affiliate_profiles`
- `attributions`
- `click_events`
- `conversions`
- `commission_entries`
- `stripe_commission_entries`
- `stripe_connect_accounts`
- `payout_batches`
- `payout_items`
- `webhook_events`

An explicit `SET LOCAL ROLE anon` read test returned **0 visible rows from each of the 11 tables**. The `anon` and `authenticated` database roles have table-level privileges reported by `has_table_privilege`; access is therefore dependent on RLS policy evaluation, not absence of SQL grants. The policies inspected restrict financial, attribution and identity rows to the matching affiliate or staff/admin role. The public `creator_applications` table has an intentional `INSERT WITH CHECK (true)` policy for public intake; it has no public read policy. No anonymous read exposure was observed in the test.

**Caveats:** RLS is enabled but not forced on these tables. Service-role clients and table owners can bypass RLS. The server-side function authorization boundary is therefore critical. The anon test did not attempt writes, and no destructive or test inserts were made.

## Webhook signatures and idempotency

### Controls found in source

- Stripe webhook verifies the `stripe-signature` against the raw request body through the Stripe provider before persisting or processing the event.
- Patreon webhook verifies HMAC against the raw body using `timingSafeEqual` before parsing.
- `webhook_events` has a unique key on `(source, external_event_id)`.
- `conversions` has a unique key on `(source, external_transaction_id)`.
- `stripe_commission_entries` has a unique key on `stripe_event_id`.
- Stripe commission creation checks for paid/succeeded events, affiliate code, product line and configured rate before writing a commission.

### Gaps requiring remediation before activation

1. **Webhook retry dead-letter risk:** both webhook paths insert the unique event row before downstream processing. The Stripe store returns `duplicate` immediately on an existing event. If the first attempt fails after inserting the event but before marking it processed, a provider retry can be discarded as a duplicate. Patreon has the same insert-first pattern.
2. **Patreon conversion persistence error is not checked:** the webhook currently awaits the conversion upsert but does not inspect its error before marking the webhook processed. A failed conversion write can therefore be acknowledged as processed and not retried.
3. **Patreon event key is synthetic:** it is constructed from event type, member ID and last-charge date rather than a confirmed provider delivery ID. Distinct legitimate updates with the same tuple can collide; missing charge dates increase collision risk.
4. **Generic commission ledger uniqueness:** `commission_entries` has an index on `conversion_id`, but no unique constraint on the conversion/affiliate pair. If a retryable generic commission path writes more than once, database-level deduplication is not guaranteed. Confirm intended split/stacking semantics before adding a unique constraint.

**Required design:** use an explicit webhook processing state (`received`, `processing`, `processed`, `failed/retryable`), claim/retry unprocessed events safely, check every conversion/commission write result, and retain unique provider event and transaction identifiers. Add concurrency, replay, retry-after-failure and duplicate-conversion tests. Do not apply a schema migration until the live schema and migration history are reconciled.

## Payout controls

- `payout_batches` RLS permits finance/administrator/super-admin roles; payout item reads are limited to the affiliate owner or finance/admin roles.
- `create-payout-batch` is finance-role gated and creates draft batches; it does not itself execute a payment.
- `stripe-autopay-run` requires a verified staff identity and `humanApproved: true`, then executes Stripe Connect transfers. The current source assigns the same staff profile as both `createdBy` and `approvedBy`; this is not independent dual control.
- No payout, transfer, refund, commission release or financial configuration change was performed in this audit.

**Release hold:** keep the transfer endpoint unavailable in production until separate maker/checker approval, approval audit records, idempotent transfer keys, payout reconciliation, failure/reversal handling and a tested kill switch are demonstrated. No transfer should be activated by a boolean request flag alone.

## Deployment and Netlify registration

The connected Netlify site is `secure-supplies-fuel` with primary domain `https://securesupplies.us`. Its current production deploy is marked Ready but was created **2026-10-20** from commit `2a237ad2fa3dcfc0b20ab9a17d2cc954e310ba2b`; the deployment metadata identifies an Agent Runner source, not a linked Creator Partner Network Git repository. It reports one deployed function (`promo-checkout`), no scheduled functions and no Edge Functions. Supabase also reports **zero deployed Edge Functions**.

The Creator Partner Network repository contains webhook and payout function source files, but the inspected production deploy does not prove that those functions are deployed or reachable. Do not describe source code as live integration.

Netlify form metadata (counts only; no submission contents or PII accessed):

| Form | Submissions |
|---|---:|
| `free-entry` | 132 |
| `ssg-membership-popup` | 28 |
| `homepage-tank-rental-quote` | 8 |
| `homepage-def-quote` | 2 |
| `secure-supplies-quote` | 2 |
| `ssg-enquiry` | 0 |

The latest `free-entry` submission is dated 2026-12-01. Form metadata does not prove CRM qualification, Supabase routing or agent registration. The Agent Network registration path is a GitHub issue form/workflow, not a Netlify registration form. No synthetic production form submission was made because it would create a live record and potentially trigger notifications or downstream workflows.

Public HTTP smoke checks returned 200 for `/`, `/offers/`, `/giveaways/`, `/giveaways/rules/`, `/become-a-partner/`, `/contact`, `/bulk-fuel-delivery.html` and `/def-adblue.html`. `/diesel` returned 404; the canonical fuel page is `/bulk-fuel-delivery.html`. The offers/giveaways/rules mismatch is already tracked for campaign/source correction; do not promote the giveaway until rules, eligibility, entry form and offer copy are reconciled.

## Required remediation order

1. **P0 — migration/schema provenance:** reconcile repo migrations `0001`–`0006` and later drafts against live schema and migration history; create a reproducible staging baseline; do not apply migrations to production yet.
2. **P0 — webhook retry correctness:** fix retryable event processing and the unchecked Patreon conversion upsert; test duplicates, replays, concurrency and injected failures.
3. **P0 — payout dual control:** separate preparer and approver identities; add immutable approval records and keep transfers disabled until verified.
4. **P1 — commission deduplication:** confirm generic commission model and add an appropriate unique/idempotency key after checking whether multi-party splits are supported.
5. **P1 — deployment identity:** link the Creator Partner Network repo to its intended staging/production Netlify project, verify environment variable names without revealing values, deploy only to staging, then smoke-test endpoints.
6. **P1 — intake acceptance:** test GitHub issue registration and any creator application flow in a non-production environment using synthetic data; verify the full record/notification path and deletion/retention controls.
7. **P1 — campaign pages:** resolve issue #78 and issue #50 before any giveaway or membership-linked promotion.

## Evidence links

- Creator Partner Network repository: https://github.com/Secure-Supplies/secure-supplies-creator-network
- Stripe webhook source: https://github.com/Secure-Supplies/secure-supplies-creator-network/blob/main/netlify/functions/stripe-webhook.ts
- Patreon webhook source: https://github.com/Secure-Supplies/secure-supplies-creator-network/blob/main/netlify/functions/patreon-webhook.ts
- Payout runner source: https://github.com/Secure-Supplies/secure-supplies-creator-network/blob/main/netlify/functions/stripe-autopay-run.ts
- Supabase RLS migration source: https://github.com/Secure-Supplies/secure-supplies-creator-network/blob/main/supabase/migrations/0003_rls_policies.sql
- Stripe payout schema source: https://github.com/Secure-Supplies/secure-supplies-creator-network/blob/main/supabase/migrations/0005_stripe_affiliate_autopay.sql
- Main site: https://securesupplies.us/
- Netlify project: https://app.netlify.com/projects/secure-supplies-fuel

---

This is a technical operating audit, not a production security certification. Re-test after each remediation and before enabling any live payment or creator workflow.

## P0 database helper hardening — search_path not pinned

A follow-up catalog inspection found six public `SECURITY DEFINER` helper functions with no function-level `search_path` configuration: `current_app_role()`, `is_admin()`, `is_staff()`, `my_affiliate_id()`, `ge_is_tenant_member(uuid)` and `ge_my_tenant_ids()`. The `anon` and `authenticated` roles both have TEMP database privilege and EXECUTE permission on the role helpers. They do not have CREATE on the `public` schema, but unpinned name resolution in security-definer functions still requires hardening against temporary-object shadowing. Treat this as a **P0 potential privilege-escalation path**; no exploit attempt was made.

The review-only SQL patch is `docs/sql/SECURITY_DEFINER_SEARCH_PATH_REMEDIATION.sql`. It pins the search path to `pg_catalog, public, auth, pg_temp` for the six definer helpers and `pg_catalog, public, pg_temp` for the two invoker functions, placing the temporary schema last. Do not apply this patch to production until the migration-history/schema baseline is reconciled and the change has been tested in staging.

After staging application, verify `proconfig` contains the pinned path for all six functions and run a negative security test matrix under both `anon` and `authenticated`: temporary objects must not alter helper results; role escalation must fail; RLS must still return zero unauthorized rows; finance-only payout access must remain finance-only. Re-run the full policy and grant audit after the patch.
