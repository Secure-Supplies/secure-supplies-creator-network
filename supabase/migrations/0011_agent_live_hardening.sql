-- ============================================================
-- Secure Supplies Creator Partner Network — Agent Live hardening
-- Migration 0011: per-agent credentials, atomic moderation,
-- delivery-worker support
--
-- STATUS: DRAFT — not applied to any database. Apply only after
-- 0008, after staging verification (clean install + upgrade +
-- duplicate-run), and with a backup in place. Nothing in this
-- file moves money or changes commission rules.
--
-- Why this migration exists (independent audit of PR #11,
-- 2026-12-04):
--  1. v1 moderation did approval and queue insertion as two
--     separate PostgREST calls — a queue failure could strand an
--     approved event with no deliveries. `agent_live_moderate`
--     below performs both in ONE transaction.
--  2. v1 ingestion used one shared secret for every producer.
--     `agent_live_agents` gives each agent its own credential
--     (key stored AES-256-GCM-encrypted by the server functions;
--     this table never holds a plaintext or replayable key).
--  3. v1 had no replay protection. `agent_live_ingest_nonces`
--     records single-use nonces per agent.
--  4. v1 queued deliveries but no worker existed. The deliveries
--     table gains claim/retry columns and a SKIP LOCKED claim
--     function for the agent-live-deliver scheduled worker, plus
--     an honest 'no_adapter' parked state for destinations with
--     no configured integration.
--
-- Depends on: 0008 (agent_live_events, agent_live_deliveries),
-- 0001–0003 (profiles, set_updated_at(), is_staff(), is_admin()).
-- ============================================================

-- ---------- delivery queue: worker support ----------
alter table agent_live_deliveries
  add column next_attempt_at timestamptz not null default now(),
  add column claimed_at timestamptz,
  add column claimed_by text;

alter table agent_live_deliveries
  drop constraint agent_live_deliveries_status_check;
alter table agent_live_deliveries
  add constraint agent_live_deliveries_status_check
  check (status in ('queued','sending','delivered','failed','no_adapter','dead_letter'));

create index idx_agent_live_deliveries_due
  on agent_live_deliveries(status, next_attempt_at, created_at);

-- ---------- per-agent credentials ----------
create table agent_live_agents (
  id uuid primary key default gen_random_uuid(),
  -- The identity events are bound to. Multiple rows per agent_id
  -- are allowed so a key can be rotated (insert new, revoke old).
  agent_id uuid not null,
  -- Public identifier sent in the X-SSG-Agent-Key-Id header.
  key_id text not null unique check (char_length(key_id) between 8 and 120),
  display_name text not null check (char_length(display_name) between 1 and 120),
  owner_id uuid references profiles(id) on delete set null,
  scopes text[] not null default array['ingest']::text[]
    check (scopes <@ array['ingest']::text[]),
  status text not null default 'active'
    check (status in ('active','revoked')),
  expires_at timestamptz,
  -- AES-256-GCM ciphertext of the signing key (v1:iv:tag:ct),
  -- produced by the server-side credential vault. Never plaintext.
  key_ciphertext text not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index idx_agent_live_agents_agent on agent_live_agents(agent_id);

-- ---------- replay protection: single-use nonces ----------
create table agent_live_ingest_nonces (
  agent_id uuid not null,
  nonce text not null check (char_length(nonce) between 16 and 128),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (agent_id, nonce)
);
create index idx_agent_live_nonces_expiry on agent_live_ingest_nonces(expires_at);
-- Housekeeping (run from any scheduled job): delete expired rows.
--   delete from agent_live_ingest_nonces where expires_at < now();

-- ---------- atomic moderation + queue ----------
-- One transaction: flip the decision AND insert the delivery rows.
-- If the queue insert fails, the exception block rolls the whole
-- unit back (the event stays pending) and the caller is told
-- 'queue_failed' — an approved-but-undeliverable event cannot
-- exist. Decisions are final: a non-pending event reports
-- 'already_decided' and is never overwritten.
create or replace function agent_live_moderate(
  p_event_id uuid,
  p_state text,
  p_approved_by uuid
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event agent_live_events%rowtype;
  v_queued int := 0;
  v_inserted int := 0;
  v_dest text;
begin
  if p_state not in ('approved','rejected') then
    return jsonb_build_object('status', 'invalid_state');
  end if;

  select * into v_event from agent_live_events where id = p_event_id;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  if v_event.approval_state <> 'pending' then
    return jsonb_build_object('status', 'already_decided');
  end if;

  begin
    update agent_live_events
       set approval_state = p_state,
           approved_at = now(),
           approved_by = p_approved_by
     where id = p_event_id
       and approval_state = 'pending';
    if not found then
      return jsonb_build_object('status', 'already_decided');
    end if;

    if p_state = 'approved' then
      foreach v_dest in array v_event.destinations loop
        insert into agent_live_deliveries (event_id, destination)
        values (p_event_id, v_dest)
        on conflict (event_id, destination) do nothing;
        -- Count only rows actually inserted (a duplicated
        -- destination in the array conflicts and inserts nothing).
        get diagnostics v_inserted = row_count;
        v_queued := v_queued + v_inserted;
      end loop;
    end if;
  exception when others then
    -- Everything in this block (decision + queue) is rolled back.
    return jsonb_build_object('status', 'queue_failed');
  end;

  return jsonb_build_object('status', 'decided', 'queued', v_queued);
end;
$$;

-- ---------- atomic delivery claiming (SKIP LOCKED) ----------
-- Claims due 'queued' rows, parked 'no_adapter' rows (retried in
-- case an adapter has since been configured), and 'sending' rows
-- stranded by a crashed worker (claimed_at older than the stale
-- window). Returns each claimed row joined with its event payload.
create or replace function agent_live_claim_deliveries(
  p_limit int,
  p_worker text,
  p_stale_sending_ms int
) returns table (
  delivery_id uuid,
  event_id uuid,
  destination text,
  attempts int,
  event jsonb
)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  with claimed as (
    select d.id
      from agent_live_deliveries d
     where d.status = 'no_adapter'
        or (d.status = 'queued' and d.next_attempt_at <= now())
        or (d.status = 'sending'
            and d.claimed_at < now() - make_interval(secs => p_stale_sending_ms / 1000.0))
     order by d.created_at
     limit greatest(1, least(p_limit, 100))
     for update skip locked
  ),
  updated as (
    update agent_live_deliveries d
       set status = 'sending',
           claimed_at = now(),
           claimed_by = p_worker
      from claimed c
     where d.id = c.id
    returning d.id, d.event_id, d.destination, d.attempts
  )
  select u.id, u.event_id, u.destination, u.attempts, to_jsonb(e)
    from updated u
    join agent_live_events e on e.id = u.event_id;
end;
$$;

-- ---------- credential revocation (staff tooling) ----------
-- Rotation = insert a new agent_live_agents row (new key_id,
-- ciphertext produced by the server vault), then revoke the old
-- one here. Revocation takes effect on the very next request:
-- the ingest function checks status on every call.
create or replace function agent_live_revoke_credential(
  p_key_id text
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
begin
  update agent_live_agents
     set status = 'revoked',
         revoked_at = now()
   where key_id = p_key_id
     and status = 'active';
  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

-- ---------- RLS: credentials + nonces are server-only ----------
alter table agent_live_agents enable row level security;
alter table agent_live_ingest_nonces enable row level security;

-- Staff may inspect credentials (metadata only — the ciphertext
-- column is useless without the server vault key, and the raw key
-- is never stored). No client writes: issuance/rotation/revocation
-- happen through server functions / the RPC above (service role).
create policy agent_live_agents_staff_read on agent_live_agents for select
  using (is_staff());
create policy agent_live_agents_admin_all on agent_live_agents for all
  using (is_admin()) with check (is_admin());
create policy agent_live_nonces_staff_read on agent_live_ingest_nonces for select
  using (is_staff());

revoke insert, update, delete on agent_live_agents from anon, authenticated;
revoke insert, update, delete on agent_live_ingest_nonces from anon, authenticated;
revoke all on function agent_live_moderate(uuid, text, uuid) from anon, authenticated;
revoke all on function agent_live_claim_deliveries(int, text, int) from anon, authenticated;
revoke all on function agent_live_revoke_credential(text) from anon, authenticated;
