# SSG Social Intelligence & Account Automation
## Product requirements and independent implementation specification
**Owner:** Secure Supplies Group / Donatelli LLC  
**Repository:** SecureSupplies/secure-supplies-creator-network  
**Status:** Build specification — not yet implemented or production-ready  
**Target:** Multi-tenant SaaS for people and authorised AI agents

## 1. Product objective
Build a Secure Supplies-owned social account operations platform inspired by the legitimate account-management use cases of commercial Instagram management products. This is an independent implementation; do not copy proprietary source code, UI assets, reverse-engineer protected components, or use another vendor's credentials.

The product must provide a unified workspace for connected professional social accounts, content operations, inbox management, moderation, analytics, compliant lead capture, and agent-accessible workflows. It must monetise through subscriptions, metered usage, and approved prepaid credit packs.

## 2. Product modules
### A. Account Control Centre
- Connect and disconnect Instagram Business/Creator accounts using Meta's official OAuth flow and user-granted permissions.
- Multiple connected accounts per organisation, account health, permission status, token expiry/refresh state, provider errors and audit history.
- No collection or storage of Instagram passwords, browser cookies, session files, or personal account credentials.
- Personal Instagram accounts are not supported unless Meta provides an approved API capability.

### B. Content Studio & Scheduler
- Draft, edit, preview and organise captions, media assets, hashtags and campaign tags.
- Calendar, queues, approval workflow, scheduled publishing, retry handling and publishing status.
- Publish only using Meta-approved publishing endpoints and current format/eligibility/rate limits.
- Require explicit tenant approval for publishing; support role-based approval and a dry-run mode.
- Asset storage with tenant isolation, file validation, retention controls and copyright/usage metadata.

### C. Unified Inbox & Community Management
- Read and respond to messages only through supported Meta messaging APIs, approved permissions, valid conversation context and applicable messaging windows.
- Manage comments and replies on connected accounts' own media where API permissions allow.
- Assign conversations, internal notes, tags, SLA queues, canned responses, human handoff and audit trail.
- AI may draft suggested replies; sending requires authorised policy and consent/context checks.
- No unsolicited cold-DM campaigns, DM blasting, contact harvesting, forced group joins or automated engagement farming.

### D. Analytics & Reporting
- Account and media insights available through approved APIs: reach, engagement, follower trends where available, views, saves, shares and publishing performance.
- Campaign-level attribution from tracked links and first-party opt-in forms.
- Export CSV/PDF, scheduled reports and agent-readable JSON.
- Show metric definitions, data freshness, API limitations and missing-data states; never fabricate unavailable metrics.

### E. Compliant Lead Intelligence
- Capture inbound enquiries from authorised messages, comments, lead forms, web forms, click-to-message ads and user-submitted contact details.
- Enrich only from permitted public business sources or data providers with documented rights and terms.
- Consent/provenance fields, purpose, timestamp, source, lawful basis where applicable, opt-out and suppression list.
- CRM sync via supported connectors (initial target: existing SSG CRM workflow; validate Zoho integration before implementation).
- No scraping private groups, followers, likers, commenters or competitor ad audiences; no automated extraction of personal data from Instagram pages.

### F. AI Agent Gateway
- Versioned REST API, OpenAPI document and MCP server exposing scoped tools.
- Tenant-scoped OAuth/API keys, least-privilege scopes, key rotation, per-agent identity, request signing where appropriate, idempotency keys, rate limits and audit logs.
- Tool groups: account.list, account.health, media.list, media.insights, content.draft, content.schedule, content.publish (approval-gated), inbox.list, inbox.suggest_reply, inbox.send_reply (policy-gated), comments.list, comments.reply, reports.create, leads.list, leads.create_from_inbound, usage.balance.
- Every tool returns structured JSON, stable error codes, pagination cursors and provenance.
- Agent calls must not bypass human approvals, tenant boundaries, provider policy or billing controls.

## 3. Integrations
### Phase 1
- Meta Instagram Graph/Instagram Platform APIs for professional accounts.
- Existing Supabase backend and RLS model, after authentication and tenant isolation review.
- Existing React/Vite/TypeScript frontend and Netlify Functions.
- Stripe subscriptions, billing portal and metered/prepaid usage, after Stripe connection and test-mode validation.
- MCP and OpenAPI agent interfaces.

### Phase 2
- Zoho CRM integration after verifying current SSG Zoho setup and available authorised connector/API.
- Google Drive/Dropbox or S3-compatible media library connectors only where user authorises.
- Slack/email notifications and approval alerts.
- Meta Ads/Lead Ads integration subject to Meta app permissions and review.

### Phase 3
- Other social networks only through their official APIs and approved scopes; connector architecture must be provider-neutral.
- Agent directories/registries: publish MCP server metadata and integration guides; do not claim listing or certification until completed.

## 4. Commercial model
Initial test pricing proposal (not final public pricing):
- Explorer: $0 / limited monthly credits
- Solo: $29/month
- Pro: $99/month
- Growth: $299/month
- Business: $799/month
- Enterprise: negotiated
Add optional prepaid credit packs after cost modelling.

Billing requirements:
- Stripe test mode first; no live products, live charges or production webhook changes without owner approval.
- Append-only usage ledger with reserve/settle/release transactions.
- Charge only for successful billable operations; idempotent webhook processing and reconciliation.
- Separate subscription entitlements from usage credits.
- Agent API returns payment_required with a hosted checkout/billing portal handoff when supported.
- Usage caps, alerts, hard stops and admin overrides with audit records.
- Affiliate commissions only after fraud, refund, chargeback and cancellation adjustments; final percentage and terms require owner approval.

## 5. Safety, platform and legal boundaries
Hard-block:
- Scraping or harvesting followers, likers, commenters, private group members or competitor ad audiences.
- Credential collection, cookie/session extraction, browser fingerprint spoofing, stealth automation or rate-limit evasion.
- Forced group joins, auto-follow/unfollow, artificial likes/comments/views, engagement pods or fake accounts.
- Unsolicited bulk DMs or sending outside supported messaging permissions/windows.
- Circumventing Meta app review, permissions, content publishing limits or messaging restrictions.

Allow:
- Official OAuth connections, authorised account operations, content publishing, insights, moderation and supported messaging.
- Inbound lead capture and follow-up where the user initiated contact or provided consent.
- Human-approved AI drafting and workflow automation.
- Public business information research where collection and reuse are lawful and permitted.

Implement provider policy checks as server-side enforcement, not merely UI warnings. Add a kill switch per provider and per tenant.

## 6. Security and data architecture
- Every record includes organisation_id and ownership constraints.
- RLS policies and server-side authorisation tests for every tenant-owned table.
- Never trust organisation_id, role, plan, credit balance or approval state supplied by the browser or agent.
- Store provider tokens encrypted server-side; never return secrets to browser or agent tools.
- Separate provider credentials from user API keys; rotate and revoke independently.
- Audit log: actor, tenant, action, resource, timestamp, request id, approval reference, result.
- Webhook signature verification, replay protection and idempotency.
- Data retention/deletion/export workflows and privacy notice.
- Rate limits per tenant, user, connected account and agent key.
- Dependency scanning, secret scanning, CI tests, backups and incident runbook.

## 7. Existing repository constraints
The repository already contains a React 19 / TypeScript / Vite frontend, Netlify Functions, Supabase migrations/RLS, and an existing Creator Partner Network. Preserve that application. Do not replace its routes, branding, membership system, referral/commission logic or existing production data. Existing demo mode must not be mistaken for production authentication. Trace and test production auth before adding protected features.

Implement in a new feature branch and keep main untouched. Do not deploy to production, change repository visibility, enable live billing or merge without explicit owner approval.

## 8. Delivery sequence and acceptance gates
1. Source audit: map auth/session, tenant model, RLS, Netlify functions, current Instagram integration, existing billing, tests and deployment.
2. Baseline quality: install dependencies and run typecheck, lint, unit tests, build and E2E; record failures before changes.
3. Architecture: tenant-scoped schema, OAuth/token vault, provider adapter interface, audit/usage ledger.
4. Vertical slice: connect one professional Instagram account in a development Meta app; show account health and read own media/insights.
5. Content workflow: draft -> approval -> schedule -> publish using Meta's supported API in a test environment.
6. Inbox workflow: list authorised conversations and draft replies; send only after policy/context checks.
7. Agent gateway: read-only tools first, then approval-gated write tools; publish MCP and OpenAPI docs.
8. Stripe test mode: plans, checkout, portal, usage ledger, idempotency, failed-payment and refund tests.
9. Admin, monitoring, security review, backup/restore, privacy/deletion and operational runbooks.
10. Staging acceptance and owner sign-off before any production release.

Definition of done: all tests pass; tenant-isolation and permission tests pass; Meta app review requirements are met; Stripe test-mode reconciliation passes; agent tools enforce scopes/approvals/credits; observability and rollback are tested; production release is separately approved.
