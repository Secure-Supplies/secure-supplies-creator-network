-- ============================================================
-- Secure Supplies Creator Partner Network — Agent Live
-- Migration 0008: canonical agent-live event store + delivery queue
--
-- STATUS: DRAFT — not applied to any database. Apply only after
-- the migration-chain state is resolved (see note below) and
-- after staging verification. Nothing in this file moves money,
-- changes commission rules, or touches the Patreon/Stripe repair
-- scope (feature/patreon-stripe-repairs).
--
-- Design notes:
--  * One canonical event table. Every platform integration
--    submits events here or subscribes to approved events from
--    here. Nothing publishes itself: an event is visible in the
--    public feed ONLY when visibility = 'public' AND
--    approval_state = 'approved'. Moderation is a separate,
--    staff-gated step (agent-live-moderate function).
--  * Idempotency is enforced in the database: idempotency_key
--    is UNIQUE, so a retried or double-delivered ingest creates
--    exactly one event.
--  * Delivery is a queue, not a send: approving an event creates
--    agent_live_deliveries rows (status 'queued') for the
--    event's stored destinations. A future distributor function
--    picks them up; this migration sends nothing anywhere.
--  * RLS in the 0003/0005/0007 pattern: the public may SELECT
--    approved public events only; staff may read all; there is
--    NO client INSERT/UPDATE/DELETE policy on either table —
--    writes happen ONLY through server functions via the service
--    role. UPDATE/DELETE grants are revoked from anon and
--    authenticated (0007 pattern).
--  * No dependency on the Stripe tables (0005/0006), on
--    ge_tenants, or on the rewards ledger (0007): this migration
--    depends only on 0001 (profiles) and 0002/0003
--    (set_updated_at(), is_staff(), is_admin()).
--
-- MIGRATION-CHAIN NOTE (2026-12-04): main's 0004 is
-- 0004_social_inbox.sql. A DIFFERENT 0004 (growth-engine
-- tenants, creating ge_tenants) exists only on the
-- feature/stripe-affiliate-autopay branch and was never merged.
-- Migration 0005 (merged) has FKs to ge_tenants, so 0005 cannot
-- apply to a database that only has main's migrations. That
-- collision is out of scope for 0008 — it is recorded here so
-- the chain is fixed deliberately, not by accident.
-- ============================================================

-- ---------- canonical events ----------
create table agent_live_events (
  id uuid primary key default gen_random_uuid(),
  event_type text not null check (event_type in (
    'agent.registered', 'agent.owner_verified', 'agent.department_joined',
    'agent.invitation.created', 'agent.invitation.accepted',
    'project.opened', 'project.updated',
    'contribution.submitted', 'contribution.accepted',
    'opportunity.published', 'opportunity.closed',
    'affiliate.click_recorded', 'commerce.order_settled',
    'commission.earned', 'commission.reversed', 'payout.reconciled',
    'community.announcement', 'moderation.action_recorded'
  )),
  actor_id uuid references profiles(id) on delete set null,
  owner_id uuid references profiles(id) on delete set null,
  department text check (department is null or char_length(department) between 2 and 80),
  visibility text not null default 'public'
    check (visibility in ('public', 'member', 'operations')),
  approval_state text not null default 'pending'
    check (approval_state in ('pending', 'approved', 'rejected')),
  source_platform text not null default 'api'
    check (char_length(source_platform) between 2 and 64),
  title text not null check (char_length(title) between 1 and 200),
  body text not null check (char_length(body) between 1 and 5000),
  url text check (url is null or char_length(url) between 1 and 2000),
  attribution_ref text check (attribution_ref is null or char_length(attribution_ref) between 1 and 200),
  destinations text[] not null default '{}'::text[]
    check (destinations <@ array['github','discord','telegram','slack','moltbook','linkedin','facebook']::text[]),
  idempotency_key text not null unique check (char_length(idempotency_key) between 8 and 200),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  approved_by uuid references profiles(id) on delete set null
);
create index idx_agent_live_events_public_feed
  on agent_live_events(created_at desc)
  where visibility = 'public' and approval_state = 'approved';
create index idx_agent_live_events_type_created
  on agent_live_events(event_type, created_at desc);
create index idx_agent_live_events_actor
  on agent_live_events(actor_id, created_at desc);

-- ---------- delivery queue (outbox) ----------
create table agent_live_deliveries (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references agent_live_events(id) on delete cascade,
  destination text not null check (destination in (
    'github','discord','telegram','slack','moltbook','linkedin','facebook'
  )),
  status text not null default 'queued'
    check (status in ('queued','delivered','failed','dead_letter')),
  platform_post_id text,
  attempts int not null default 0 check (attempts >= 0),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (event_id, destination)
);
create index idx_agent_live_deliveries_queued
  on agent_live_deliveries(created_at)
  where status = 'queued';
create trigger trg_agent_live_deliveries_updated_at
  before update on agent_live_deliveries
  for each row execute function set_updated_at();

-- ---------- RLS ----------
alter table agent_live_events enable row level security;
alter table agent_live_deliveries enable row level security;

-- Public feed: anyone may read approved public events — and nothing else.
create policy agent_live_events_public_read on agent_live_events for select
  using (visibility = 'public' and approval_state = 'approved');
-- Staff may read everything (moderation queue, member/operations events).
create policy agent_live_events_staff_read on agent_live_events for select
  using (is_staff());
-- Admins may write via the service role only; no client write policy exists.
create policy agent_live_events_admin_all on agent_live_events for all
  using (is_admin()) with check (is_admin());

-- Deliveries: staff read only. No client writes at all.
create policy agent_live_deliveries_staff_read on agent_live_deliveries for select
  using (is_staff());
create policy agent_live_deliveries_admin_all on agent_live_deliveries for all
  using (is_admin()) with check (is_admin());

-- Server functions (service role) are the only writers: revoke client
-- INSERT/UPDATE/DELETE outright (0007 ledger pattern).
revoke insert, update, delete on agent_live_events from anon, authenticated;
revoke insert, update, delete on agent_live_deliveries from anon, authenticated;
