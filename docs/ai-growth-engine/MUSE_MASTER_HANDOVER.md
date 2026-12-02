# Muse AI — Secure Supplies Group Master Handover

## Objective

Take ownership of the engineering execution for the SSG AI Growth Engine using the existing GitHub repository. Audit first, then build a tested, secure, multi-tenant SaaS with human and AI-agent access. This handover is an execution brief, not a claim that the product is already implemented.

## Source of truth

- Repository: https://github.com/SecureSupplies/secure-supplies-creator-network
- Working branch: `feature/ai-reel-intelligence-v1`
- Growth Engine specification: `docs/ai-growth-engine/SSG_AI_GROWTH_ENGINE_MASTER_BUILD_SPEC.md`
- Initial audit: `docs/ai-growth-engine/AUDIT_REPORT.md`
- Related Reel Intelligence specification: `docs/reel-intelligence/AI_REEL_INTELLIGENCE_BUILD_PROMPT.md`

## Access requirements

Use the GitHub account authorised by the owner. Confirm repository and branch access before making changes. Netlify and Stripe require their own separate owner authorisations; do not assume that GitHub access grants access to either platform. Never ask the owner to paste passwords, API tokens, private keys, Stripe secret keys, or Netlify personal access tokens into chat, prompts, source files, or commits. Use the provider's OAuth/authorised connection flow or secure environment/secret manager.

## Immediate task list

### Task 1 — Complete repository audit
1. Read the master specification and initial audit.
2. Enumerate all files in the recursive tree.
3. Identify actual app frameworks, package managers, app entry points, server functions, API routes, database migrations, tests and CI workflows.
4. Inspect current authentication, roles, tenant model, database policies and existing billing/affiliate/CRM features.
5. Identify the current Netlify site and deployment configuration from non-secret repository files after Netlify access is active.
6. Identify Stripe mode, existing products/prices, webhook endpoints and account capability state only after Stripe access is active.
7. Produce a reuse map and an implementation gap report. Do not duplicate existing systems.

### Task 2 — Secure engineering baseline
- Work only on the feature branch.
- Add/extend tests before risky changes.
- Use migrations and tenant-safe Row Level Security where applicable.
- Validate permissions on the server, not only in the UI.
- Use managed secrets and environment variables.
- Add audit logging, rate limits, input validation and structured errors.
- Add CI checks only after confirming the correct commands and workflows.
- Do not alter production configuration or live data without explicit owner approval.

### Task 3 — Build first vertical slice
Build Social Lead Intelligence first, using authorised data sources and a test/mock provider initially. Include:
- tenant-scoped project/job creation;
- queued/running/completed/failed job lifecycle;
- source provenance and timestamps;
- business-only lead records where lawful;
- deduplication and configurable scoring;
- permission/consent and suppression tracking;
- export and usage metering;
- tests for tenant isolation and access control.

Do not scrape private follower/member lists, bypass platform access controls, forcibly add users to groups, or send unsolicited bulk messages.

### Task 4 — Billing and agent interfaces
After account authorisation and code audit:
- implement Stripe test-mode subscriptions/credit packs;
- signed and idempotent webhooks;
- append-only usage ledger with reserve/settle/release;
- spend caps and usage receipts;
- authenticated REST API and OpenAPI contract;
- MCP tools with scoped credentials and structured responses;
- machine-readable payment-required response and hosted checkout handoff where supported.
MCP is not a payment rail. Verify any agentic payment capability against Stripe account eligibility and the supported client protocol.

### Task 5 — Expand modules
Add Community Intelligence and Competitor & Market Signals on the shared platform. Use public/authorised data and preserve provenance, opt-out and suppression controls.

## Release boundaries

Do not merge to `main`, deploy production, change repository visibility, create live Stripe charges, modify production environment variables, or change customer data without explicit owner approval. Use Stripe test mode and Netlify deploy previews first.

## Required outputs

Maintain:
- `AUDIT_REPORT.md`
- `ARCHITECTURE.md`
- `DATABASE_SCHEMA.md`
- `SECURITY_AND_PRIVACY.md`
- `STRIPE_BILLING.md`
- `MCP_AND_AGENT_INTEGRATION.md`
- `API_REFERENCE.md`
- `DEPLOYMENT_GUIDE.md`
- `OPERATOR_MANUAL.md`
- `TEST_REPORT.md`
- `RELEASE_CHECKLIST.md`
- `CHANGELOG.md`

At each milestone report commit SHA, changed files, tests actually run, results, known defects, costs/risks and owner approvals needed. Never claim 10/10 without measurable acceptance evidence.
