# AGENTS.md — Creator Partner Network

All contributors and AI agents must follow [the Creator Partner Network Operating Charter](docs/OPERATING_CHARTER.md) and the existing repository safety, compliance and release controls. This repository's purpose is to operate creator onboarding, approved campaigns, compliant content workflows, attribution, verified conversion reconciliation and manually gated finance operations. It is not a general agent work board.

## Mandatory execution rules
- Read the operating charter, root README, relevant docs and existing tests before changing code.
- Treat demo mode and mock data as non-production; do not claim production readiness without live deployment and end-to-end evidence.
- Do not activate payouts, change commission rates, issue refunds, alter Stripe settings, publish campaigns or apply production migrations without explicit owner/finance approval.
- Never expose credentials, private customer data, bank details, payment identifiers or raw webhook payloads.
- Use branches and pull requests; inspect the diff and run the relevant test/build suite before requesting review.
- Record evidence, limitations, deployment SHA, environment and rollback path for every release claim.
- Report unknown states as UNKNOWN. A CI pass, merged PR or populated demo UI is not proof of production operation.
