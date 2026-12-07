# AGENTS.md — SSG Creator Network

- Read README.md, docs/OPERATIONS_GUIDE.md and docs/RELEASE_GATES.md before schema or attribution changes.
- Inspect the actual live PostgreSQL schema and migration history before writing SQL; do not assume numbered files exist at repository root.
- Use referral_links, affiliate_profiles, campaigns and conversions as the last verified canonical attribution tables; recheck current foreign keys before joining.
- Treat CREATE/ALTER/DROP/REVOKE/GRANT as schema or privilege mutations requiring separate approval and rollback.
- Keep audits read-only and schema-aware. Missing tables must be reported, not treated as empty datasets.
- Never use client-supplied actor identity or approval booleans as authorization.
- No production migrations, payouts, commission promises, giveaway/paid-entry promotion or historical replay from documentation work.
- Run tests and CI against the exact PR head; keep demo data clearly labelled.
