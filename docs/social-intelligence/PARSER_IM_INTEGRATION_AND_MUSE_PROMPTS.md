# Parser.im-Inspired Social Lead Intelligence — Integration Addendum

**Owner:** Donatelli LLC d/b/a Secure Supplies Group  
**Primary repository:** `SecureSupplies/secure-supplies-creator-network`  
**Working branch:** `feature/ai-reel-intelligence-v1`  
**Status:** Architecture and Muse execution prompts; not an implemented or deployed service  
**Purpose:** Extend the existing SSG AI Growth Engine and Social Intelligence specifications without creating a disconnected product.

## 1. Executive decision

Do not build a second standalone scraper or copy Parser.im's proprietary implementation. Build **SSG Global Lead Intelligence** as the lead-discovery and business-intelligence service inside the existing SSG AI Growth Engine.

The product should combine four distinct capabilities behind one tenant-aware workspace:

1. **Business Lead Discovery** — discover companies and relevant buying organisations from permitted public, licensed and first-party sources.
2. **Company & Contact Enrichment** — validate company identity, domain, location, industry, fleet/industrial fit, published business contact channels and relevant buying roles using sources whose terms permit the intended use.
3. **Social Account Operations** — connect customers' eligible professional accounts using official provider OAuth/API permissions for account health, content planning/publishing, supported inbox and comment workflows, and analytics.
4. **Agent Research API** — expose scoped research, enrichment, scoring, CRM handoff and reporting tools to customer-owned AI agents through versioned REST/OpenAPI and MCP interfaces.

The product is an independent SSG service inspired by the category of social research and lead-intelligence tools. Do not claim affiliation with Parser.im, use its branding, copy its UI/assets, reverse-engineer protected systems, or reuse its source code.

## 2. Fit with existing SSG repositories

| Repository | Current observed role | Integration decision |
|---|---|---|
| `secure-supplies-creator-network` | React 19 / TypeScript / Vite application, Netlify Functions, Supabase migrations/RLS, creator/affiliate campaigns, attribution and commissions | **Primary customer product shell.** Add an isolated AI Growth Engine area and shared entitlements only after auth/RLS audit. Preserve creator/affiliate routes and commission engine. |
| `secure-supplies-data-command-center` | Private Node/Express Zoho enrichment gateway; lead miner, enrichment jobs and source adapters including Google Places, Apollo, Hunter, FMCSA, OpenCorporates, SAM.gov, USAspending and others | **Internal enrichment adapter candidate.** Reuse its validated business-enrichment functions behind a hardened service boundary. Do not expose its current shared-secret gateway directly to SaaS customers or agents. Verify live deployment, credentials, source licences, job state and data quality first. |
| `secure-supplies-fuel-site` | Private source/backup for securesupplies.us; README describes a partial mirror and missing binary assets | Leave as the public marketing-site source/backup. Do not connect it to Netlify or alter deployment until its documented missing assets and snippet-injection conditions are resolved. |
| `securesupplies-portal` | Private staff portal for login.securesupplies.us, pricing functions and Zoho order form | Keep as the staff/pricing portal. Integrate by approved links or API contracts only; do not merge SaaS code into it. |
| `daniel-muse-dash` | Private static mirror of a personal Muse dashboard containing personal tasks/account items | **No product integration.** Keep private; never enable GitHub Pages or copy its personal content into a public product repository. |
| `awesome-agents`, `awesome-agent-boards` | Public agent/tool discovery lists | Potential distribution/documentation channels later; do not make either repository a runtime dependency. |
| PLC, hydrogen, hardware and research repositories | Separate technical projects and archives | No code changes for this service. Link only where a specific product/research workflow needs it. |

The connected account currently exposes 44 repositories. This is not a reason to modify all 44: unrelated engineering archives, private operational systems and personal dashboards must remain isolated.

## 3. Critical integration findings and controls

### 3.1 Existing data gateway is not yet a customer-safe SaaS API

The inspected gateway uses one `GATEWAY_SECRET` for all protected routes and also accepts the secret in a query parameter. Its API reference and actual Express handler response shapes are not fully aligned. The deployment runbook says account setup, Render deployment, Zoho OAuth and source API keys require human activation; it also notes that some lead-discovery feeders are stubs pending real source wiring.

Before reuse:

- Confirm whether the Render service is currently deployed and healthy; repository presence is not deployment proof.
- Remove query-string secret authentication. Query strings can leak through logs, browser history, monitoring and referrers.
- Keep the gateway private and server-to-server. Never send its shared secret to a browser, MCP client or customer.
- Replace the single shared-secret model with service identity, rotated credentials, scoped tenant/service authorisation, request limits, audit IDs and replay/idempotency controls.
- Add schema validation, strict timeouts, source-specific quotas, bounded batch sizes and safe error responses.
- Confirm the Zoho module/field mappings, duplicate rules, sales-vs-vendor lane guard and source-provider licences.
- Reconcile `API.md` examples with actual gateway response contracts and add contract tests.
- Do not allow public SaaS customers to write directly into SSG's Zoho CRM. Customer CRM connections must be separately authorised and tenant-owned.

### 3.2 Existing Creator Partner Network is not the new SaaS identity/billing layer

The existing application has creator/affiliate profiles, referral attribution, commissions, rewards, payouts and Patreon integrations. Its current frontend includes a demo role switcher; the audit did not establish a production login/session guard. The repository manifest has Supabase, React/Vite and Netlify dependencies but no declared Stripe SDK or MCP server package.

Therefore:

- First trace production Supabase Auth, route guards, server-function auth and RLS.
- Do not treat `DemoContext` or a client-selected role as authentication.
- Add a tenant/organisation model without weakening creator/affiliate RLS.
- Keep affiliate commission accounting separate from SaaS usage credits and customer balances.
- Start Stripe in test mode only. Do not create live products, prices, charges or webhooks until approved.
- Do not claim Stripe, Netlify or Muse are connected merely because GitHub is connected.

### 3.3 Data acquisition boundaries

Allowed, subject to provider terms, permissions and applicable law:

- Official APIs and OAuth scopes for connected professional social accounts.
- Public company websites and published business contact pages where collection/reuse is permitted.
- Licensed business-data providers with documented contractual rights.
- Government and public procurement datasets with appropriate reuse terms.
- Customer-supplied first-party records with documented rights and purpose.
- Inbound enquiries, opt-in forms, supported lead forms and user-initiated messages.
- Public company-level competitor monitoring (websites, catalogues, public offers and announcements).

Hard-block:

- Harvesting Instagram followers, likers, commenters or personal phone/email data from social profiles.
- Scraping private groups, private communities, login-gated pages or competitor ad audiences.
- Collecting Instagram passwords, cookies, session files or browser tokens.
- Stealth automation, fingerprint spoofing, rate-limit evasion or circumventing platform review.
- Auto-follow/unfollow, fake engagement, engagement farming, forced group joins or unsolicited bulk DMs.
- Treating a public profile or a discovered email as consent to market to that person.

Every lead must carry source URL/provider, collection timestamp, evidence, permitted-use/rights basis, confidence, company-vs-person classification, purpose, consent status where applicable, opt-out/suppression state and retention/deletion status. Distinguish verified facts from inferred scores.

## 4. Product modules and customer journey

### Module A — Lead Discovery Workspace

- Create a project by geography, industry, product/service, company size and buying signal.
- Initial SSG verticals: fuel distributors, fleet operators, trucking/logistics, construction, mining, agriculture, marine/bunkering, aviation, data centres, industrial gas users, energy infrastructure and public procurement.
- Search permitted sources through provider adapters; show source and query coverage.
- Deduplicate companies by canonical domain, legal entity identifiers and normalised name/address.
- Separate buyers, suppliers, competitors, agents and unknown entities. Never mix supplier/vendor leads into buyer pipelines.
- Save lists, assign research tasks, export CSV/JSON and route approved SSG-owned prospects to the SSG CRM through an internal adapter.

### Module B — Company & Buying-Team Enrichment

- Resolve company identity and official domain before person-level enrichment.
- Enrich published business contact channels and role-based contacts from authorised providers.
- Target roles by use case: procurement, fleet, operations, energy, facilities, plant, maintenance, logistics and executive management.
- Verify email status only when the provider supports it; never invent a verified status.
- Apply configurable qualification rules: product fit, route/geography, estimated volume, recurring demand, delivery capability, strategic value and evidence confidence.
- Keep raw provider payloads out of the browser; store only fields needed for the declared purpose.

### Module C — Professional Social Account Operations

- Connect eligible Instagram professional accounts and any later provider through official OAuth.
- Account health, permissions, token expiry and connection audit.
- Content calendar, draft library, approval workflow and supported publishing.
- Supported comments/inbox, AI reply drafts, human handoff and messaging-window enforcement.
- Account/media insights only where the official API provides them.
- This is account management and inbound workflow automation, not audience scraping.

### Module D — Agent Gateway

Initial tools (read-only first):

- `ssg.search_business_prospects`
- `ssg.get_company_profile`
- `ssg.enrich_company`
- `ssg.find_business_contacts`
- `ssg.score_lead`
- `ssg.get_source_evidence`
- `ssg.export_leads`
- `ssg.get_usage_and_balance`
- `ssg.get_pricing_and_limits`

Later, approval-gated tools:

- `ssg.create_crm_lead`
- `ssg.create_outreach_draft`
- `ssg.create_monitor`
- `ssg.connect_social_account` (human OAuth handoff only)
- `ssg.publish_approved_content`

Every tool requires a JSON schema, tenant scope, least-privilege scope, per-agent identity, idempotency key, rate/quota checks, provenance, structured errors, usage receipt and audit event. Write operations must not bypass human approvals.

### Customer journey

1. Human creates an organisation and accepts terms/privacy/acceptable-use rules.
2. Customer selects a plan or credit pack through Stripe-hosted Checkout.
3. A verified webhook grants entitlements; the browser redirect never grants paid access.
4. Customer creates a research project and chooses permitted data sources.
5. Job runs asynchronously and displays progress, source evidence, confidence and freshness.
6. User reviews, exports or routes approved records to their own connected CRM.
7. AI agent receives a scoped API key/OAuth grant from its human operator, checks limits, runs jobs and receives structured results and usage receipts.
8. Customer can revoke keys, disconnect providers, export data, opt out and delete records/account.

## 5. Commercial packaging — proposed, not approved public pricing

Use subscriptions plus prepaid credits initially; avoid unbounded postpaid usage.

| Proposed plan | Indicative monthly price | Intended customer |
|---|---:|---|
| Explorer | Free, tightly limited | Trial and evaluation |
| Solo | $29 | Individual researcher/agent operator |
| Pro | $99 | Active sales or procurement operator |
| Growth | $299 | Small team with recurring research |
| Business | $799 | Multi-seat sales/procurement team |
| Enterprise | Negotiated | Larger organisations, private connectors and controls |

These are planning hypotheses only. Final price and credit conversion must follow provider-cost modelling, support costs, refunds, taxes and contribution-margin tests. Meter billable events separately (search, enrichment, verified contact, scheduled monitor, export/API job). Reserve estimated credits, settle actual cost on success, release reservations on failure. Never charge for a failed provider call that returned no usable result.

Revenue streams: SaaS subscriptions, prepaid credits, API/MCP usage, premium licensed connectors, scheduled monitoring, team seats, white-label licensing and an owner-approved affiliate programme. Keep affiliate commission single-tier unless separately approved; calculate only on net collected revenue after refunds/chargebacks and hold periods.

## 6. Target architecture

- **Frontend:** existing Vite/React/TypeScript application, isolated AI Growth Engine routes and components.
- **Identity:** existing Supabase Auth only after production auth/session verification; tenant membership and role model added by reviewed migrations.
- **Database:** Supabase/Postgres with RLS for tenants, projects, jobs, evidence, leads, source connections, provider tokens, API keys, entitlements, usage ledger, Stripe events and audit events.
- **API façade:** Netlify Functions for authenticated short operations, checkout session creation and signed webhook handling.
- **Long-running workers:** separate Node/worker service for source searches, enrichment batches, media processing and scheduled monitors. Do not run long scraping/research/transcription jobs inside short-lived Netlify Functions.
- **Internal SSG enrichment:** private adapter to the Data Command Center, with a hardened versioned service contract; never expose its gateway secret to customers.
- **External providers:** adapter pattern with source-specific permissions, costs, rate limits, retention and health checks.
- **Billing:** Stripe Checkout, Billing Portal and verified webhooks; internal append-only usage ledger is the operational source for consumed credits.
- **Agent access:** versioned REST API, OpenAPI document and MCP server; optional A2A Agent Card only after validating the supported protocol/SDK.
- **Observability:** job events, source health, request IDs, latency, provider cost, quota events, audit trail, alerts and status page.

Suggested tables (adapt after schema inspection; do not create duplicates): `organisations`, `organisation_members`, `tenant_api_keys` (hash only), `research_projects`, `research_jobs`, `job_events`, `source_connections`, `source_evidence`, `company_records`, `business_contacts`, `lead_lists`, `lead_list_items`, `consent_records`, `suppression_records`, `provider_usage`, `entitlements`, `credit_wallets`, `credit_ledger`, `stripe_customers`, `stripe_events`, `audit_events`.

Do not duplicate existing `profiles`, `affiliate_profiles`, `offers`, `commissions` or `payouts` without a documented migration and compatibility plan. Tenant-owned rows require organisation ID, RLS, server-side authorisation and cross-tenant isolation tests.

## 7. Muse AI execution prompts

Run these prompts in order. Muse must inspect the repository before coding, work only on the existing feature branch, and report actual evidence. Do not ask Muse to deploy, merge, switch Stripe to live mode, or modify production secrets.

### Prompt 0 — Repository audit and baseline

> You are the principal engineer for Secure Supplies. Read `docs/ai-growth-engine/SSG_AI_GROWTH_ENGINE_MASTER_BUILD_SPEC.md`, `docs/ai-growth-engine/AUDIT_REPORT.md`, `docs/ai-growth-engine/MUSE_MASTER_HANDOVER.md`, `docs/social-intelligence/SSG_SOCIAL_INTELLIGENCE_PRODUCT_SPEC.md`, this addendum and the Reel Intelligence specification. Inspect the entire repository and relevant integration repositories read-only. Confirm the active branch is `feature/ai-reel-intelligence-v1`. Map frontend routes, Supabase Auth, DemoContext, server-function auth, RLS, SQL tables, current commission/affiliate logic, all provider integrations, Netlify configuration, tests and CI. Search source code for Stripe, billing, MCP, API keys, OAuth, tenant IDs and Zoho. Run `npm ci`, `npm run verify` and `npm run test:e2e` only in an isolated branch environment if the runtime permits; otherwise state exactly why. Record baseline output. Produce an updated audit report and a file-by-file implementation plan. Do not change code, secrets, production data, deployment settings or `main`.

### Prompt 1 — Architecture and security foundation

> Implement the approved tenant-aware architecture only after Prompt 0 is complete. Preserve existing Creator Partner Network routes, demo experience, affiliate attribution, commission calculations, Patreon flows and payout logic. First establish real production authentication and server-side authorisation; the client role switcher is never an auth boundary. Design organisations/memberships, RLS and migration rollback. Add threat model, data classification, source provenance, retention/deletion, audit events and API-key lifecycle. Add cross-tenant access tests before building lead features. Do not create a second profile/payment system without documenting how it coexists with the existing schema. No production migration or deployment.

### Prompt 2 — Social Lead Intelligence MVP

> Build the first customer-facing vertical slice in the existing app: a project form, permitted-source selection, asynchronous job lifecycle, results table, evidence inspector, buyer/supplier classification, company deduplication, qualification score with explainable factors, opt-out/suppression fields and CSV/JSON export. Use synthetic fixtures and a mock provider first. Define typed provider interfaces so licensed/public data sources can be added independently. Every result must show source, retrieval time, confidence and permitted-use status. Never scrape followers, likers, commenters, private groups or login-gated pages. Never infer consent from a public email. Add unit, integration, RLS and E2E tests. Do not connect to live external providers until their credentials, terms and cost limits are approved.

### Prompt 3 — Existing Data Command Center adapter

> Inspect `SecureSupplies/secure-supplies-data-command-center` read-only before integration. Verify actual deployed status through an authorised Render connection if available; repository files alone do not prove it is live. Review `gateway.js`, `API.md`, `DEPLOY.md`, source adapters, lead-miner jobs, queue/retry logic, Zoho field mappings, dedupe, sales/vendor lane separation and source licences. Note that the current gateway uses a shared secret and accepts a query-string secret; do not expose or reuse this authentication pattern for SaaS tenants. Design a private server-to-server adapter with a versioned request/response contract, strong service authentication, no query secrets, tenant-scoped request metadata, rate limits, timeouts, idempotency, audit IDs and redacted logs. Reconcile actual response shapes with API.md using contract tests. Start with read-only enrichment in staging. Do not write to SSG Zoho production or change the gateway until owner approval.

### Prompt 4 — Official social account operations

> Implement professional social account connection only through each platform's official OAuth and approved APIs. For Instagram, support eligible Business/Creator accounts only where Meta's current API allows. Build account connection health, content drafts/calendar, approval workflow, supported publishing, available insights and permitted inbox/comment workflows. Keep account tokens encrypted server-side. Do not request passwords/cookies, scrape audiences, auto-follow/unfollow, automate engagement, send unsolicited bulk DMs or bypass app review/rate limits. Add provider policy checks on the server, tenant-level kill switches, permission-denial handling and human approval for outbound actions.

### Prompt 5 — Stripe test billing and credit ledger

> After an owner-authorised Stripe connection is active, implement test-mode products/prices only after confirming the approved price book. Use Stripe-hosted Checkout and Billing Portal, signature-verified idempotent webhooks and an append-only internal credit ledger. Separate plan entitlements from prepaid credits and separate both from affiliate commissions. Implement reserve/settle/release, failed-job release, refund/chargeback reversal, spend caps, usage receipts and reconciliation. Never expose secret keys or card data. Do not create live-mode products, live payment links, charges or production webhooks. If Stripe is not connected, build a mock adapter and document the exact owner action required.

### Prompt 6 — REST/OpenAPI/MCP agent product

> Build a versioned REST API and MCP server for the approved tools in this addendum. Use tenant-scoped, revocable, hashed API keys or OAuth grants, least-privilege scopes, per-agent identity, request budgets, rate limits, idempotency and audit logs. Read-only tools first; write tools require explicit scopes and approval. Every response includes request/job IDs, source evidence, timestamps, confidence, usage charged, balance remaining, structured error code and pagination. On insufficient credits return a machine-readable `payment_required` response with a secure operator checkout handoff; MCP itself is not a payment rail. Add OpenAPI, MCP setup examples, sample agent client and interoperability tests.

### Prompt 7 — Commercial launch readiness

> Prepare pricing and credit economics from measured provider cost, not guesses. Build customer onboarding, plans/limits, usage dashboard, admin controls, support/refund flow, privacy/terms/acceptable-use pages, data export/deletion, affiliate attribution and enterprise controls. Add load tests, abuse controls, provider-health alerts, backup/restore, incident runbook, security review and staging deployment. Report actual test results and remaining gaps. Do not claim 10/10 without evidence. Do not merge to `main`, deploy production or enable live Stripe until the owner approves the release checklist.

## 8. Required delivery gates

| Gate | Evidence required | Release status |
|---|---|---|
| G0 — Audit | Current branch, file map, auth/RLS/billing/provider inventory, baseline test report | Required before coding |
| G1 — Secure tenancy | Auth/session proof, tenant migration, RLS and cross-tenant tests | Required before customer data |
| G2 — Lead MVP | Mock-source vertical slice, provenance, dedupe, qualification and exports | Staging only |
| G3 — Data gateway | Deployed status, hardened contract, provider rights, Zoho mapping and contract tests | Internal only until approved |
| G4 — Social accounts | Official OAuth, provider permissions and approved API tests | Staging / app-review dependent |
| G5 — Billing | Stripe test-mode reconciliation, ledger, refund and idempotency tests | Test mode only |
| G6 — Agent API | OpenAPI/MCP auth, scopes, quotas, usage receipts and interoperability tests | Staging only |
| G7 — Production | Legal, privacy, security, support, pricing, rollback and owner sign-off | Owner approval required |

## 9. Current known status at addendum creation

- The primary repository contains the Creator Partner Network application and committed specifications for the AI Growth Engine, Reel Intelligence and Social Intelligence.
- The Social Intelligence product specification and build plan explicitly state they are specifications, not implemented software.
- The primary app's package manifest does not declare a Stripe SDK or MCP server package; the initial audit found no evidence of Stripe credit billing or MCP implementation.
- The primary app has a demo-mode frontend path; production authentication must be proven before paid multi-tenant use.
- The Data Command Center repository contains a Node/Express Zoho enrichment gateway and source adapters, but its README is minimal, its deployment guide lists human activation steps, and some discovery feeders are documented as stubs.
- The Data Command Center API reference describes illustrative payloads that must be reconciled with the actual gateway handlers.
- The connected GitHub audit found 44 repositories. Only the repositories mapped in Section 2 are relevant to this product integration; unrelated repositories must not be modified.
- No production deployment, live Stripe billing, customer data migration or merge to `main` is authorised by this document.

## 10. Definition of done

A commercial release is complete only when the service is demonstrably multi-tenant, production-authenticated, source-permission compliant, secure, metered, auditable, recoverable and usable by both humans and authorised agents; Stripe test reconciliation and provider API reviews pass; all relevant tests pass; deployment and rollback are documented; and the owner has approved the production release.
