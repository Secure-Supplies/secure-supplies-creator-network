# SSG AI Growth Engine
## Product, Architecture, Monetisation, Agent Distribution & Build Prompt
**Owner:** Donatelli LLC d/b/a Secure Supplies Group  
**Repository:** SecureSupplies/secure-supplies-creator-network  
**Target branch:** feature/ai-reel-intelligence-v1  
**Edition:** 1.0 — commercial build blueprint, 2 December 2026

> This is a build specification, not a claim that the SaaS is already deployed or Stripe billing is configured. Implement in the feature branch, validate in staging, and obtain owner approval before production launch.

## 1. Executive decision

Build one multi-tenant SaaS product with three services sharing identity, billing, usage metering, audit, CRM export and an agent-facing interface:

1. **Community Intelligence** — community discovery, public-topic analysis, opt-in member acquisition, referral and engagement analytics.
2. **Social Lead Intelligence** — business prospect discovery from permitted sources, company enrichment, role/industry classification, lead scoring and permission-based outreach workflows.
3. **Competitor & Market Signals** — public competitor monitoring, public advertising/creative signals, product/offer/pricing changes, market alerts and CRM task generation.

Do not implement forced Telegram member transfers, private follower harvesting, scraping behind logins, session-cookie collection, unsolicited bulk DMs, or copying a competitor's non-public ad-lead audience. These create platform, privacy and deliverability risks. The product must use licensed/authorised data, platform-approved APIs, public business sources where lawful, user-provided first-party data with documented rights, and opt-in invitations/outreach.

## 2. Product architecture

### Repository integration constraints
The existing repository is a Vite + TypeScript application with Netlify configuration and Supabase-related files. Inspect package.json, src, supabase, netlify, authentication, database migrations, current billing and affiliate code before implementation. Reuse compatible conventions. Do not replace the existing identity provider, member database, creator/affiliate workflows, calculators, or payment logic. Do not create a second competing user table or payment system without a migration plan.

### Target architecture
- Existing Vite client: add a clearly isolated SSG AI Growth Engine route/feature.
- Existing Supabase: tenant, project, API key metadata, usage ledger, jobs, audit events, affiliate attribution and entitlements. Enable Row Level Security for every tenant-owned table.
- Netlify Functions: lightweight authenticated API façade, checkout session creation, Stripe webhook verification and short orchestration tasks only.
- Separate worker service: media-independent research/enrichment jobs, scheduled monitoring and long-running tasks. Never run long jobs or browser automation inside short-lived Netlify functions.
- Stripe: Checkout, Billing, Customer Portal, subscriptions, one-time credit packs, usage-based meters where suitable, webhook-driven entitlement updates.
- MCP server: remote agent tools with OAuth/API-key authentication, scoped permissions, per-tool quotas and structured outputs.
- REST API + OpenAPI: stable versioned interface for agents and human integrations.
- Optional A2A Agent Card: publish capability metadata and task endpoint for agent-to-agent discovery.
- Public docs: /developers, /pricing, /trust, /status, /llms.txt, /openapi.json, /.well-known/agent-card.json and MCP endpoint documentation.

### Logical services
- Identity & tenant service
- Entitlement and plan service
- Billing adapter
- Usage ledger and idempotent metering
- Community intelligence adapters
- Business lead intelligence adapters
- Competitor signal adapters
- Job queue and worker
- Evidence/provenance store
- MCP tool server
- Affiliate attribution and commission ledger
- Admin, audit and abuse controls

## 3. Agent-first product design

Expose small, deterministic tools. Initial MCP tool names:
- ssg.search_business_prospects
- ssg.enrich_company
- ssg.score_lead
- ssg.analyse_public_community
- ssg.find_community_partnerships
- ssg.monitor_competitor
- ssg.get_market_signals
- ssg.create_outreach_draft
- ssg.export_leads
- ssg.get_usage_and_balance
- ssg.get_pricing_and_limits

Each tool must publish a precise JSON input schema, output schema, examples, required scopes, pricing unit, estimated latency, data provenance and known limitations. Return structured JSON plus a concise human-readable summary. Include request_id, job_id if asynchronous, usage_units_charged, balance_remaining, sources, timestamps, confidence and warnings. Do not expose private data to a caller that lacks tenant scope.

### Agent discovery and distribution
- Implement a standards-compliant remote MCP server and publish connection instructions.
- Publish OpenAPI specification and examples.
- Publish an A2A Agent Card at /.well-known/agent-card.json if supported by the chosen A2A SDK/version.
- Publish llms.txt, machine-readable pricing/limits, integration guides, sample agent workflows and a public status page.
- Add searchable public landing pages for each capability, use descriptive metadata and structured data, and submit the sitemap to search engines.
- Create integration recipes for ChatGPT-compatible MCP clients, Claude, Muse AI (where its connector model supports MCP/API), LangChain, CrewAI, AutoGen and generic HTTP agents. Validate each client; do not claim universal one-click compatibility.
- List the service in relevant MCP directories, agent registries and agent marketplaces. Treat directory submissions as distribution, not guaranteed discovery.
- Offer a sandbox key with strict rate limits and synthetic/demo data.
- Publish a free sample workflow and a public API playground.

MCP is a tool interoperability protocol, not a payment rail. The agent authenticates with a scoped API key/OAuth token; the server checks entitlement and balance before executing. Payment is handled separately through Stripe Checkout, customer portal, approved delegated checkout or future machine-payment integrations supported by the merchant's Stripe account and region. Never assume every agent client can autonomously pay.

## 4. Billing and monetisation

### Recommended initial pricing experiments (USD; test, do not assume optimal)
| Plan | Price | Included usage | Target |
|---|---:|---:|---|
| Explorer | Free | 25 credits/month; synthetic/demo or limited public data | Discovery |
| Solo | $29/month | 500 credits | Individual operators |
| Pro | $99/month | 2,500 credits | Consultants and small teams |
| Growth | $299/month | 10,000 credits | Agencies and agent groups |
| Business | $799/month | 30,000 credits; 5 seats | Sales teams |
| Enterprise | Custom | Contracted volume, SLA, support | Large buyers |

Add prepaid credit packs: $10 / 500 credits, $25 / 1,500 credits, $50 / 3,500 credits. These are test price points, not final prices. A “credit” must map to a transparent billable action, not an arbitrary token. Example: one basic company lookup = 1 credit; verified multi-source enrichment = 5 credits; lead scoring batch of 100 = 10 credits; competitor monitor run = priced by source count and frequency. Publish exact credit costs and maximum third-party pass-through charges.

Do not sell “$5 per 1,000 leads” until source licensing, enrichment costs, verification quality, abuse controls and gross margin have been measured. A $5 / 1,000 record price may be loss-making for enriched or verified data. Use cost-plus guardrails and minimum contribution margin.

### Billing rules
- Start with monthly subscriptions plus prepaid credits. This is simpler and more predictable than immediate postpaid metered billing.
- Use Stripe Checkout for purchase, Billing for subscriptions, Customer Portal for plan/card/cancellation, and signed webhooks for payment state.
- Consider Stripe Billing meters for event-based usage after the ledger is reliable. Use idempotency keys and reconcile internal usage against Stripe meter summaries.
- Maintain an internal append-only usage ledger; Stripe is payment authority, not the only record of usage.
- Reserve estimated credits before a job; settle actual credits on completion; release reservations on failure/cancellation. No charge for provider failures that return no usable result.
- Enforce hard limits, concurrency quotas, max batch sizes and spend caps.
- Do not store card numbers or CVC. Use Stripe-hosted payment UI.
- Do not create Stripe products/prices, live payment links, subscriptions or customer charges until the owner approves the price book and the Stripe account connection is active.

### Revenue model
1. Recurring SaaS subscriptions.
2. Prepaid usage credits and top-ups.
3. Overage / metered usage.
4. Team seats and enterprise contracts.
5. Affiliate/referral commissions.
6. Premium data connectors and scheduled monitoring.
7. White-label / reseller licensing.
8. API/MCP access plans for AI agent operators.

### Affiliate programme
- Unique referral links/codes, click and conversion attribution, refund/chargeback reversal, fraud review and a commission ledger.
- Suggested test: 20% of net subscription revenue for the first 12 paid months; 10% recurring thereafter only if unit economics support it. Alternative launch bounty may be tested.
- Commission is calculated on collected revenue net of refunds, chargebacks, taxes and payment fees as specified in terms.
- Payout only after a defined hold period and minimum threshold; verify affiliate identity and tax requirements.
- Do not pay commissions on self-referrals, duplicate/fraudulent accounts or prohibited traffic.
- Provide affiliate dashboard, approved creatives, disclosure requirements and referral performance reports.

## 5. Human customer journey

1. Public landing page explains use cases, data sources, limits, privacy and pricing.
2. Visitor creates account using the repository's existing authentication.
3. Email verification and terms/privacy/acceptable-use acceptance.
4. User chooses subscription or credit pack through Stripe Checkout.
5. Verified webhook updates entitlement; frontend never grants paid access based on redirect alone.
6. Dashboard shows balance, usage, jobs, saved lists, integrations and billing portal.
7. User creates a project, selects a module and specifies geography/industry/filters.
8. Job runs asynchronously; user sees progress and source provenance.
9. Results show evidence, freshness, confidence, permitted-use notes and export options.
10. User can revoke API keys, delete projects, export data and close account.

## 6. AI agent customer journey

1. Agent discovers the MCP endpoint, OpenAPI spec or A2A card.
2. Human/operator creates an account and provisions an API key or OAuth grant with least-privilege scopes.
3. Agent calls get_pricing_and_limits and get_usage_and_balance.
4. If balance is insufficient, return a machine-readable payment_required response with a secure Stripe-hosted checkout URL or operator handoff.
5. Human or authorised payment agent completes checkout; webhook grants credits.
6. Agent retries with the same idempotency key and receives the job/result.
7. Each request returns a usage receipt and remaining balance.
8. Admin can revoke the key, set budgets, restrict tools and inspect audit logs.

Never allow an unauthenticated agent to create unlimited paid jobs or charge an unbounded customer wallet. Any delegated machine payment must be scoped by payer, merchant, amount, currency, purpose, expiry and spending cap. Verify the exact Stripe feature availability and account eligibility before implementation.

## 7. Data model (adapt to existing Supabase schema)

Suggested tables, only after checking for existing equivalents:
- tenants
- tenant_members
- api_keys (store hash only; show secret once)
- projects
- jobs
- job_events
- data_sources
- evidence_items
- lead_records
- community_records
- competitor_monitors
- market_signals
- plans
- entitlements
- credit_wallets
- credit_ledger (append-only)
- stripe_customers
- stripe_events (dedupe by event id)
- affiliate_partners
- affiliate_clicks
- affiliate_conversions
- affiliate_commissions
- audit_events

Every tenant-owned table requires tenant_id, RLS, server-side authorization and indexes. API keys are hashed with a modern password-hashing/HMAC strategy, scoped, revocable and optionally expiring. Never expose Stripe secret keys, webhook secrets, database service-role keys or enrichment-provider keys to the browser or public repository.

## 8. Security, compliance and trust
- Follow least privilege, tenant isolation and secure-by-default settings.
- Verify Stripe webhook signatures and process events idempotently.
- Protect all endpoints with authentication, authorization, rate limits, payload limits and abuse detection.
- Use source allowlists and provider terms; no scraping behind authentication, no session cookies, no private group/member extraction, no forced group joins or unsolicited bulk messaging.
- Maintain provenance: source, collection time, licence/permission basis, transformation history and confidence.
- Respect applicable privacy, direct-marketing, data-broker, consumer protection, sanctions and cross-border transfer laws. Provide opt-out/suppression mechanisms and deletion workflows.
- Encrypt sensitive data in transit and at rest; redact secrets from logs.
- Maintain security contact, privacy policy, terms, DPA where needed, acceptable-use policy and subprocessor list.
- Public repo must contain no credentials, production data, customer exports or environment files.
- Add abuse reporting and manual review for suspicious account creation, scraping patterns, high-volume exports and prohibited outreach.

## 9. Build phases and release gates

### Phase 0 — audit
Map the existing app, auth, database, RLS, functions, affiliate/payment code, Netlify build, domain and CI. Produce a change plan. No writes to main.

### Phase 1 — vertical slice
Build one module (Social Lead Intelligence) using synthetic fixtures and a permitted data adapter. Implement auth, tenant project, job, result view, provenance, export and test harness.

### Phase 2 — billing foundation
Implement plan catalogue, Stripe test-mode Checkout, webhook verification, entitlement sync, internal credit ledger, reservation/settlement, customer portal and admin reconciliation. No live mode until approved.

### Phase 3 — agent interface
Implement MCP tools, REST API, OpenAPI, API key lifecycle, scopes, budgets, machine-readable errors and agent integration examples.

### Phase 4 — modules 1 and 3
Community discovery and competitor/market signals using permitted sources and provider adapters. Add schedules, alert rules and source-health monitoring.

### Phase 5 — growth distribution
Landing pages, docs, llms.txt, agent card, directory listings, affiliate portal, referral attribution and launch campaign.

### Phase 6 — production hardening
Penetration testing, RLS tests, webhook replay tests, load tests, backup/restore, incident runbook, status page, legal review, production secrets and monitored staged rollout.

### Production release gate
Do not publish a live customer-facing service or switch Stripe to live mode until the owner approves:
- final domain and brand/claims
- pricing and credit schedule
- data providers and licences
- privacy/terms/acceptable-use policies
- Stripe account and payout/tax setup
- support and refund policy
- retention/deletion policy
- security test results
- production deployment and rollback plan

## 10. Master AI coding prompt

You are the principal SaaS architect, security engineer, full-stack developer and agent-platform engineer building SSG AI Growth Engine for Donatelli LLC d/b/a Secure Supplies Group inside the existing repository SecureSupplies/secure-supplies-creator-network.

MISSION
Turn the existing Vite + TypeScript + Netlify + Supabase-based repository into a commercial multi-tenant SaaS with three paid modules: Community Intelligence, Social Lead Intelligence, and Competitor & Market Signals. Serve both human customers and authenticated AI agents. Provide Stripe subscriptions, prepaid credits, metered usage readiness, affiliate attribution, public documentation, REST/OpenAPI and a remote MCP server. Build for production quality, but never claim production readiness without passing gates.

NON-NEGOTIABLE REPOSITORY RULES
1. Inspect the whole repository, package scripts, current routes/components, Supabase schema/migrations/RLS, Netlify functions, authentication, payments, affiliate code, tests and deployment settings before editing.
2. Preserve existing creator-network features, membership authority, calculators, login flows, Stripe integrations and affiliate business logic. Reuse existing tables and services when possible. No parallel identity/payment system.
3. Work only on feature/ai-reel-intelligence-v1. Never commit to main, merge, change repo visibility, create production Stripe prices, switch live mode, deploy production, or modify production secrets without explicit owner approval.
4. Before coding, provide a file-level plan, architecture decisions, risks and migrations. Make small reviewable commits.
5. Use environment variables and .env.example placeholders only. Never commit credentials, tokens, customer data or production exports.

PRODUCT REQUIREMENTS
A. Human SaaS: responsive landing/pricing/signup/dashboard/projects/jobs/results/usage/API keys/affiliate/billing/settings/admin pages. Reuse existing auth. Enforce server-side tenant ownership.
B. Agent SaaS: versioned REST API, OpenAPI, remote MCP server with deterministic tool schemas and structured outputs, scoped API keys/OAuth, machine-readable pricing, balance and payment-required responses, idempotency, quotas and audit.
C. Community Intelligence: public community discovery and topic analysis, partner discovery, opt-in invitations/referrals and engagement reporting. No forced group additions or private member scraping.
D. Social Lead Intelligence: permitted-source B2B company/prospect discovery, enrichment, role and industry classification, scoring, deduplication, provenance, suppression and compliant outreach drafts. No private follower harvesting or unsolicited bulk DMs.
E. Competitor & Market Signals: monitor permitted public sources, competitor offers and market changes, public advertising signals where permitted, alerts and CRM tasks. Do not access non-public competitor ad audiences.
F. Monetisation: Stripe Checkout and Billing subscriptions, one-time credit packs, Customer Portal, signed webhooks, internal append-only credit ledger, reserve/settle/release accounting, optional Stripe Billing meters after reconciliation is proven. Never trust browser redirect for entitlement.
G. Affiliate: tracked referral links, attribution windows, fraud controls, net collected revenue basis, refunds/chargeback reversal, commission ledger, admin approval and payout reporting.
H. Discovery: /developers, /pricing, /trust, /status, /llms.txt, /openapi.json, /.well-known/agent-card.json (if A2A supported), MCP connection instructions, integration examples and directory submission kit.

INITIAL PRICING TESTS
Explorer free with 25 limited credits; Solo $29/mo with 500 credits; Pro $99/mo with 2,500; Growth $299/mo with 10,000; Business $799/mo with 30,000 and 5 seats; Enterprise custom. Credit packs $10/500, $25/1,500, $50/3,500. Treat these as editable experiments. Implement a central price book and credit-cost catalogue. Measure provider cost, gross margin, conversion, retention and abuse before changing prices. Do not market $5/1,000 enriched leads unless measured cost and licensing support it.

BILLING SAFETY
Use Stripe test mode first. Verify webhook signatures, deduplicate event IDs, make handlers idempotent, reconcile Stripe state, and never expose secrets. Keep a separate internal credit ledger. Reserve credits before job execution; settle on success; release on failure. Set customer spend caps, per-key quotas, concurrency limits and alert thresholds. A payment_required result must contain a secure hosted checkout or operator handoff, not a card collection form. Stripe/Machine Payments availability must be checked for the actual merchant account, country, feature access and client support; do not assume all agents can autonomously pay.

DATA & SECURITY
Audit existing Supabase tables before migrations. Add only missing entities. Tenant-owned rows require tenant_id, RLS, server-side authorization and tests. Store API key hashes only; display secrets once. Apply least privilege, key revocation, expiry, request signing where appropriate, rate limits, idempotency, audit events, encryption, retention and deletion. Protect against SSRF, injection, unsafe exports and cross-tenant access. Do not scrape private/closed sources or bypass platform restrictions. Record source URL/provider, timestamp, licence/permission basis, freshness and confidence for each data item. Provide privacy, terms, acceptable-use and opt-out/suppression workflows.

IMPLEMENTATION
Phase 0 audit and plan.
Phase 1 implement Social Lead Intelligence vertical slice with synthetic fixtures and permitted provider adapter.
Phase 2 billing foundation in Stripe test mode.
Phase 3 MCP/REST/OpenAPI agent interface.
Phase 4 Community Intelligence and Competitor & Market Signals adapters.
Phase 5 public developer docs, agent discovery, affiliate portal and distribution.
Phase 6 security, performance, accessibility, backup, incident response and staged production rollout.

TESTS
Unit, integration, RLS, API auth, tenant isolation, key revocation, quota, credit ledger, Stripe webhook signature/replay/idempotency, payment failure, refund/chargeback, affiliate attribution, MCP schema, OpenAPI validation, SSRF, input validation, rate limits, export safety, accessibility and end-to-end flows. Use synthetic fixtures and mock providers in CI; no paid API calls in normal CI. Run lint, typecheck, tests, build and dependency/security checks.

SELF-ITERATION SCORECARD
Score each 0-10 with evidence: functionality, commercial model, unit economics, human UX, agent discoverability/interoperability, billing correctness, security/privacy, data provenance/compliance, reliability/scalability, accessibility/docs/operations. A 10 requires passing evidence for all applicable release gates; do not award 10 merely because code compiles. Fix every critical/high defect, rerun tests, update the scorecard and list residual risks. If a criterion cannot be verified, mark it unverified—not 10.

DELIVERABLES
Working code on feature branch; migrations; .env.example; tests; CI; architecture and threat model; pricing/credit catalogue; Stripe test-mode setup; MCP and REST documentation; OpenAPI; agent card where supported; llms.txt; human operator manual; affiliate rules; staging instructions; rollback plan; release checklist; honest engineering scorecard. Provide exact changed files, commit hashes, commands and test output. Stop before production release and request owner approval.

## 11. Prompt pack for separate agents

### Prompt A — repository auditor
Inspect the current branch and map routes, auth, database, RLS, payment, affiliate, functions, tests and hosting. Return file paths, existing reusable services, conflicts, security gaps and a minimal additive implementation plan. Do not edit files.

### Prompt B — SaaS engineer
Implement the human dashboard and tenant-safe project/job/results vertical slice. Use existing UI patterns and Supabase conventions. Add migrations only after schema audit. Include RLS tests and responsive states. No billing or production deployment in this task.

### Prompt C — Stripe engineer
Implement Stripe test-mode Checkout, subscription lifecycle, Customer Portal, signed webhooks, idempotent event processing, internal credit ledger, reserve/settle/release and reconciliation. Do not create live products/prices or charge a real customer. Provide test matrix and rollback.

### Prompt D — MCP/agent engineer
Implement authenticated MCP tools and REST/OpenAPI. Add scopes, API key hashing/revocation, quotas, idempotency, payment_required responses, usage receipts and structured errors. Publish examples for ChatGPT-compatible MCP clients, Claude, Muse AI where supported, LangChain, CrewAI and generic agents. Never claim a connector is supported until tested.

### Prompt E — data/compliance engineer
Review each provider's terms, permitted collection basis, retention, opt-out, provenance and cross-border implications. Build source adapters and suppression controls. Block private data extraction, forced joins and unsolicited bulk messaging. Provide a provider risk register.

### Prompt F — QA/security engineer
Threat-model tenant isolation, API keys, SSRF, injection, webhook replay, billing race conditions, credit double-spend, affiliate fraud and export leakage. Write automated tests and produce a severity-ranked report. Retest fixes.

### Prompt G — growth/affiliate engineer
Build pricing pages, public docs, referral tracking, affiliate portal, commission ledger, fraud controls and agent-directory submission kit. Use truthful feature claims and transparent pricing. Do not imply guaranteed leads or guaranteed revenue.

## 12. Operator manual

### Daily operation
- Review job failures, queue age, provider health, cost per completed job, gross margin and refund/chargeback alerts.
- Review suspicious usage, unusually high exports, API-key abuse and failed payment webhooks.
- Check credit ledger against job records and Stripe reconciliation.
- Review affiliate conversions and flagged referrals.
- Respond to support and deletion/opt-out requests within published policy.

### Customer support
Request account email, request/job ID and timestamp. Never ask for card details, passwords, API secrets or session cookies. Revoke exposed API keys immediately. Escalate suspected cross-tenant access, data breach, payment mismatch or provider rights issue.

### Admin access
Create the owner account through the existing Supabase/auth invitation or approved signup flow. Assign owner/admin role through a secure server-side administrative procedure after verifying the account identity. Do not hard-code a username/password, commit credentials, email passwords in plain text or create a backdoor. Enable MFA where supported. Store recovery codes securely outside GitHub. The product owner can use a password manager to set a unique password.

### Launch checklist
- [ ] Owner account provisioned securely; MFA enabled.
- [ ] Terms, privacy, acceptable-use, refund and affiliate policies published.
- [ ] Stripe test checkout, webhook, refunds and portal verified.
- [ ] Live Stripe eligibility, tax and payout settings reviewed by owner.
- [ ] RLS and cross-tenant tests pass.
- [ ] Data provider licences and permitted-use reviewed.
- [ ] Monitoring, backups, deletion, incident and rollback tested.
- [ ] Public docs, API schemas, MCP endpoint and agent card tested by at least two independent clients.
- [ ] Pricing and credit costs approved.
- [ ] Owner explicitly approves production deployment.

## 13. Scorecard and honest launch position

Target: 10/10 on documented acceptance tests, not a self-awarded marketing claim. Before implementation, this blueprint is a design baseline, not a running system. The current repository contains the earlier Reel Intelligence specification; this blueprint adds the commercial product direction. The application, Stripe connection, Netlify connection, public repository visibility and production domain still require implementation and owner-controlled activation.

## 14. Official technical references
- MCP tools: https://modelcontextprotocol.io/specification
- MCP tool discovery: https://modelcontextprotocol.io/
- A2A protocol: https://a2a-protocol.org/
- Stripe agentic commerce: https://stripe.com/guides/agentic-commerce-primer-ai-platforms
- Stripe Billing: https://docs.stripe.com/billing
- Stripe webhooks: https://docs.stripe.com/webhooks
- Supabase Row Level Security: https://supabase.com/docs/guides/database/postgres/row-level-security
- Netlify Functions: https://docs.netlify.com/build/functions/overview/
