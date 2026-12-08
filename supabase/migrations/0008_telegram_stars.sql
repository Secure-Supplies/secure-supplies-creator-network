-- Migration 0008: Telegram Stars digital checkout.
-- Additive only. Apply to a staging Supabase project after migration review.
-- No product rows are activated by this migration; checkout remains disabled.
begin;

create table if not exists public.telegram_stars_products (
  product_code text primary key check (product_code ~ '^[a-z0-9][a-z0-9_-]{1,63}$'),
  title text not null check (char_length(title) between 1 and 32),
  description text not null check (char_length(description) between 1 and 255),
  amount_stars integer not null check (amount_stars > 0),
  storage_bucket text not null check (length(trim(storage_bucket)) > 0),
  storage_path text not null check (length(trim(storage_path)) > 0),
  file_name text not null check (length(trim(file_name)) > 0),
  terms_version text not null,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.telegram_stars_orders (
  id uuid primary key default gen_random_uuid(),
  invoice_payload uuid not null unique default gen_random_uuid(),
  created_from_update_id bigint not null unique,
  product_code text not null references public.telegram_stars_products(product_code),
  telegram_user_id bigint not null,
  telegram_chat_id bigint not null,
  amount_stars integer not null check (amount_stars > 0),
  currency text not null default 'XTR' check (currency = 'XTR'),
  status text not null default 'pending'
    check (status in ('pending','pre_checkout','paid','refunded','expired','cancelled')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_telegram_stars_orders_user_created
  on public.telegram_stars_orders(telegram_user_id, created_at desc);

create table if not exists public.telegram_stars_payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.telegram_stars_orders(id),
  telegram_update_id bigint not null unique,
  telegram_payment_charge_id text not null unique,
  provider_payment_charge_id text unique,
  currency text not null check (currency = 'XTR'),
  amount_stars integer not null check (amount_stars > 0),
  paid_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists public.telegram_stars_entitlements (
  order_id uuid primary key references public.telegram_stars_orders(id),
  telegram_user_id bigint not null,
  product_code text not null references public.telegram_stars_products(product_code),
  storage_bucket text not null,
  storage_path text not null,
  file_name text not null,
  delivery_status text not null default 'pending'
    check (delivery_status in ('pending','delivered')),
  delivery_attempts integer not null default 0 check (delivery_attempts >= 0),
  delivered_at timestamptz,
  last_error_code text,
  created_at timestamptz not null default now()
);

create table if not exists public.telegram_stars_webhook_events (
  update_id bigint primary key,
  event_type text not null,
  payload_sha256 text not null check (payload_sha256 ~ '^[a-f0-9]{64}$'),
  signature_verified boolean not null default false,
  status text not null default 'received'
    check (status in ('received','payment_recorded','processed','quarantined','failed')),
  error_code text,
  received_at timestamptz not null default now(),
  processed_at timestamptz
);

create table if not exists public.telegram_stars_refunds (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null unique references public.telegram_stars_payments(id),
  status text not null default 'requested'
    check (status in ('requested','refunded','failed')),
  reason text not null,
  requested_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  processed_at timestamptz
);

alter table public.telegram_stars_products enable row level security;
alter table public.telegram_stars_orders enable row level security;
alter table public.telegram_stars_payments enable row level security;
alter table public.telegram_stars_entitlements enable row level security;
alter table public.telegram_stars_webhook_events enable row level security;
alter table public.telegram_stars_refunds enable row level security;

revoke all on public.telegram_stars_products from anon, authenticated;
revoke all on public.telegram_stars_orders from anon, authenticated;
revoke all on public.telegram_stars_payments from anon, authenticated;
revoke all on public.telegram_stars_entitlements from anon, authenticated;
revoke all on public.telegram_stars_webhook_events from anon, authenticated;
revoke all on public.telegram_stars_refunds from anon, authenticated;

grant all on public.telegram_stars_products to service_role;
grant all on public.telegram_stars_orders to service_role;
grant all on public.telegram_stars_payments to service_role;
grant all on public.telegram_stars_entitlements to service_role;
grant all on public.telegram_stars_webhook_events to service_role;
grant all on public.telegram_stars_refunds to service_role;

create or replace function public.finalize_telegram_stars_payment(
  p_update_id bigint,
  p_invoice_payload uuid,
  p_telegram_user_id bigint,
  p_telegram_chat_id bigint,
  p_currency text,
  p_amount_stars integer,
  p_telegram_payment_charge_id text,
  p_provider_payment_charge_id text default null
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order record;
  v_existing public.telegram_stars_payments%rowtype;
begin
  if p_currency <> 'XTR' or p_amount_stars is null or p_amount_stars <= 0
     or nullif(trim(p_telegram_payment_charge_id), '') is null then
    return jsonb_build_object('status', 'invalid_payment_fields');
  end if;

  select
    o.id, o.invoice_payload, o.product_code, o.telegram_user_id, o.telegram_chat_id,
    o.amount_stars, o.currency, o.status, o.expires_at,
    p.storage_bucket, p.storage_path, p.file_name
  into v_order
  from public.telegram_stars_orders o
  join public.telegram_stars_products p on p.product_code = o.product_code
  where o.invoice_payload = p_invoice_payload
  for update of o;

  if not found then
    return jsonb_build_object('status', 'unknown_order');
  end if;
  if v_order.telegram_user_id <> p_telegram_user_id
     or v_order.telegram_chat_id <> p_telegram_chat_id then
    return jsonb_build_object('status', 'user_or_chat_mismatch');
  end if;
  if v_order.currency <> p_currency or v_order.amount_stars <> p_amount_stars then
    return jsonb_build_object('status', 'amount_or_currency_mismatch');
  end if;
  if v_order.expires_at <= now() and v_order.status <> 'paid' then
    return jsonb_build_object('status', 'order_expired');
  end if;
  if v_order.status not in ('pending','pre_checkout','paid') then
    return jsonb_build_object('status', 'order_not_payable');
  end if;

  select * into v_existing
  from public.telegram_stars_payments
  where telegram_payment_charge_id = p_telegram_payment_charge_id
     or telegram_update_id = p_update_id
     or order_id = v_order.id
  limit 1;

  if found then
    if v_existing.order_id <> v_order.id
       or v_existing.telegram_payment_charge_id <> p_telegram_payment_charge_id then
      return jsonb_build_object('status', 'payment_idempotency_conflict');
    end if;
    insert into public.telegram_stars_entitlements (
      order_id, telegram_user_id, product_code, storage_bucket, storage_path, file_name
    ) values (
      v_order.id, v_order.telegram_user_id, v_order.product_code,
      v_order.storage_bucket, v_order.storage_path, v_order.file_name
    )
    on conflict (order_id) do nothing;
    return jsonb_build_object(
      'status', 'duplicate', 'order_id', v_order.id, 'product_code', v_order.product_code
    );
  end if;

  insert into public.telegram_stars_payments (
    order_id, telegram_update_id, telegram_payment_charge_id,
    provider_payment_charge_id, currency, amount_stars, paid_at
  ) values (
    v_order.id, p_update_id, p_telegram_payment_charge_id,
    nullif(p_provider_payment_charge_id, ''), p_currency, p_amount_stars, now()
  );

  update public.telegram_stars_orders
  set status = 'paid', updated_at = now()
  where id = v_order.id;

  insert into public.telegram_stars_entitlements (
    order_id, telegram_user_id, product_code, storage_bucket, storage_path, file_name
  ) values (
    v_order.id, v_order.telegram_user_id, v_order.product_code,
    v_order.storage_bucket, v_order.storage_path, v_order.file_name
  )
  on conflict (order_id) do nothing;

  update public.telegram_stars_webhook_events
  set status = 'payment_recorded', processed_at = now(), error_code = null
  where update_id = p_update_id;

  return jsonb_build_object(
    'status', 'paid', 'order_id', v_order.id, 'product_code', v_order.product_code
  );
end;
$$;

revoke all on function public.finalize_telegram_stars_payment(
  bigint, uuid, bigint, bigint, text, integer, text, text
) from public, anon, authenticated;
grant execute on function public.finalize_telegram_stars_payment(
  bigint, uuid, bigint, bigint, text, integer, text, text
) to service_role;

commit;
