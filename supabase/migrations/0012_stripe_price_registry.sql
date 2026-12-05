-- Exact Stripe Price ID registry, separated by live/test mode.
-- Rows are inert until independently verified by an authorised reviewer.
create table if not exists stripe_price_registry (
  id uuid primary key default gen_random_uuid(),
  stripe_price_id text not null unique,
  product_line text not null check (product_line in ('entry_package','book','pro_collection','membership','other')),
  livemode boolean not null,
  label text not null,
  currency text check (currency is null or currency ~ '^[A-Z]{3}$'),
  amount_minor bigint check (amount_minor is null or amount_minor >= 0),
  source_evidence text not null,
  active boolean not null default false,
  verified_at timestamptz,
  verified_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint stripe_price_registry_activation_requires_verification
    check (not active or (verified_at is not null and verified_by is not null))
);
create index if not exists stripe_price_registry_mode_line_idx
  on stripe_price_registry (livemode, product_line, active);
alter table stripe_price_registry enable row level security;
create policy stripe_price_registry_admin_read
  on stripe_price_registry for select using (is_admin());

-- Read-only live Stripe catalogue evidence captured 2026-12-05.
-- Six active one-time Extra Tickets / Free Entry Booster Price IDs.
-- Inactive until a second finance reviewer verifies the classification.
insert into stripe_price_registry
  (stripe_price_id, product_line, livemode, label, currency, amount_minor, source_evidence, active)
values
  ('price_1UfLgjJ5CIpRanK4sbrmUoQT', 'entry_package', true, '$10 Extra Tickets', 'USD', 1000,
   'Product prod_Vgj8lSoBtOsv5H; $10=10 Extra Tickets; active live one-time Price; Stripe catalogue read 2026-12-05', false),
  ('price_1UinOqJ5CIpRanK4bU7lk1LI', 'entry_package', true, '$30 Bronze Extra Tickets', 'USD', 3000,
   'Product prod_VkHyFDgngF7svs; $30=30 Extra Tickets Bronze Package; active live one-time Price; Stripe catalogue read 2026-12-05', false),
  ('price_1UinRQJ5CIpRanK4Y0wC5SD8', 'entry_package', true, '$50 Silver Extra Tickets', 'USD', 5000,
   'Product prod_VkI1Qy3sHt9oRY; $50=50 Extra Tickets Silver Package; active live one-time Price; Stripe catalogue read 2026-12-05', false),
  ('price_1UinTGJ5CIpRanK42bWAiwPP', 'entry_package', true, '$100 Gold Extra Tickets', 'USD', 10000,
   'Product prod_VkI3WvMkX1X9Oi; $100=100 Extra Tickets Gold Package; active live one-time Price; Stripe catalogue read 2026-12-05', false),
  ('price_1UinUrJ5CIpRanK4KXCeyx5x', 'entry_package', true, '$200 Elite Extra Tickets', 'USD', 20000,
   'Product prod_VkI5VdoCKNMISQ; $200=200 Extra Tickets Elite Package; active live one-time Price; Stripe catalogue read 2026-12-05', false),
  ('price_1UinWeJ5CIpRanK4j1X7gPBV', 'entry_package', true, '$500 Platinum Extra Tickets', 'USD', 50000,
   'Product prod_VkI6Jy65lD0OHz; $500=500 Extra Tickets Platinum Package; active live one-time Price; Stripe catalogue read 2026-12-05', false)
on conflict (stripe_price_id) do nothing;
