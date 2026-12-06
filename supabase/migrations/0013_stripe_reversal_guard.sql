-- ============================================================
-- Secure Supplies Creator Partner Network
-- Migration 0013: atomic refund/dispute reversal guard.
--
-- Defect: the reversal cap was enforced in application code as
-- read-prior-reversals-then-insert. Two refund/dispute events for the
-- same payment processed concurrently both read the same prior total
-- and both inserted, over-reversing the affiliate's commission
-- (e.g. cumulative charge.refunded 3000 then 5000 -> 8000 reversed for
-- a 5000 refund).
--
-- Fix (enforced IN THE DATABASE, under a row lock):
--  * BEFORE INSERT trigger on stripe_commission_entries for rows with
--    reverses_entry_id. It locks the ORIGINAL commission row
--    (SELECT ... FOR UPDATE), so concurrent reversals of one payment
--    are serialised; then recomputes the true prior totals.
--  * Optimistic check: the application states the prior gross totals
--    it based its delta on (expected_prior_*). If they no longer match
--    -> SQLSTATE 40001 'stale_reversal_state'. The webhook returns 500,
--    the event stays unprocessed, Stripe redelivers, and the delta is
--    recomputed from fresh totals. Nothing is ever double-reversed.
--  * Hard caps: total reversed commission <= original commission;
--    total reinstated <= total reversed; same affiliate as original.
--
-- Requires 0005 and 0010 (reverses_entry_id). Forward-only, re-runnable.
-- ============================================================

alter table stripe_commission_entries
  add column if not exists expected_prior_reversed_gross bigint,
  add column if not exists expected_prior_reinstated_gross bigint;

create or replace function stripe_guard_commission_reversal()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  orig_affiliate uuid;
  orig_commission bigint;
  rev_gross bigint;
  rein_gross bigint;
  rev_comm bigint;
  rein_comm bigint;
begin
  if new.reverses_entry_id is null then
    return new;
  end if;

  select affiliate_id, commission_amount_minor
    into orig_affiliate, orig_commission
    from public.stripe_commission_entries
   where id = new.reverses_entry_id
     for update;
  if not found then
    raise exception 'reversal_original_not_found';
  end if;
  if orig_affiliate <> new.affiliate_id then
    raise exception 'reversal_affiliate_mismatch';
  end if;
  if new.commission_amount_minor = 0 then
    raise exception 'reversal_amount_must_not_be_zero';
  end if;

  select coalesce(sum(gross_amount_minor) filter (where commission_amount_minor < 0), 0),
         coalesce(sum(gross_amount_minor) filter (where commission_amount_minor > 0), 0),
         coalesce(sum(-commission_amount_minor) filter (where commission_amount_minor < 0), 0),
         coalesce(sum(commission_amount_minor) filter (where commission_amount_minor > 0), 0)
    into rev_gross, rein_gross, rev_comm, rein_comm
    from public.stripe_commission_entries
   where reverses_entry_id = new.reverses_entry_id;

  if new.expected_prior_reversed_gross is not null
     and (new.expected_prior_reversed_gross <> rev_gross
          or coalesce(new.expected_prior_reinstated_gross, 0) <> rein_gross) then
    raise exception 'stale_reversal_state' using errcode = '40001';
  end if;

  if new.commission_amount_minor < 0 and rev_comm - new.commission_amount_minor > orig_commission then
    raise exception 'reversal_exceeds_original_commission';
  end if;
  if new.commission_amount_minor > 0 and rein_comm + new.commission_amount_minor > rev_comm then
    raise exception 'reinstatement_exceeds_reversed_amount';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_stripe_guard_commission_reversal on stripe_commission_entries;
create trigger trg_stripe_guard_commission_reversal
  before insert on stripe_commission_entries
  for each row execute function stripe_guard_commission_reversal();
