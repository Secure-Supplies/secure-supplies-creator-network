-- ============================================================
-- Migration 0006: extend Stripe product lines
--
-- 0005 seeded three product lines (entry_package 30%, book 40%,
-- pro_collection 50%). The published programme terms
-- (docs/AGENT-PAYMENTS.md) also include memberships at 30%, and
-- the webhook metadata contract (netlify/lib/stripe/
-- product-lines.ts) defines an 'other' line for unclassified
-- products. This migration:
--   * widens the product_line CHECK constraints on
--     stripe_product_line_rates and stripe_commission_entries to
--     include 'membership' and 'other';
--   * seeds membership at 3000 bps (30%), version 1.
--
-- 'other' deliberately gets NO rate row: a payment resolving to
-- 'other' is recorded by the webhook and skipped
-- ('no_rate_configured') until staff insert a rate on purpose.
-- Rates remain data, never code.
-- ============================================================

alter table stripe_product_line_rates
  drop constraint stripe_product_line_rates_product_line_check;
alter table stripe_product_line_rates
  add constraint stripe_product_line_rates_product_line_check
  check (product_line in ('entry_package','book','pro_collection','membership','other'));

alter table stripe_commission_entries
  drop constraint stripe_commission_entries_product_line_check;
alter table stripe_commission_entries
  add constraint stripe_commission_entries_product_line_check
  check (product_line in ('entry_package','book','pro_collection','membership','other'));

insert into stripe_product_line_rates (product_line, rate_bps, version) values
  ('membership', 3000, 1);
