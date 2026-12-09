# AGENTS.md — SSG Creator Network

- Read README.md, docs/OPERATIONS_GUIDE.md, docs/RELEASE_GATES.md, docs/OPERATING_CHARTER.md, docs/PUBLIC_CREATOR_PARTNER_DOCTRINE.md and docs/REWARDS-POINTS-POLICY.md before changing partner onboarding, attribution, commissions, payments, rewards or public claims.
- Inspect the actual live PostgreSQL schema and migration history before writing SQL; do not assume numbered files exist at repository root.
- Use referral_links, affiliate_profiles, campaigns and conversions as the last verified canonical attribution tables; recheck current foreign keys before joining.
- Treat CREATE/ALTER/DROP/REVOKE/GRANT as schema or privilege mutations requiring separate approval, staging validation, backup and rollback.
- Keep audits read-only and schema-aware. Missing tables must be reported, not treated as empty datasets.
- Never use client-supplied actor identity or approval booleans as authorization.
- No production migrations, payouts, commission promises, giveaway/paid-entry promotion or historical replay from documentation work.
- Preserve the release holds on existing Agent Live, Patreon/Stripe and stacked Price ID work. Do not merge or deploy payment/migration PRs independently of their required parent and release gates.
- Run tests and CI against the exact PR head; keep demo data clearly labelled.
- Apply Recursive Development to prompts, code, documentation and reports: separate quality scores from system readiness, record actual iterations, identify defects, revise, test and obtain peer review. A 10/10 is a target, not a self-awarded claim; report NEEDS_REVIEW/BLOCKED where evidence is incomplete.
- Public files must not contain private repository names/URLs, account emails, secrets, customer/supplier records, payment account identifiers or confidential pricing.
- No paid API, model, compute or fallback spend. Default budget is USD 0; fail closed if a service requires billing.
- Agents and bots may research, draft, test and route non-binding work. They have zero delegated authority to bind SSG or any customer/supplier, execute trades, enter contracts, change privileged access, or authorize payments, refunds, commissions or payouts.
- CI success is not deployment; a migration file is not proof it has been applied; a webhook row is not proof of collected funds; a commission calculation is not proof of a settled payout.

## Portfolio context directive (2026-12-09)

For project mission, measurable goals, verified status, evidence requirements, approval gates and the current AI-agent task prompt, read [`AI_PROJECT_CONTEXT.md`](AI_PROJECT_CONTEXT.md) before acting. Preserve the existing instructions in this file; the context brief is additive. The $0.00 spend ceiling, feature-branch-only policy, no-merge/no-deploy/no-external-action approval gates and evidence-based reporting are mandatory.
