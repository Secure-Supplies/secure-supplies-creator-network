# Architecture audit: secure-supplies-creator-network (Claude, 4 Dec 2026)

Scope: this repo only, at commit `e3978b3`. It is public, so it was read anonymously. GitHub was not linked to Claude, so private repos and other org repos were not seen.

## Stack (from package.json, netlify.toml, tsconfig*)
- Front end: React 19 + Vite 8 + Tailwind 4 + React Router 7 + TanStack Query (`src/`)
- Back end: Netlify Functions in TypeScript (`netlify/functions/`), bundled with esbuild; `/api/*` → functions
- Database/auth: Supabase (Postgres + RLS); migrations in `supabase/migrations/`; roles enum `app_role`
- Validation: zod. Tests: Vitest (38 unit tests per docs/TESTING.md) + Playwright smoke. Gate: `npm run verify`
- Demo mode: `DEMO_MODE` defaults to true, and functions return honest "not configured" responses

## Existing capabilities relevant to the Growth Network
| Capability | Where |
|---|---|
| Social publishing via Ayrshare, creator approval required | `netlify/functions/publish-social.ts`, docs/SOCIAL_PUBLISHING.md |
| Social metrics import | `capture-social-metrics.ts`, `social_metric_snapshots` |
| Referral links, click tracking, attribution | `track-click.ts`, `resolve-referral.ts`, `src/lib/attribution.ts` |
| Commission engine, reversals, payouts | `src/lib/commission/*`, `calculate-commission.ts`, `create-payout-batch.ts` |
| Patreon OAuth, webhooks, member sync | `patreon-*.ts` |
| Content submissions + review | `create-content-submission.ts`, `approve-content-submission.ts` |
| Fraud evaluation, compliance flags | `fraud-evaluate.ts`, `src/lib/compliance.ts` |
| Immutable audit log | `audit_logs` table, `auditLog()` in `netlify/lib/supabase.ts` |
| Agent-readable directory | `agent-directory/`, `llms.txt`, `agents.md` |

## Gaps found
1. **No inbound side.** Replies/comments were never collected → added `social_inbox` (this PR).
2. **No free direct connectors.** Everything needed a paid Ayrshare key → added Bluesky + Telegram (this PR).
3. **Pre-existing security gap:** staff functions such as `approve-content-submission.ts` take `reviewerId` from the request body and do not verify the caller's token. Anyone who can reach the endpoint could act as a reviewer once DEMO_MODE=false. The new functions use `netlify/lib/staffAuth.ts` (verified token + role). **Recommend a follow-up PR applying `requireStaff` to all staff functions.** (Not changed here, to keep this PR small.)
4. `docs/DEPLOY_NETLIFY.md` refers to `.env.example`, but no such file is in the repo.
5. A related repo, `Secure-Supplies/securesupplies-agent-network` (different org spelling), is referenced in START-HERE.md. Not audited.
