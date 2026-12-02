# Secure Supplies GitHub Portfolio — Integration Register

**Snapshot date:** 2026-12-02  
**Inventory source:** authenticated Secure Supplies GitHub repository listing  
**Repositories visible in snapshot:** 44  
**Purpose:** define how projects connect without forcing unrelated engineering, research or archive repositories into the customer identity/billing system.

## Integration principles

1. The portfolio is a connected ecosystem, not one giant application.
2. Only customer-facing products use the shared customer identity, service catalogue, billing and entitlement layer.
3. Engineering, research and archive repositories link to relevant public product pages and documentation but do not receive customer credentials or payment data unless a separately approved service requires it.
4. Private repositories remain private. No source code, credentials, internal records, operational dashboards or customer information may be exposed through public discovery.
5. Each public-facing project must link back to a canonical SSG service page, support route and relevant agent documentation.
6. All cross-project calls use versioned APIs, scoped credentials, tenant IDs, request IDs and audit logs. Do not connect repositories by sharing database passwords or copying secrets.
7. Every row below is an inventory classification based on repository metadata. It is not a source-level verification that the project is healthy, deployed, secure or operational.

## A. Commercial platform and shared services

| Repository | Visibility | Intended role | Integration disposition |
|---|---|---|---|
| `secure-supplies-creator-network` | Public | Agent/affiliate network, campaigns, commissions, creator/customer portal | **Canonical agent-commerce entry point.** Integrate catalogue, identity, billing, referrals, analytics, REST/MCP and public agent discovery here. |
| `secure-supplies-fuel-site` | Private | Source for public fuel/energy marketing site | Connect approved public service pages, quote CTAs, lead attribution and canonical service IDs. Keep source private. |
| `secure-supplies-data-command-center` | Private | Zoho CRM enrichment and lead-mining gateway | Private server-side intelligence adapter; tenant scope, permissions, provenance and audit required. Never expose raw gateway credentials. |
| `securesupplies-portal` | Private | Staff/customer portal, pricing and order workflows | Integrate shared identity/SSO and service entitlements after auth/RLS audit. Keep staff/admin permissions separate. |
| `daniel-muse-dash` | Private | Owner/operator dashboard | Private operational cockpit. Read analytics from approved APIs; never expose admin endpoints or owner-only data to agents/customers. |
| `referral-system` | Private | Referral-system API (repository description) | Audit and decide whether to consolidate into creator-network attribution/commission engine or retain as a versioned internal service. Avoid duplicate commission ledgers. |
| `bit-secure-site` | Private | Bit Secure website / Solidity-related project | Separate product/security review. Do not connect wallet/token flows to SSG customer billing without explicit approval. |
| `metamask-connect` | Private | Wallet connection project | Keep wallet identity separate from human login. If retained, use signed challenge verification; never treat wallet address alone as legal identity. |

## B. Agent discovery, public documentation and distribution

| Repository | Visibility | Intended role | Integration disposition |
|---|---|---|---|
| `awesome-agents` | Public | Curated AI agent resource list | Add a clearly labelled SSG agent services listing with canonical docs, API/MCP links and pricing page only after endpoints are live. |
| `awesome-agent-boards` | Public | Agent community/discovery board list | Add approved agent-directory distribution workflow and campaign attribution. Do not automate spam submissions. |
| `SecureSupplies.github.io` | Public | GitHub Pages site | Audit purpose and current deployment; link to canonical service catalogue if still used. |
| `assets` | Public | Crypto-token information collection (repository description) | Unrelated public data project unless owner confirms a commercial integration. No shared customer identity or billing by default. |

## C. Hardware, energy research and technical knowledge products

| Repository | Visibility | Intended role | Integration disposition |
|---|---|---|---|
| `hardware-index` | Public | Open hardware index, PCB/3D parts | Candidate catalogue/service page; separate SKU, rights, stock and fulfilment checks before checkout. |
| `stanley-meyer-water-fuel-rwg-forum` | Public | AI-indexable historical research/forum summaries | Research content only; cite provenance and label experimental claims. May link to books/manuals, not present claims as verified performance. |
| `hydronano-power-labs` | Public | Nano-bubble / hydrogen energy research documentation | Research and technical content hub; link to approved digital products and enquiry routes. No unsupported performance claims. |
| `STANLEYAMEYER` | Public | Historical Stanley A. Meyer material | Archive/research cross-link only; confirm content, licensing and technical claims. |
| `converting-Meyers-to-Modern-Circuits` | Public | Modern circuit conversion research | Technical documentation; link to relevant hardware-index items after BOM and revision verification. |
| `stanslegacy-vic-matrix-preservation` | Public | Legacy preservation site | Archive link; confirm rights and maintenance ownership. |
| `stanslegacy-archive.` | Private | Backup/archive repository | Preserve private; backup and retention review. No public customer access. |
| `Hydruino` | Public | Hyduino/Speeduino/H2 gas management system project | Technical project; document supported hardware and limitations; link to verified hardware/services. |
| `Hydunio-Dash` | Public | Dashboard project (name as listed) | Verify exact purpose and relationship to Hydruino before linking. |
| `speeduino` | Public | Speeduino engine-management project | Upstream/community code; preserve licence and attribution. Link only where relevant. |
| `Speeduino-` | Public | Additional Speeduino-related repository | Verify whether duplicate, fork or separate project before consolidation. |

## D. Industrial automation and PLC project family

These repositories are a technical portfolio, not automatically customer-facing SaaS. The intended integration is a private project registry, documentation index, revision/BOM traceability, demo media and enquiry/quotation route. If any PLC project becomes a paid remote-monitoring service, implement a separate secure gateway and customer-specific authorization; never expose PLC control interfaces directly to public agents.

| Repository | Visibility | Intended role | Integration disposition |
|---|---|---|---|
| `WFC-SWR-PLC` | Private | PLC automation project | Private engineering registry; audit source, hardware dependencies and safety status. |
| `Three-Phase-Alternator-SWR-Resonance-PLC` | Private | PLC automation project | Same project registry; require electrical/safety review before commercial claims. |
| `Power-Metering-PLC` | Private | PLC automation project | Potential metering product/service; verify accuracy, protocol and cybersecurity. |
| `Gas-Tank-Level-Monitoring-in-Trucks` | Private | PLC automation project | Potential fleet/tank monitoring; customer data and telemetry require tenant isolation. |
| `Gas-Metering-PLC` | Private | PLC automation project | Verify metrology, calibration, gas compatibility and safety requirements. |
| `Remote-Battery-Monitoring-PLC` | Private | PLC automation project | Potential telemetry service; expose read-only data through a hardened gateway. |
| `Remote-Engine-Monitoring-PLC` | Private | PLC automation project | Potential telemetry service; no remote actuation without explicit safety controls. |
| `Hydronic-System-PLC` | Private | PLC automation project | Technical registry and verified documentation. |
| `Thermo-Max-Tank-PLC` | Private | PLC automation project | Technical registry and verified documentation. |
| `Heat-to-Power-PLC` | Private | PLC automation project | Technical registry; verify thermodynamic/electrical performance claims. |
| `Victron-Sync-Master-Panel-to-All-PLC-Controllers` | Private | PLC automation project | Integration candidate; validate supported Victron and PLC interfaces. |
| `Rectenna-to-Power-PLC` | Private | PLC automation project | Research/engineering status; do not market as commercially validated without evidence. |
| `Pressure-to-Power-PLC` | Private | PLC automation project | Research/engineering status; verify test data and safety. |
| `Gas-to-Power-EEC-Electron-Extraction-PLC` | Private | PLC automation project | Research/engineering status; technical validation required. |
| `Hydrunio-PLC` | Private | PLC automation project | Verify spelling, scope and relationship to Hydruino/Hydunio before cross-linking. |
| `Gas-Management-System-PLC` | Private | PLC automation project | Candidate industrial gas monitoring/management product after safety and cyber review. |
| `Water-Tank-Auto-Fill` | Private | PLC automation project | Potential control/monitoring project; no public control access. |
| `Gas-Pressure-controller` | Private | PLC automation project | Safety-critical control; require independent engineering validation. |
| `Nano-Bubble-Vic-PLC` | Private | PLC automation project | Research/engineering status; connect to relevant research index only. |
| `Hydrogen-fracturing-process-PLC` | Private | PLC automation project | Safety-critical industrial process; restricted access and formal hazard review. |
| `Steam-Resonator-PLC` | Private | PLC automation project | Research/engineering status; verify test evidence and safety before marketing. |

## E. Cross-project service contract

For every project approved for commercial integration, create a registry entry with:

- `project_id`, `repository_url`, `visibility`, `owner_team`, `canonical_service_id`
- `integration_type`: `public_link`, `read_api`, `write_api`, `agent_tool`, `mcp_server`, `billing_entitlement`, `analytics_source`
- `api_version`, `auth_scopes`, `tenant_scope`, `data_classification`, `rate_limit`
- `pricing_reference`, `support_route`, `status`, `last_verified_at`, `health_check_url`
- `deployment_environment`, `rollback_reference`, `responsible_operator`

All service events should carry a common `tenant_id`, `actor_type`, `actor_id`, `service_id`, `request_id`, `source` and `attribution_id` where applicable. Use service-to-service authentication, not shared human passwords.

## F. Required Muse audit before implementation

1. Re-enumerate all 44 repositories and compare with this snapshot.
2. Inspect each repository's README, manifests, source tree, workflows, deployments and security settings.
3. Verify current branches and last commits. Do not assume the snapshot's branch is still current.
4. Group duplicated/overlapping systems and recommend consolidation only with evidence.
5. Identify which repositories are deployed, dormant, archived, experimental or unknown.
6. Build a visual dependency graph and a machine-readable integration register.
7. Create cross-links only after confirming canonical destinations and access classification.
8. Do not modify PLC firmware, control logic, wallet code, payment code or production deployments as part of a documentation-only pass.
9. Keep all changes on feature branches and produce a pull request for owner review.
10. Report exact commit SHAs, tests, unresolved access needs and production approval gates.

**Important:** “Interlinked” means discoverable and integrated through secure, documented contracts. It does not mean every repository should share one database, one credential, or unrestricted access to every other project.
