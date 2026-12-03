> ## ⛔ SUPERSEDED — DO NOT BUILD (Daniel Donatelli, confirmed 2026-12-03)
>
> This intake brief is **stopped and superseded**. The source reel (DenBmBRpqly, Mr.iliquid, 2026-10-17) was independently verified live on 2026-12-02: it demonstrates a personal-brand management service built on a Telegram "Spoofer Bot" that mass-DMs ~100 personal brands per day on Instagram. It is **not** TeleRaptor, and no 19-module Windows suite is shown or named in it — the earlier identification of this reel as TeleRaptor was wrong.
>
> Mass-DM / scraping-based outreach is a method Daniel has rejected repeatedly (2026-11-14 and 2026-11-19, confirmed again 2026-12-03). **Do not run Prompt A or any part of this build.** No replacement build is authorised by this document. The only salvageable thread — a generic, compliant personal-brand content-repurposing service — would require a new, separate proposal and Daniel's explicit approval.
>
> Correction record: ~/workspace/your_files/reel-denbmbrpqly-correction-2026-12-02.md (Muse workspace).
>
> ---

# Instagram Reel Build Intake — DenBmBRpqly
## Muse AI implementation brief for Secure Supplies

**Owner:** Donatelli LLC d/b/a Secure Supplies Group  
**Repository:** `SecureSupplies/secure-supplies-creator-network`  
**Development branch:** `feature/ai-reel-intelligence-v1`  
**Source Reel:** https://www.instagram.com/reel/DenBmBRpqly/?cnvx=OW41MGVjbmV2bjA1  
**Expected source asset:** `grabfy-DenBmBRpqly-1.mp4`  
**Status:** Intake and build instruction committed; the Reel's actual contents have not yet been independently transcribed or verified in this environment.

---

## 1. Objective

Turn the software, workflow, AI capability, or commercial method demonstrated in the referenced Reel into a verified product opportunity for Secure Supplies. Do not build a speculative clone based on the URL, filename, thumbnail, or assumptions.

First inspect the supplied MP4 (when made available to the Muse workspace) and create an evidence-based feature specification. Then compare it with the existing Creator Network, AI Growth Engine, Reel Intelligence, Social Intelligence, and Parser.im-inspired Global Lead Intelligence plans. Reuse existing modules and infrastructure wherever practical. Build an improved, secure, multi-tenant product that can serve Secure Supplies internally and be sold to external businesses, creators, operators, and authorised AI agents.

This is a development-branch task. Do not deploy, merge to `main`, change production infrastructure, run live billing, or send external messages without explicit approval.

## 2. Mandatory source verification — do this before designing

1. Locate the actual video asset. Search the Muse-provided workspace and authorised project storage for `grabfy-DenBmBRpqly-1.mp4`. If unavailable, stop feature-specific implementation and report the exact missing input. Do not infer what the presenter said.
2. Extract the audio and generate a timestamped transcript. Preserve speaker wording where intelligible; mark uncertain passages as `[unclear]`.
3. Inspect the complete video, including on-screen text, UI screens, demonstrations, URLs, product names, workflow steps, and transitions. Capture timestamps and screenshots/keyframes where useful.
4. Separate:
   - directly observed facts;
   - claims made by the presenter;
   - inferred technical architecture;
   - unknowns requiring validation.
5. Identify every named product, service, repository, API, model, integration, browser extension, automation, data source, pricing tier, and distribution channel. Verify current product/API capabilities from official documentation before relying on them.
6. Produce `docs/social-intelligence/reel-denbmbrpqly-analysis.md` with:
   - executive summary;
   - timestamped transcript;
   - feature inventory;
   - user journey and workflow;
   - system components and integrations;
   - data inputs/outputs;
   - claimed versus verified capabilities;
   - licensing, platform-policy, privacy and security risks;
   - build-versus-buy assessment;
   - estimated implementation phases and dependencies;
   - confidence rating for each material conclusion.
7. If the video is inaccessible, provide a clear blocker report and request the MP4 or a screen recording. Continue only with generic integration scaffolding that does not pretend to reproduce the unseen demonstration.

## 3. Product design requirements

After evidence review, determine whether the capability belongs inside an existing module or should be a separately packaged feature of the SSG platform. Prefer one integrated product and shared identity, billing, permissions, telemetry, and customer data model over a disconnected application.

Evaluate these commercial packaging options:
- internal Secure Supplies operating tool;
- customer-facing SaaS module;
- metered REST API;
- MCP tools for authorised AI agents;
- white-label / agency edition;
- enterprise deployment and integration services.

Design around recurring revenue, customer retention, measurable customer outcomes, low marginal serving cost, and clear usage-based gross-margin controls. Do not publish or activate pricing until provider costs, quotas, support burden, and gross margin are modelled.

## 4. Existing platform integration

Inspect the current repository before changing code. Reuse existing patterns and identify the actual implementation status of:
- React / TypeScript / Vite frontend;
- Netlify Functions and server-side API patterns;
- Supabase authentication, tenant model, migrations and row-level security;
- existing AI Growth Engine, Reel Intelligence and Social Intelligence modules;
- existing Parser.im-inspired lead-intelligence specification;
- existing usage, subscription, agent, CRM and integration abstractions.

Do not assume a documented feature is already implemented. Verify source code, schemas, tests, environment variable names, deployment configuration, and runtime behavior. Do not duplicate existing capabilities.

Where relevant, connect the demonstrated capability to SSG commercial verticals: diesel and DEF, fleet and trucking, construction, mining, agriculture, marine and bunkering, aviation fuel, industrial gases, LNG/CNG/RNG, hydrogen, chemicals, data centres, energy infrastructure, and public procurement.

## 5. Security, privacy and platform compliance

- Use official APIs, OAuth, documented integrations, licensed datasets, customer-authorised sources, and first-party data.
- Respect platform terms, robots/access controls, rate limits, privacy laws, consent requirements, and data-provider licences.
- Do not implement credential harvesting, session-cookie collection, stealth scraping, fingerprint evasion, access-control circumvention, rate-limit bypass, or scraping of private/gated content.
- Do not collect personal contact details or social engagement data in ways prohibited by the source platform or law. Public visibility alone is not proof of consent to marketing.
- Maintain source provenance, retrieval timestamp, permitted purpose/rights basis, confidence, retention policy, consent/opt-out status where applicable, and deletion handling.
- Enforce tenant isolation server-side. Never rely on frontend role switches or client-supplied tenant IDs as authorization.
- Store API keys as hashes; redact secrets from logs; validate webhook signatures; use idempotency keys; audit privileged actions.
- Keep all write actions, outbound messages, account actions, CRM mutations, and paid usage behind explicit permissions and approval gates.

## 6. Architecture and engineering deliverables

Once the Reel is verified and the design approved within this development task:

1. Write an architecture decision record explaining reuse versus new components.
2. Create a dependency map and data-flow diagram in Mermaid.
3. Define typed interfaces and API contracts before implementing integrations.
4. Implement a thin vertical slice rather than a broad untested feature:
   - authenticated tenant context;
   - one demonstrated core workflow;
   - server-side validation and authorization;
   - durable job/status handling if asynchronous;
   - audit and error handling;
   - usage metering where monetisation applies;
   - minimal UI and operator visibility.
5. Add unit tests, integration tests with mocked external services, authorization/RLS tests, failure-path tests, and documented manual acceptance tests.
6. Add OpenAPI documentation for public REST endpoints. Add MCP tools only where they provide a real agent workflow; expose narrowly scoped tools with explicit tenant and permission checks.
7. Add feature flags and safe defaults. No production secrets in source control.
8. Document environment variables using names and descriptions only; never include secret values.
9. Update README and deployment runbook only where necessary. Clearly identify steps requiring human configuration or provider approval.
10. Run the available lint, typecheck, test and production build commands. Record exact commands and actual outcomes. Never claim a test passed if it was not run.

## 7. Muse AI master prompt — execute in sequence

**PROMPT A — INSPECT AND TRANSCRIBE**

You are the senior product engineer and technical analyst for Secure Supplies Group. Analyse the Instagram Reel at the source URL in this document using the actual MP4 asset in the authorised workspace. Transcribe all intelligible speech with timestamps, inspect all visible UI and text, identify named software and integrations, and create the evidence-based analysis file specified above. Cite official documentation for current API/product claims. Clearly label unknowns. Do not invent missing video content. If the MP4 is absent or unreadable, stop and report the blocker.

**PROMPT B — REPOSITORY FIT AND GAP ANALYSIS**

Inspect the current feature branch and existing implementation. Map every verified Reel feature to existing files, modules, database tables, functions, integrations, and tests. Classify each as reuse, extend, replace, buy/integrate, or defer. Identify security and architecture gaps. Do not duplicate existing AI Growth Engine, Reel Intelligence, Social Intelligence, or Global Lead Intelligence functionality. Produce an implementation plan with ordered tasks, dependencies, acceptance criteria, effort bands, risks, and commercial rationale.

**PROMPT C — BUILD THE VERTICAL SLICE**

Implement the smallest end-to-end version of the highest-value verified capability on this feature branch. Follow current repository conventions. Add migrations only when required and include tenant-safe RLS policies. Enforce authorization on the server. Use mocked integrations for tests and sandbox/test mode for external services. Add audit events, error states, rate limits, usage metering and feature flags where appropriate. Do not expose unapproved write actions. Do not change production settings or deploy.

**PROMPT D — AGENT AND API PRODUCTISATION**

If the verified capability is suitable for external agents, expose a versioned REST API and a narrowly scoped MCP interface. Define tool schemas, authentication, tenant scoping, quotas, metering, error codes, idempotency, and examples. An agent must be able to discover capabilities and pricing/limits before consuming paid usage. Add a human-readable integration guide and sample client. Do not expose internal secrets, unrestricted database access, or cross-tenant search.

**PROMPT E — COMMERCIAL MODEL**

Prepare a cost-to-serve model using verified vendor pricing and measured infrastructure assumptions. Estimate per-operation costs, gross margin at proposed tiers, free-tier abuse exposure, support requirements, and enterprise deployment costs. Treat all proposed prices as hypotheses until validated. Recommend the simplest packaging that produces recurring revenue without creating unbounded third-party API costs.

**PROMPT F — QA AND RELEASE GATE**

Run all available checks. Verify tenant isolation, role permissions, API key handling, rate limits, usage ledger correctness, webhook idempotency if applicable, data deletion/retention behavior, and provider failure handling. Produce a release-readiness report listing passed, failed, blocked and not-run checks. Do not merge, deploy, activate live billing, or contact customers. Stop and request approval for any production-impacting action.

## 8. Acceptance criteria

This task is complete only when:
- the Reel has been inspected and the transcript/feature analysis is saved, or a precise missing-asset blocker is documented;
- all implemented features trace to observed requirements;
- existing repository capabilities have been checked before duplication;
- the vertical slice works in local/test mode;
- tenant and authorization tests exist;
- API/MCP contracts and commercial usage controls are documented where applicable;
- test outcomes are truthful and reproducible;
- no production branch, live billing, customer data, or deployment was changed.

## 9. Required final report from Muse

Return:
1. What the Reel actually demonstrates, with timestamps.
2. What is verified versus merely claimed.
3. What should be built and why.
4. Files created/changed and migrations added.
5. APIs, providers and permissions required.
6. Tests run and exact results.
7. Estimated build and operating costs, with assumptions.
8. Commercial packaging recommendation.
9. Remaining blockers and human decisions.
10. Confirmation that work stayed on `feature/ai-reel-intelligence-v1` and no production deployment occurred.

**Execution rule:** Begin with Prompt A. Do not skip source verification or jump directly to coding.
