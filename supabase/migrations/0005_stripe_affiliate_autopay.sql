-- ============================================================
-- Secure Supplies Creator Partner Network — Stripe auto-pay
-- Migration 0005: Stripe Connect affiliate onboarding, Stripe
-- commission ledger, product-line rates, auto-payout batches
--
-- Design notes:
--  * Money is integer minor units; currency is ISO 4217 (as 0001).
--  * Commission rates live in stripe_product_line_rates as DATA
--    (versioned rows), never hard-coded in application logic.
--    Seeded v1: entry_package 30%, book 40%, pro_collection 50%.
--  * Idempotency is enforced in the database: stripe_event_id is
--    UNIQUE on stripe_commission_entries, on top of the existing
--    webhook_events (source, external_event_id) unique key.
--  * tenant_id follows the Growth Engine tenant model (0004):
--    nullable FK to ge_tenants so rows can be tenant-scoped as
--    tenants adopt Stripe sales; RLS combines the commerce
--    policies of 0003 (affiliate sees only own rows, staff see
--    all) with tenant-member visibility where tenant_id is set.
--  * The service role (server functions only) bypasses RLS.
--    No Stripe secret, card, or bank data is stored anywhere in
--    these tables — only Stripe object ids and masked status.
-- ============================================================

-- ---------- product-line commission rates (config as data) ----------
create table stripe_product_line_rates (
  id uuid primary key default gen_random_uuid(),
  product_line text not null check (product_line in ('entry_package','book','pro_collection')),
  rate_bps int not null check (rate_bps between 0 and 10000),
  version int not null check (version >= 1),
  effective_from timestamptz not null default now(),
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  unique (product_line, version)
);
create index idx_stripe_rates_line_effective
  on stripe_product_line_rates(product_line, effective_from desc);

insert into stripe_product_line_rates (product_line, rate_bps, version) values
  ('entry_package', 3000, 1),
  ('book', 4000, 1),
  ('pro_collection', 5000, 1);

-- ---------- Stripe Connect accounts (one per affiliate) ----------
create table stripe_connect_accounts (
  id uuid primary key default gen_random_uuid(),
  affiliate_id uuid not null unique references affiliate_profiles(id) on delete cascade,
  tenant_id uuid references ge_tenants(id) on delete set null,
  stripe_account_id text not null unique,
  status text not null default 'onboarding'
    check (status in ('onboarding','active','restricted','disabled')),
  charges_enabled boolean not null default false,
  payouts_enabled boolean not null default false,
  details_submitted boolean not null default false,
  country_code text check (country_code ~ '^[A-Z]{2}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_stripe_connect_tenant on stripe_connect_accounts(tenant_id);

-- ---------- Stripe commission ledger ----------
create table stripe_commission_entries (
  id uuid primary key default gen_random_uuid(),
  stripe_event_id text not null unique, -- Stripe event id: idempotency key
  stripe_object_id text not null,       -- checkout session or payment intent id
  affiliate_id uuid not null references affiliate_profiles(id),
  tenant_id uuid references ge_tenants(id) on delete set null,
  product_line text not null check (product_line in ('entry_package','book','pro_collection')),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  gross_amount_minor bigint not null check (gross_amount_minor >= 0),
  rate_bps int not null check (rate_bps between 0 and 10000),
  rate_version int not null,
  commission_amount_minor bigint not null, -- may be negative for reversals
  status text not null default 'confirmed'
    check (status in ('confirmed','paid','reversed','voided')),
  payout_item_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_stripe_commissions_affiliate
  on stripe_commission_entries(affiliate_id, status);
create index idx_stripe_commissions_tenant
  on stripe_commission_entries(tenant_id);

-- ---------- auto-payout batches & items ----------
create table stripe_payout_batches (
  id uuid primary key default gen_random_uuid(),
  batch_reference text not null unique,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  total_amount_minor bigint not null default 0,
  status payout_status not null default 'draft',
  created_by uuid references profiles(id),
  approved_by uuid references profiles(id),
  human_approved_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table stripe_payout_items (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references stripe_payout_batches(id) on delete cascade,
  affiliate_id uuid not null references affiliate_profiles(id),
  connect_account_id uuid not null references stripe_connect_accounts(id),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  amount_minor bigint not null check (amount_minor > 0),
  stripe_transfer_id text unique,
  status payout_status not null default 'draft',
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_stripe_payout_items_affiliate on stripe_payout_items(affiliate_id);

alter table stripe_commission_entries
  add constraint fk_stripe_commission_payout_item
  foreign key (payout_item_id) references stripe_payout_items(id);

-- ---------- updated_at triggers (0002's sweep predates these tables) ----------
create trigger trg_stripe_connect_accounts_updated_at
  before update on stripe_connect_accounts
  for each row execute function set_updated_at();
create trigger trg_stripe_commission_entries_updated_at
  before update on stripe_commission_entries
  for each row execute function set_updated_at();
create trigger trg_stripe_payout_batches_updated_at
  before update on stripe_payout_batches
  for each row execute function set_updated_at();
create trigger trg_stripe_payout_items_updated_at
  before update on stripe_payout_items
  for each row execute function set_updated_at();

-- ---------- RLS ----------
alter table stripe_product_line_rates enable row level security;
alter table stripe_connect_accounts enable row level security;
alter table stripe_commission_entries enable row level security;
alter table stripe_payout_batches enable row level security;
alter table stripe_payout_items enable row level security;

-- Rates are program terms: any authorised affiliate or staff may read;
-- only admins may write new versions.
create policy stripe_rates_read on stripe_product_line_rates for select
  using (is_staff() or my_affiliate_id() is not null);
create policy stripe_rates_admin_write on stripe_product_line_rates for all
  using (is_admin()) with check (is_admin());

-- Connect accounts: the affiliate sees only their own account; staff all.
create policy stripe_connect_self_read on stripe_connect_accounts for select
  using (affiliate_id = my_affiliate_id() or is_staff()
         or (tenant_id is not null and ge_is_tenant_member(tenant_id)));
create policy stripe_connect_admin_all on stripe_connect_accounts for all
  using (is_admin()) with check (is_admin());

-- Commission ledger: affiliate sees only their own entries; staff all.
create policy stripe_commissions_self_read on stripe_commission_entries for select
  using (affiliate_id = my_affiliate_id() or is_staff()
         or (tenant_id is not null and ge_is_tenant_member(tenant_id)));
create policy stripe_commissions_admin_all on stripe_commission_entries for all
  using (is_admin()) with check (is_admin());

-- Payout batches are staff-only records.
create policy stripe_payout_batches_staff_read on stripe_payout_batches for select
  using (is_staff());
create policy stripe_payout_batches_admin_all on stripe_payout_batches for all
  using (is_admin()) with check (is_admin());

-- Payout items: affiliate sees their own items; staff all.
create policy stripe_payout_items_self_read on stripe_payout_items for select
  using (affiliate_id = my_affiliate_id() or is_staff());
create policy stripe_payout_items_admin_all on stripe_payout_items for all
  using (is_admin()) with check (is_admin());
