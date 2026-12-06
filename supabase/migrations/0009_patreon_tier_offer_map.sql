-- ============================================================
-- Secure Supplies Creator Partner Network
-- Migration 0009: Patreon membership-tier → offer mapping +
-- webhook quarantine.
--
-- Background: patreon-webhook.ts used to insert conversions with
-- offer_id NULL (the column is NOT NULL), ignored the error, and
-- marked the event processed anyway — 645 processed events, zero
-- conversions. From this migration on, a conversion may only be
-- created with a VERIFIED mapping row.
--
-- The map is seeded EMPTY on purpose. The six historical tier IDs
-- recovered from stored webhook payloads (Free 10532148,
-- Hydrogen Insider 3119080, Hydrogen Hot-Rod Builder 7030130,
-- Nano-Tech Strategist 3119062, Research Apprentice 3114982,
-- Innovation Collaborator 3118995) are UNVERIFIED leads: they must
-- be validated against live Patreon API v2 AND mapped to offers by
-- a human (Daniel) before any row is inserted with verified=true.
-- NEVER seed a mapping by price or name similarity.
--
-- Unmapped-tier events go to patreon_webhook_quarantine for human
-- review; the webhook never converts against a guessed offer.
-- ============================================================

-- ---------- verified tier → offer mapping ----------
create table patreon_tier_offer_map (
  patreon_tier_id text primary key,
  offer_id uuid not null references offers(id),
  verified boolean not null default false,
  verified_at timestamptz,
  verified_by uuid references profiles(id),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger trg_patreon_tier_offer_map_updated_at
  before update on patreon_tier_offer_map
  for each row execute function set_updated_at();

-- ---------- quarantine for unmapped-tier events ----------
create table patreon_webhook_quarantine (
  id uuid primary key default gen_random_uuid(),
  external_event_id text not null unique,
  event_type text not null,
  patreon_tier_id text,
  reason text not null,
  raw_payload jsonb not null,
  resolved_at timestamptz,
  resolved_offer_id uuid references offers(id),
  created_at timestamptz not null default now()
);
create index idx_patreon_quarantine_unresolved
  on patreon_webhook_quarantine(created_at) where resolved_at is null;

-- ---------- RLS ----------
alter table patreon_tier_offer_map enable row level security;
alter table patreon_webhook_quarantine enable row level security;

-- Mapping: staff read; only admins write verified rows.
create policy patreon_tier_map_staff_read on patreon_tier_offer_map for select
  using (is_staff());
create policy patreon_tier_map_admin_write on patreon_tier_offer_map for all
  using (is_admin()) with check (is_admin());

-- Quarantine: staff-only records.
create policy patreon_quarantine_staff_read on patreon_webhook_quarantine for select
  using (is_staff());
create policy patreon_quarantine_admin_all on patreon_webhook_quarantine for all
  using (is_admin()) with check (is_admin());

-- NOTE: no seed rows. The map stays EMPTY until Daniel approves
-- the tier→offer pairs and the tier IDs are validated live.
