# Secure Supplies AI Reel Intelligence — Build Specification & Master AI Coding Prompt

**Product owner:** Donatelli LLC d/b/a Secure Supplies Group  
**Product:** Secure Supplies AI Reel Intelligence  
**Version:** 1.0 — discovery/MVP specification  
**Repository:** SecureSupplies/secure-supplies-creator-network  
**Development branch:** feature/ai-reel-intelligence-v1

## Important scope boundary

This specification defines the first product module: an AI video/reel intake, transcription, analysis and research workspace. The source Instagram Reel supplied by the product owner could not be reliably retrieved in this environment. Therefore, this document does NOT claim to identify or reproduce the three specific tools mentioned by the presenter. Those tool-specific modules must be added after the owner supplies the video file or a screen recording with audible speech. Do not invent their names, functions or workflows.

## Product objective

Build a secure, responsive web application that accepts an authorised video file or supported public video URL and turns it into a structured, searchable intelligence report. The application must help an operator understand what was said, what appeared on screen, which tools/products/services were mentioned, what actions were recommended, and how to turn those findings into an implementation plan or GitHub-ready software prompt.

## Core user workflow

1. Create a project and provide a title, notes and source.
2. Upload a video/audio file OR submit a supported public URL.
3. Validate the source, file type, duration and size; show a clear access/permission error if unavailable.
4. Extract audio with FFmpeg when applicable.
5. Transcribe speech using a provider adapter (default: faster-whisper local provider; optional hosted provider configured by environment variables).
6. Preserve timestamps, language, confidence where supported, and speaker segments where supported. Clearly label diarisation as estimated, not identity verification.
7. Extract representative video frames at configurable intervals and scene changes; run optional vision analysis on those frames.
8. Combine transcript and visual observations into an evidence-linked analysis.
9. Detect named tools, products, companies, websites, URLs, people/roles, processes, technical terms, claims, prices and calls to action.
10. Produce a structured report, action register, comparison matrix and implementation backlog.
11. Generate a tailored AI coding prompt and optionally a technical specification for each identified tool.
12. Export transcript and report to Markdown, TXT, JSON and PDF-ready HTML. DOCX may be added as a subsequent export adapter.
13. Retain project history with user-controlled deletion and configurable retention.

## Required application modules

### A. Source intake
- Drag/drop upload for MP4, MOV, WEBM, MP3, WAV, M4A and other safe formats supported by FFmpeg.
- URL intake for explicitly supported sources only.
- Provider adapter interface; never assume Instagram URL extraction always works.
- Fallback to user-uploaded media whenever URL access fails.
- Never request a user's Instagram password or accept raw session cookies in the application.
- Never bypass private-account access controls, paywalls, DRM or platform restrictions.
- Display source, uploader/title metadata only when legitimately available, duration, file size and processing status.

### B. Media processing
- FFmpeg/ffprobe invoked server-side with safe argument arrays (never shell interpolation).
- Validate MIME type by inspecting content, not filename alone.
- Enforce configurable upload size, duration, CPU and processing time limits.
- Temporary files stored outside the public web root and deleted after processing according to retention policy.
- Background job queue with progress stages and retry policy.
- Idempotent job IDs; safe cancellation.

### C. Transcription
- Provider interface with local faster-whisper implementation.
- Configurable model size and compute device.
- Optional hosted transcription provider; credentials only from server environment.
- Output: transcript text, segment start/end times, detected language and optional word timestamps.
- Speaker diarisation only if provider supports it; speakers labelled Speaker 1, Speaker 2, etc.
- Preserve verbatim transcript separately from cleaned transcript.
- Mark uncertain words and low-confidence sections; never silently fabricate missing speech.

### D. Visual intelligence
- Sample key frames based on duration, scene changes and configurable maximum count.
- Optional OCR for on-screen text and captions.
- Optional vision model adapter for descriptions of visible objects, UI, diagrams, slides and actions.
- Keep visual observations separate from spoken transcript.
- Link each observation to a timestamp and frame identifier.
- Do not identify a person in the video; describe visible role/context only where relevant.

### E. Intelligence extraction
Return validated structured JSON using a versioned schema:
- executive_summary
- transcript
- speakers
- tools_mentioned: name, vendor, category, evidence_quote, timestamp, confidence, official_url_if_verified
- products_and_services
- websites_and_urls
- workflow_steps
- claims_and_metrics (with evidence and verification status)
- action_items (owner suggestion, priority, dependency)
- risks_and_unknowns
- questions_for_owner
- tool_comparison
- implementation_backlog
- generated_build_prompts

Every extracted item must carry evidence references to transcript timestamps or frame timestamps. Distinguish what the speaker explicitly says from model inference. Unknown fields remain null/unknown; do not invent.

### F. Research and verification
- Research adapter must be optional and explicitly enabled by the user.
- Verify official product/vendor sites before assigning canonical URLs.
- Separate official documentation, vendor marketing, independent reporting and user-generated commentary.
- Record source URL, retrieval date and a short evidence summary.
- Never present an unverified claim as fact.
- If browsing is not configured, mark research as pending rather than inventing citations.

### G. AI software builder
For every identified tool or workflow, generate:
- problem statement and target users
- feature inventory
- user stories and acceptance criteria
- architecture and recommended stack
- data model and API contracts
- UI page map
- security and privacy requirements
- integration/provider adapters
- testing plan
- deployment instructions
- phased MVP-to-advanced roadmap
- coding-agent master prompt

The owner must be able to edit and approve a generated specification before any repository write or deployment. Do not autonomously commit generated code to the production branch.

### H. User interface
Build a professional Secure Supplies-branded workspace:
- Dashboard: recent projects, processing state, usage and quick upload.
- New analysis: upload/URL, project name, permissions confirmation.
- Processing view: live progress with explicit stages and recoverable errors.
- Results workspace: tabs for Transcript, Frames, Tools Found, Workflow, Research, Action Plan and Build Prompt.
- Evidence inspector: click a transcript timestamp or frame to jump to the corresponding evidence.
- Export centre.
- Settings: model/provider configuration status, retention, usage limits and deletion.
- Responsive desktop/tablet/mobile layout; accessible keyboard navigation and clear empty/loading/error states.

### I. Suggested technical architecture
Prefer a modular monorepo compatible with the repository's existing TypeScript conventions. First inspect existing package scripts, linting, UI framework, authentication and deployment. Reuse existing patterns only where compatible; do not alter creator/affiliate business logic.

Suggested separation:
- apps/reel-intelligence-web — frontend
- services/reel-intelligence-api — API and job orchestration
- packages/reel-intelligence-core — schemas, adapters and shared types
- docs/reel-intelligence — architecture, setup, threat model and runbook

If a new service is unsuitable for the existing hosting model, document the reason and deploy the media-processing worker separately. Do not run FFmpeg or heavy transcription inside a short-lived serverless function.

### J. Security and operations
- Authentication and authorization must use the repository's established identity provider where appropriate.
- Enforce project-level ownership and server-side authorization on every read/write.
- Secrets must never be committed or exposed to browser code.
- Validate uploads, limit file size/duration, rate-limit URL submissions and protect against SSRF.
- URL fetcher must allowlist supported domains and reject private IP ranges, localhost, metadata endpoints and redirects into private networks.
- Use signed, expiring object-storage URLs where applicable.
- Add audit events for upload, analysis, export, deletion and admin actions.
- Add retention and hard-delete controls.
- Provide privacy notice and rights confirmation: users must own the content or have permission to process it.
- Never make public sharing the default.

## Quality gates — score each iteration

Score each category 0–10 with evidence:
1. Functional correctness
2. Transcript fidelity and timestamp accuracy
3. Evidence traceability / hallucination control
4. UI usability and responsive behaviour
5. Security / privacy
6. Performance and resilience
7. Accessibility
8. Test coverage
9. Deployment reproducibility
10. Documentation / operator handover

Do not claim 10/10 without passing automated tests and a documented manual acceptance run. Iterate on failing criteria. Report actual scores and unresolved gaps.

## Required tests
- Unit tests for URL validation, upload validation, transcript schema and evidence references.
- Integration tests with synthetic audio/video fixtures.
- Tests for no speech, multiple speakers, unsupported formats, oversized files, malformed URLs, inaccessible Instagram URLs, timeout, provider outage and cancellation.
- Security tests for SSRF, path traversal, MIME spoofing, unauthorized project access and secret leakage.
- End-to-end tests for upload → process → transcript → analysis → export.
- CI must run lint, typecheck, unit/integration tests and production build.

## Implementation sequence
Phase 0: inspect repository and document integration boundaries.
Phase 1: create isolated application shell, upload and project records.
Phase 2: implement FFmpeg pipeline and local transcription adapter.
Phase 3: add frame sampling, OCR/vision adapter and evidence model.
Phase 4: add intelligence extraction and report UI.
Phase 5: add research and coding-prompt generation.
Phase 6: exports, retention, security hardening and CI.
Phase 7: staging deployment and owner acceptance.
Do not merge to main or deploy to production without explicit owner approval.

## Master prompt for the coding agent

You are the senior full-stack engineer assigned to build Secure Supplies AI Reel Intelligence inside the existing Secure Supplies repository. Start by inspecting the entire repository, its conventions, package scripts, framework, authentication, database, hosting and CI. Do not overwrite or refactor unrelated functionality. Implement the specification in small, reviewable increments on the dedicated feature branch. Reuse the established stack when technically appropriate; explain any deviation.

Build a functioning vertical slice first: project creation → authorised media upload → secure processing job → transcript with timestamps → results screen → Markdown/JSON export. Use synthetic fixtures and a deterministic mock provider in tests so CI does not require paid APIs or real Instagram access. Then add local faster-whisper, FFmpeg, frame sampling, OCR/vision and evidence-linked intelligence extraction behind provider interfaces. Keep secrets server-side. Provide .env.example with placeholders only.

Do not assume Instagram URL downloading is reliable. URL ingestion is a best-effort adapter with a first-class direct-upload fallback. Do not ask users for passwords or cookies and do not bypass access controls. Any source unavailable to the service must return an actionable error and invite the user to upload a file they are authorised to process.

For every AI-generated finding, preserve the exact transcript/frame evidence and timestamp. Separate direct observations from inference and unverified claims. Never invent tool names, product features, URLs, prices, performance figures or speaker statements. Generate a build prompt only from validated findings, with unresolved questions clearly listed.

Before coding, output a short repository integration plan and list files to be created/modified. Then implement the vertical slice, tests, docs and deployment configuration. Run all available checks. Fix failures and rerun. Provide a final engineering report with changed files, commands run, test results, security notes, setup instructions, deployment steps, known limitations and honest category scores. Do not merge to main, change production configuration, alter existing affiliate/payment logic or deploy without explicit approval.

## Source media needed for exact Reel replication

The original Reel URL may be inaccessible to automated retrieval because Instagram can require login or rate-limit requests. The product must support direct upload. To identify and reproduce the presenter's three tools accurately, the owner must provide the Reel video file or a screen recording with audible speech. Until then, implement the general Reel Intelligence platform only and leave the three tool-specific modules as pending discovery.
