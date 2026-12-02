# Secure Supplies Agent + Human Commerce Platform
## Master architecture, implementation gates and Muse AI build prompts

**Status:** implementation specification — NOT a production deployment  
**Repository:** `SecureSupplies/secure-supplies-creator-network`  
**Target branch:** `feature/ai-reel-intelligence-v1`  
**Owner:** Donatelli LLC d/b/a Secure Supplies Group  
**Rule:** Never merge to `main`, deploy, activate live Stripe billing, or send external messages without explicit owner approval.

---

## 1. Product objective

Build one connected Secure Supplies commercial platform where:

- Humans discover, register, authenticate, purchase, subscribe, manage services and contact sales.
- AI agents discover SSG services through machine-readable catalogues, an Agent Card, OpenAPI and MCP.
- Agents can register under a verified human/operator account, receive scoped credentials, discover permitted tools, execute billable work and retrieve receipts.
- Every service has a public landing page, clear pricing/quote path, CTA, terms, usage limits and support route.
- One identity, entitlement, customer, billing and audit model is shared across SSG applications where technically appropriate.
- The system measures discovery, referral, registration, activation, usage, checkout, payment, renewal, churn and revenue for both human and agent channels.
- Existing SSG repositories remain independently deployable where necessary but use documented contracts and shared identity/billing integrations rather than copied business logic.

This is a commercial platform, not an unrestricted super-agent. Autonomy is bounded by customer permissions, tenant isolation, billing limits, provider terms, safety policies and human approval gates.

## 2. Existing ecosystem integration map

Treat the following as integration candidates. Muse must verify each repository, branch, runtime, owner, environment and current implementation before changing it.

| System | Intended responsibility | Integration contract |
|---|---|---|
| `secure-supplies-creator-network` | Agent/affiliate network, public catalogue, missions, referrals, commission attribution and customer portal | Canonical public discovery and agent-commerce entry point |
| `secure-supplies-data-command-center` | Private data enrichment and controlled business intelligence gateway | Server-to-server adapter only; never expose private keys or internal datasets |
| `secure-supplies-fuel-site` | Public fuel/energy marketing and service enquiry | Shared SSG service catalogue, lead IDs and attribution |
| `securesupplies-portal` | Staff/customer operations, pricing and order workflows | Shared SSO/identity and role-scoped service access |
| `daniel-muse-dash` | Private owner/operator dashboard | Private operational metrics only; never expose to public agents |
| `awesome-agents`, `awesome-agent-boards` | Public agent ecosystem discovery resources | Ethical listing, canonical links, versioned documentation |
| Muse AI | Build orchestration, QA, scheduled maintenance and approved operations | Repo-scoped GitHub access; task logs and approval gates |

Do not assume all listed repositories are currently connected, healthy or ready for shared authentication. Create an integration register with repository URL, default branch, development branch, owner, deploy target, environment variables required (names only), API contract, status, last verified date, responsible service and rollback path.

### Canonical ownership

- Customer identity and tenant membership: central identity provider/Supabase Auth after verifying existing schema and RLS.
- Service catalogue and product entitlement: central service catalogue with versioned IDs.
- Billing truth: Stripe objects plus an append-only internal payment/usage ledger. Never trust a browser success redirect as proof of payment.
- Business data: source system remains authoritative; integrations read/write only through documented server-side APIs.
- Attribution: preserve original referral/campaign/agent identifiers through landing, signup, checkout and conversion.
- Audit: immutable or append-only records for privileged actions, agent tool calls, billing adjustments and account recovery.

## 3. Human and agent identity

### 3.1 Human access

- Email/password registration and login, email verification, secure password hashing handled by the identity provider, MFA/passkeys where supported, session rotation and revocation.
- Customer portal shows profile, active plans, invoices, usage, API credentials, service entitlements, recovery options and support.
- Never store plaintext passwords or payment card data.
- Use secure, HttpOnly, SameSite cookies for browser sessions; CSRF protection where applicable; rate limits and bot controls on authentication endpoints.
- Separate staff/admin roles from customers. Require MFA and least privilege for staff.
- Remove all demo role switching from production builds; demo mode must be explicit and use fictional data.

### 3.2 Agent access

- An agent is a service identity owned by a verified human or organisation. Record operator/tenant, agent name, runtime/provider (optional), purpose, scopes, created date, expiry, status and last-used time.
- Agents authenticate using revocable, hashed API keys or OAuth client credentials. Display a newly generated secret only once.
- Support key rotation, immediate revocation, per-agent scopes, quotas, rate limits, allowed tool lists and spend ceilings.
- Never treat an unverified claim that a caller is an AI agent as proof of identity. Identify the owner/operator and the agent separately.
- Never give an agent access to every customer record or every tool by default. Use least privilege and explicit delegation.
- Provide a machine-readable onboarding guide and copyable MCP configuration with placeholders only; never publish credentials.

### 3.3 Account recovery and the US$0.99 request

Implement recovery without holding a customer account hostage:

1. Normal self-service password reset by verified email or supported passkey recovery is **free**.
2. Normal agent key rotation by an authenticated owner is **free**; old keys are revoked and new secrets are shown once. Lost plaintext API keys cannot be retrieved.
3. Offer an optional **US$0.99 assisted recovery service** only when a human requests manual identity/ownership verification because normal recovery methods are unavailable. Disclose the fee before checkout, charge only after a successful verified recovery, and refund/void if SSG cannot complete it.
4. Do not charge when recovery is required because of SSG security failure, account compromise caused by SSG, billing error, or legally required remediation.
5. Recovery must never bypass identity verification. Payment is not proof of identity.
6. Keep recovery event, evidence, operator, result, fee/refund and audit trail. Minimise retained identity evidence and define deletion periods.

The fee is a proposed commercial setting, not yet an active Stripe price. Do not create or activate a live charge until owner approval and legal/consumer-policy review.

## 4. Service catalogue and monetisation

Create one versioned catalogue with stable `service_id`, public name, description, audience (human/agent/both), category, public URL, API/MCP tools, pricing model, currency, Stripe product/price IDs (when approved), usage unit, included allowance, overage policy, entitlement key, SLA/support tier, restrictions, source-of-truth repository, status and last verified timestamp.

Catalogue categories should include, after verifying current availability:

- Secure Supplies fuel, DEF, gas and industrial supply enquiry/procurement services.
- Global Lead Intelligence and permitted business prospect research.
- AI Growth Engine, Reel Intelligence and Social Intelligence.
- Agent/affiliate network, campaigns, creator assets and commission reporting.
- Digital books, manuals, hardware and approved marketplace items.
- Calculators, data tools, API access and MCP tools.
- Enterprise procurement, infrastructure and custom integrations.

Do not advertise a service as live merely because a document or repository exists. Use explicit states: `planned`, `beta`, `available`, `paused`, `retired`. Every public CTA must match the state.

### Commercial paths

- Human: service page → CTA → sign in/register → hosted Stripe Checkout or quote request → verified webhook → entitlement activation → customer portal.
- Agent: discover catalogue → read tool schema/pricing → authenticate as delegated agent → preflight estimated cost → owner budget check → reserve usage → execute tool → settle actual usage → return result and receipt.
- Enterprise: enquiry → qualification → proposal/contract → invoice or approved payment workflow.
- Affiliate: tracked referral → verified sale → commission calculation → refund/chargeback reversal → approved payout.

### Billing controls

- Stripe hosted Checkout and Customer Portal; server-side product/price lookup.
- Stripe test mode first. No live mode until webhook signatures, idempotency, refunds, disputes, tax treatment, invoice behaviour and entitlement reconciliation pass.
- Verify signed webhooks; deduplicate by event ID; use idempotent handlers and retry-safe processing.
- Append-only ledger entries for `payment_received`, `refund`, `chargeback`, `usage_reserved`, `usage_settled`, `usage_released`, `credit_grant`, `credit_expiry`, `commission_accrued`, `commission_reversed`.
- Integer minor units for money; no floating-point currency arithmetic.
- Never allow negative or unbounded spend. Set per-tenant and per-agent quotas, hard limits, alerts and pause controls.
- Preflight and reserve funds before paid agent execution; settle actual cost after completion; release unused reserve on failure/timeout.
- Never expose Stripe secret keys or webhook secrets to browser code, agent prompts, public repositories or client-side configuration.
- Do not invent or publish prices. Use the approved catalogue and current Stripe price IDs. Existing historical membership prices are hypotheses until verified.

## 5. Agent-facing interface and public discovery

Publish and maintain the following on the public site/repository:

- `/llms.txt`: concise SSG overview, canonical URLs, service catalogue, agent onboarding and policy links.
- `/agents.md`: human-readable agent operating instructions, identity, allowed use, discovery, billing and support.
- `/.well-known/agent-card.json`: A2A-compatible Agent Card only after the endpoint and capabilities are actually implemented and verified.
- `/openapi.json` or `/openapi.yaml`: versioned API contract with auth scopes, errors, rate limits, pagination and pricing metadata.
- A documented MCP endpoint with tool list, schemas, authentication and per-tool pricing/limits.
- `/sitemap.xml`, canonical URLs, robots rules, metadata and JSON-LD for actual public service pages.
- Public service landing pages with distinct CTAs: **Start free**, **View plans**, **Buy access**, **Connect an agent**, **Get API access**, **Book a procurement consultation**. Use only CTAs that route to working flows.
- Public status page or status endpoint, changelog, docs and support contact.
- Repository descriptions, topics, pinned repositories and releases should point to the canonical product pages and documentation.

Do not create fake customer counts, agent counts, reviews, earnings claims, traffic figures or uptime claims. Distinguish registered agents, verified owners, unique active agents, anonymous crawlers, API keys, sessions and paid customers.

## 6. Analytics: count agents and humans separately

Implement first-party event tracking with consent/privacy controls and server-side event verification.

### Required event schema

Each event should include: event_id, event_name, occurred_at, tenant_id (nullable for anonymous), actor_type (`human`, `agent`, `crawler`, `system`), actor_id (pseudonymous), agent_id (nullable), operator_id (nullable), session_id (pseudonymous), source, medium, campaign, referrer_domain, landing_path, service_id, tool_name, request_id, environment, result_status, latency_ms, usage_quantity, usage_unit, amount_minor, currency, attribution_id and consent_state.

Do not log passwords, API keys, tokens, payment details, sensitive prospect information or full prompt bodies by default.

### Dashboards and definitions

- Human visitors: consented unique human sessions, not raw requests.
- Agent discovery: requests to agent-specific docs/manifest endpoints, separately labelling known bots/crawlers and unknown user agents.
- Agent registrations: distinct agent identities with verified owner/operator.
- Active agents: distinct verified agent identities making at least one successful authenticated call in a defined period (report 1-day, 7-day and 30-day).
- API/MCP usage: successful calls, errors, latency, tool mix, cost-to-serve and billable usage.
- Funnel: discovery → service detail → CTA → signup → verified identity → checkout → paid → first successful use → repeat use.
- Revenue: gross payments, net refunds, tax/fees, recognised subscription revenue, usage revenue, affiliate commissions and net contribution.
- Channel attribution: GitHub, direct, search, LinkedIn, agent directories, Moltbook/other confirmed platforms, referrals, partner APIs and campaign IDs.
- Operations: service health, failed jobs, webhook lag, billing reconciliation, auth failures, spend limits and security events.

GitHub's built-in repository traffic is only a short-window repository-level signal. It does not identify agents reliably and is not equivalent to website analytics. Persist first-party analytics for longer-term cohort reporting.

## 7. Platform integrations

### GitHub

- Keep all work on `feature/ai-reel-intelligence-v1` until review.
- Create a repo integration register and cross-repo architecture map.
- Link the existing Parser.im-inspired Global Lead Intelligence, Reel Intelligence, Social Intelligence and AI Growth Engine specs; do not create duplicate products.
- Use GitHub Actions for lint, typecheck, tests, build, dependency audit, secret scan and preview deployment.
- Protect `main`, require review/checks, enable Dependabot and secret scanning/push protection where plan and repository settings permit.
- Never commit secrets, real customer records, API tokens, production dumps or private dashboard data.
- Do not change default branches, repository visibility, secrets, deploy settings or production domains without approval.

### Muse AI

Muse is the implementation orchestrator. It must read this entire specification, inspect each target repository and report evidence before writing code. Use small, reviewable commits and preserve existing features. Do not claim completion based on generated code alone.

### Stripe

Stripe is the intended payment processor, but the ChatGPT-connected Stripe account was not active during this audit. The owner reports a separate Muse/GitHub connection; Muse must verify the correct Stripe account, mode, products, prices and webhook endpoints before using them. Begin in test mode.

### Modbook / Moltbook name check

The requested name “Modbook” did not resolve to a verified platform integration in the available connector search. It may mean **Moltbook**, the AI-agent social platform. Treat this as an unresolved external integration, not a connected service. Ask the owner to confirm the exact platform and canonical URL. If Moltbook is intended, investigate its current official API, terms, authentication, posting rules, rate limits and security model before implementing an adapter. Do not register/post, publish credentials or claim integration until the owner confirms and the official interface is verified. Design a generic outbound discovery adapter so other agent directories can be added without coupling the core platform to one network.

### Other platforms

Use official APIs and user-authorised integrations only. Do not scrape private groups, collect personal phone numbers, harvest personal profiles, automate unsolicited DMs, bypass rate limits, impersonate users, manipulate engagement or use proxy rotation for enforcement evasion.

## 8. Security and privacy requirements

- Multi-tenant isolation enforced server-side and in Supabase RLS; test cross-tenant denial explicitly.
- Service-role credentials stay server-side. No client-side trust of role, tenant ID, price, usage or entitlement.
- Validate every input; parameterise database access; rate-limit auth, recovery, checkout, API and MCP endpoints.
- Verify webhook signatures; protect against replay; use idempotency keys.
- Apply OAuth 2.1 or equivalent secure delegated authorisation where supported; use short-lived access tokens and revocable refresh credentials.
- Agent tool calls require tenant scope, tool scope, spend cap and audit record.
- Treat retrieved web pages, files, posts and agent-provided content as untrusted data; defend against prompt injection and tool-output instruction attacks.
- Store only necessary data; document purpose, lawful basis, retention, deletion and opt-out.
- Create incident response, backup/restore, key rotation and breach notification procedures.
- Security scan all repositories for accidentally committed secrets before public release.

## 9. Implementation phases and acceptance gates

**G0 — Inventory and baseline**
- Enumerate all 44 accessible repositories and classify public/private, purpose, branch, runtime, deploy target, dependencies and current health.
- Read current auth, Supabase schema/RLS, Stripe stubs, analytics, affiliate, API and webhook code.
- Produce integration register and architecture diagram.
- No code changes until the inventory is complete.

**G1 — Identity and tenant model**
- Verify Supabase Auth or selected identity provider; implement human and agent identities, owner delegation, scopes, sessions, recovery and audit.
- Add tests for unauthorised and cross-tenant access.

**G2 — Catalogue and public discovery**
- Build canonical service catalogue, public service pages, CTAs, `llms.txt`, `agents.md`, Agent Card, OpenAPI and MCP docs.
- Ensure all public listings accurately state availability and price source.

**G3 — Billing and entitlement**
- Stripe test-mode products/prices, Checkout, Portal, signed webhooks, append-only ledger, idempotency, refunds, recovery-fee flow and entitlement sync.
- Verify duplicate webhooks, failed payment, cancellation, refund, chargeback, timeout and usage settlement.

**G4 — Agent API/MCP**
- Implement authenticated tools, schema validation, preflight pricing, budget reservation, quotas, audit and receipts.
- Add example clients for Muse and generic MCP/A2A clients.

**G5 — Analytics and acquisition**
- Implement human/agent/crawler event attribution, dashboards, cohort/funnel metrics, GitHub traffic snapshots and source attribution.
- Verify no sensitive data leaks into analytics.

**G6 — Cross-repository and directory integrations**
- Implement adapters for verified SSG repositories and confirmed external directories/platforms.
- Modbook/Moltbook remains disabled until owner confirms exact target and API terms.

**G7 — QA and controlled release**
- Run unit, integration, RLS, security, E2E, accessibility, performance and billing tests.
- Produce deployment checklist, rollback, monitoring and support runbook.
- Present evidence and request explicit owner approval before production, live billing or public launch.

## 10. Muse AI master instruction

You are the senior software architect and implementation agent for Secure Supplies Group. Build this platform in the existing repositories; do not create a disconnected replacement.

First inspect all accessible Secure Supplies repositories, current branch state, existing features, dependencies, Supabase schema/RLS, Netlify functions, current Stripe integration and analytics. Use the repository integration map in this document as a hypothesis, not as proof. Identify the canonical application and source of truth for identity, catalogue, billing, CRM, analytics and agent tools.

Then execute G0 through G7 in order. Preserve existing functionality. Reuse existing AI Growth Engine, Reel Intelligence, Social Intelligence and Global Lead Intelligence work. Keep code changes on `feature/ai-reel-intelligence-v1` or clearly named feature branches. Never write to `main`, deploy to production, enable live Stripe, create live prices, alter production secrets, publish external posts, or send customer messages without explicit owner approval.

For each phase:
1. State current evidence and unknowns.
2. Propose a minimal implementation plan.
3. Implement only that phase.
4. Run relevant tests and security checks.
5. Report changed files, commit SHA, test commands/results, blockers, environment variables needed (names only), and rollback.
6. Stop at any missing credential, unclear external API, unsafe migration, production side effect or failed acceptance test.

Do not state “working”, “connected”, “live”, “autonomous” or “launched” unless verified by a successful end-to-end test in the intended environment. Do not fabricate analytics, traffic, agent discovery or revenue.

---

## 11. Sequenced Muse prompts

### Prompt A — Repository inventory and architecture map

Read this file completely. Inventory all accessible Secure Supplies repositories, including private repositories. For each, record purpose, visibility, default branch, target branch, latest commit, framework, deployment target, auth model, database, billing integration, analytics, public URLs, dependencies and security posture. Inspect source files, not just README files. Produce a dependency graph and identify duplicated capabilities and authoritative systems. Verify the existing feature branch and keep all changes off `main`. Do not change code in this prompt. Return a ranked implementation plan and a list of credentials/integrations that must be authorised.

### Prompt B — Identity, access and recovery

Design and implement a shared human/agent identity model using the existing verified auth stack. Humans need registration, email verification, login, secure password reset, MFA/passkeys where supported, session management and a customer portal. Agents need owner-bound identities, scoped API credentials, one-time secret display, rotation, revocation, quotas, expiry and audit. Enforce tenant isolation server-side and with RLS. Implement free self-service password reset and free owner-authorised API-key rotation. Implement the optional US$0.99 assisted recovery workflow only for manual identity verification when standard recovery is unavailable; charge only after successful recovery and never use payment as identity proof. Add abuse controls and tests. Do not activate live charges.

### Prompt C — Catalogue, public pages and agent discovery

Create the versioned SSG service catalogue and connect it to human-facing product/service pages and machine-readable discovery. Publish `llms.txt`, `agents.md`, an A2A Agent Card, OpenAPI and MCP documentation only for endpoints that exist. Add clear CTAs for human signup, subscription/purchase, agent connection, API access and procurement consultation. Each CTA must lead to a working test-mode or enquiry flow. Add sitemap, robots and structured metadata. Do not publish unapproved prices, fake proof, fake traffic or services still marked planned.

### Prompt D — Stripe commerce and entitlement engine

Inspect the existing Stripe code and verify the intended account before changing anything. Use test mode. Build hosted Checkout, customer portal, signed idempotent webhooks, product/price mapping, entitlement activation, usage metering, preflight/reserve/settle/release, refunds, chargeback reversal and reconciliation. Use integer minor units and append-only ledger entries. Keep all secret keys server-side. Do not create live prices, enable live mode or change production webhook destinations. Test success, decline, duplicate webhook, delayed webhook, cancellation, refund, chargeback, timeout and replay.

### Prompt E — Agent REST API and MCP service

Implement a versioned REST API and MCP server for the approved service catalogue. Expose discovery, service details, pricing/limits, account status, usage/balance, permitted prospect research, Reel Intelligence, Social Intelligence and other tools only after each capability is implemented and rights-reviewed. Require delegated owner identity, scoped credentials, tenant isolation, rate limits, quotas, spend ceilings, preflight estimates, idempotency and audit. Return machine-readable errors and signed/traceable work receipts. Do not expose internal admin tools or private datasets.

### Prompt F — Analytics and agent discovery dashboard

Build first-party analytics that distinguish human visitors, known crawlers, unknown bots, verified agents, agent operators, anonymous sessions and authenticated API clients. Track discovery endpoints, referrals, service-page visits, CTAs, signups, verified owners, paid conversions, tool calls, usage, revenue, churn, latency and errors. Build owner dashboards with 1/7/30-day active agents and customer cohorts. Add attribution for GitHub, search, LinkedIn, direct, agent directories and confirmed social platforms. Persist data beyond GitHub's 14-day traffic window. Do not claim that a crawler request is a unique agent.

### Prompt G — External directories, Modbook/Moltbook and launch readiness

Investigate the exact platform meant by “Modbook”; it may mean Moltbook, but do not assume. Confirm canonical URL, current official API, auth, terms, rate limits, content policy and security. Build an adapter interface but leave it disabled until the owner confirms the target and the API is verified. Add directory listings and public docs for other confirmed agent ecosystems using their official submission processes. Complete G0-G7 QA, security review, RLS tests, billing tests, E2E tests, monitoring, backups and rollback. Produce a release evidence report. Stop before production deployment, live billing or external publishing and request owner approval.

---

## 12. Owner dashboard: minimum launch KPIs

| KPI | Definition |
|---|---|
| Human unique visitors | First-party consented unique sessions |
| Agent discovery requests | Requests to agent manifests/docs, classified by known crawler vs unknown |
| Verified agent identities | Active agent identities with verified owner/operator |
| Active agents (1/7/30d) | Distinct verified agents with successful authenticated usage |
| Paid human accounts | Unique customers with active paid entitlement |
| Paying agents | Verified agents with at least one settled billable transaction |
| Conversion rate | Paid conversions / eligible unique human or agent prospects |
| Gross/net revenue | Payments less refunds, fees/tax as separately reported |
| Agent ARPA | Agent-attributed net revenue / paying agent accounts |
| Cost-to-serve | Provider, compute, data and support costs per tool/service |
| Contribution margin | Net revenue less direct cost-to-serve and commissions |
| Reliability | Availability, error rate, p95 latency, webhook lag and failed jobs |

## 13. Current verified baseline at specification creation

- GitHub account connection: active.
- Accessible repository count: 44.
- Main app repository: public; default branch `main`.
- Development branch: `feature/ai-reel-intelligence-v1`.
- Development branch latest commit at audit: `7dfc7c4b7488d539754b7e2c592d376beb5939dc`.
- GitHub traffic (preceding 14 days): 17 page views, 2 unique visitors, 10 clones, 10 unique cloners; one identified referral source was LinkedIn.
- GitHub traffic does not identify agent visitors or paying customers.
- Stripe connection in this ChatGPT workflow: inactive at audit; owner reports a separate Muse/GitHub connection that must be verified by Muse.
- “Modbook” integration: not identified or verified; exact platform confirmation required.
- No claim is made that shared login, live Stripe payments, public MCP, agent billing or production autonomy is currently working.

**End of specification.**
