# SSG Social Intelligence & Account Automation — Build Plan
## Execution backlog for Muse / engineering agents

### First sprint: discovery and safe foundation
- [ ] Read docs/ai-growth-engine/AUDIT_REPORT.md and existing master build spec.
- [ ] Trace actual production authentication from app entry through route guards and Netlify Functions. DemoContext is not production authentication.
- [ ] Map Supabase tables, migrations, RLS policies and service-role usage.
- [ ] Search the complete codebase for Meta/Instagram, Stripe, OAuth, MCP, API-key, billing and tenant references.
- [ ] Run npm ci, npm run verify and npm run test:e2e; capture baseline logs.
- [ ] Confirm the current Netlify site and deployment context after authorised connection; never expose secret values.
- [ ] Confirm Stripe connection and use test mode only.
- [ ] Create a Meta developer app for development and identify required permissions/App Review requirements.

### Second sprint: Instagram read-only vertical slice
- [ ] Add provider adapter interface and Instagram professional-account adapter.
- [ ] Add secure OAuth callback and encrypted token storage.
- [ ] Add connected-account health page.
- [ ] Read own account profile, own media and available insights.
- [ ] Add tenant isolation, permission-denial, expired-token and rate-limit tests.
- [ ] No scraping, audience harvesting or DM automation.

### Third sprint: publishing and inbox
- [ ] Content draft library and calendar.
- [ ] Approval workflow with actor, timestamp and content hash.
- [ ] Publish through official API with eligibility preflight and idempotent jobs.
- [ ] Unified inbox for supported conversations and comments.
- [ ] AI reply suggestions; send action must enforce supported messaging context and tenant approval policy.
- [ ] Add human handoff, opt-out/suppression and audit trail.

### Fourth sprint: agent product and monetisation
- [ ] REST/OpenAPI and MCP server.
- [ ] Scoped machine credentials and per-agent identities.
- [ ] Read-only tools first; write tools require explicit scopes and approval.
- [ ] Usage ledger with reserve/settle/release.
- [ ] Stripe test-mode subscriptions, credit packs, billing portal and webhook reconciliation.
- [ ] Machine-readable payment_required response and hosted checkout handoff.
- [ ] Agent documentation, sample client and registry metadata.

### Fifth sprint: release readiness
- [ ] Security review, RLS tests, secret scan and dependency audit.
- [ ] Provider API policy review and Meta App Review.
- [ ] Load, retry, webhook replay, quota and cost tests.
- [ ] Monitoring, alerting, backups, restore test, data export/deletion.
- [ ] Staging deployment and owner acceptance.
- [ ] Production release only after explicit owner approval.

### Release controls
Never merge to main, deploy production, change public/private repository visibility, enable live Stripe billing, or send messages/publish content on behalf of a tenant without explicit authorisation.