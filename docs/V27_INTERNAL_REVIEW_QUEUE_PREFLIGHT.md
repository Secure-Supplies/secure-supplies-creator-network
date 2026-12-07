# V27 internal review queue — schema preflight

**Status: blocked pending schema design.** The current Creator Network database inventory does not contain
`public.verified_commercial_leads`, `public.agent_signals`, or the `procurement_reviewer` role.
The existing commercial lead store is `public.ge_lead_records`; affiliate attribution uses
`public.referral_links` and `public.conversions`.

The supplied V27 query is therefore not executable against the current schema. In particular, do not run
its `REVOKE` or `GRANT` statements. The companion SQL file is a read-only catalog preflight only:
it reports object/column/role existence, RLS state and any policies without reading buyer records or
changing privileges.

Before implementing an internal review queue, reconcile whether it should extend `ge_lead_records`
or whether a separately governed lead lifecycle table is justified. Do not create a parallel buyer
database merely to satisfy a proposed module. Any future migration requires an approved schema,
least-privilege role design, explicit RLS policies, rollback plan and separate deployment approval.
