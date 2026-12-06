-- ============================================================
-- Migration 0004: Direct social connectors + unified inbox
-- (Agentic Growth Network, step 1)
--
--  * social_posts   — posts published via publish-direct (Bluesky, Telegram)
--  * social_inbox   — replies / mentions / discussion messages pulled from platforms
--  * social_sync_state — per-platform sync cursor
-- Writes happen ONLY through server functions (service role). Staff may read.
-- Every outbound post/reply records the approving human (approved_by / reply_approved_by).
-- ============================================================

create table social_posts (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('bluesky','telegram')),
  text text not null,
  status text not null check (status in ('published','failed')),
  drafted_by text,
  approved_by uuid not null references profiles(id),
  remote_id text,
  remote_ref jsonb,
  error text,
  created_at timestamptz not null default now(),
  published_at timestamptz
);

create table social_inbox (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('bluesky','telegram')),
  remote_id text not null,
  remote_ref jsonb not null default '{}'::jsonb,
  author text,
  text text,
  received_at timestamptz,
  status text not null default 'open' check (status in ('open','reply_drafted','sending','replied','dismissed')),
  reply_text text,
  reply_drafted_by text,
  reply_approved_by uuid references profiles(id),
  reply_remote_id text,
  replied_at timestamptz,
  created_at timestamptz not null default now(),
  unique (platform, remote_id)
);
create index social_inbox_status_idx on social_inbox (status, received_at desc);

create table social_sync_state (
  platform text primary key,
  cursor text,
  synced_at timestamptz
);

alter table social_posts enable row level security;
alter table social_inbox enable row level security;
alter table social_sync_state enable row level security;

-- Staff can read; no client role can insert/update/delete (service role bypasses RLS).
create policy social_posts_staff_read on social_posts for select using (is_staff());
create policy social_inbox_staff_read on social_inbox for select using (is_staff());
create policy social_sync_state_admin_read on social_sync_state for select using (is_admin());
