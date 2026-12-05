-- ============================================================
-- Secure Supplies Creator Partner Network
-- Migration 0010: Stripe payout states — distinguish a Connect
-- transfer from a completed bank payout, and link reversals.
--
-- Background: the autopay code marked a payout item and its
-- commission entries 'paid' the moment a Stripe Connect transfer
-- succeeded. A transfer only moves money to the affiliate's
-- connected Stripe balance; it is not proof of bank settlement.
--
-- This migration:
--   * adds 'transferred' to payout_status (transfer succeeded,
--     bank payout pending);
--   * adds bank_payout_status + transferred_at to
--     stripe_payout_items ('paid' is reserved for a later
--     reconciliation step that confirms bank settlement);
--   * widens the stripe_commission_entries status check to include
--     'transferred';
--   * adds reverses_entry_id so reversal entries link to the
--     original commission (migration 0005 predates it);
--   * adds a partial unique index on stripe_object_id so one
--     payment can never earn two commissions (a Stripe Checkout
--     payment produces BOTH checkout.session.completed and
--     payment_intent.succeeded for the same payment intent).
--
-- APPLY ORDER: run the ALTER TYPE statement below ON ITS OWN
-- first. `ALTER TYPE ... ADD VALUE` cannot run inside a
-- transaction block, so it must not be batched with the rest of
-- this file in a single transaction. Then run the remaining
-- statements. Requires migrations 0005 (and 0004, for the
-- ge_tenants references in 0005) to be applied first.
-- ============================================================

-- STEP A — run this statement alone, outside any transaction:
alter type payout_status add value if not exists 'transferred';

-- STEP B — the rest of the migration:
alter table stripe_payout_items
  add column if not exists bank_payout_status text not null default 'pending'
    check (bank_payout_status in ('pending', 'paid', 'failed', 'not_applicable'));
alter table stripe_payout_items
  add column if not exists transferred_at timestamptz;

alter table stripe_commission_entries
  add column if not exists reverses_entry_id uuid references stripe_commission_entries(id);

alter table stripe_commission_entries
  drop constraint if exists stripe_commission_entries_status_check;
alter table stripe_commission_entries
  add constraint stripe_commission_entries_status_check
    check (status in ('confirmed', 'transferred', 'paid', 'reversed', 'voided'));

-- One payment, one commission: reversal rows (which carry
-- reverses_entry_id) are excluded, as are their own object ids.
create unique index if not exists idx_stripe_commissions_object_unique
  on stripe_commission_entries (stripe_object_id) where reverses_entry_id is null;
