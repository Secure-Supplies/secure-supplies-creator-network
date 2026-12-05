-- Stripe payment-link / Price registry.
-- Rows are inert until an operator verifies the real Stripe IDs and explicitly activates them.
-- This registry is a classification source only; rates remain in stripe_product_line_rates.
create table if not exists stripe_price_registry (
  id uuid primary key default gen_random_uuid(),
  stripe_payment_link_id text unique,
  stripe_price_id text unique,
  product_line text not null check (product_line in ('entry_package','book','pro_collection','membership','other')),
  label text not null,
  currency text check (currency is null or currency ~ '^[A-Z]{3}$'),
  amount_minor bigint check (amount_minor is null or amount_minor >= 0),
  active boolean not null default false,
  verified_at timestamptz,
  verified_by uuid references profiles(id),
  source_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint stripe_price_registry_has_stripe_id
    check (stripe_payment_link_id is not null or stripe_price_id is not null),
  constraint stripe_price_registry_activation_requires_verification
    check (not active or (verified_at is not null and verified_by is not null))
);

create index if not exists stripe_price_registry_active_line_idx
  on stripe_price_registry (product_line, active);

alter table stripe_price_registry enable row level security;

-- Read-only for administrators. Server functions use the service role.
create policy stripe_price_registry_admin_read
  on stripe_price_registry for select
  using (is_admin());
