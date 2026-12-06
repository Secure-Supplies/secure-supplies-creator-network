# Creator Network production deployment

**Target site:** https://delicate-tarsier-7e742c.netlify.app/  
**Netlify site ID:** `489a405f-8c05-4487-aa5b-fd2346355486`  
**Repository:** `Secure-Supplies/secure-supplies-creator-network`  
**Workflow:** `.github/workflows/netlify-production-deploy.yml`

This deployment path is deliberately manual. It does not run on pushes or pull requests, and it cannot deploy unless the operator explicitly selects `YES`.

## One-time setup

1. In Netlify, open your account settings and create a Personal Access Token. Use a token with the minimum deployment permissions Netlify offers for this account/site.
2. In GitHub, open this repository → **Settings** → **Secrets and variables** → **Actions**.
3. Select **New repository secret**.
4. Name it exactly `NETLIFY_AUTH_TOKEN`.
5. Paste the token directly into GitHub's secret field and save it. Do not paste the token into ChatGPT, a GitHub issue, source code or a commit.

The site ID is already set in the workflow; it is not a secret.

## Run a production deployment

1. Open the repository's **Actions** tab.
2. Select **Creator Network production deploy**.
3. Select **Run workflow** on the `main` branch.
4. Select `YES` for `confirm_production_deploy`.
5. Start the workflow.

The workflow:
- checks out `main`;
- uses Node.js 22.13.0+;
- runs `npm ci`;
- runs the complete `npm run verify` suite (typecheck, lint, tests and build);
- deploys `dist` and `netlify/functions` to the existing Creator Network site only.

It does not deploy `securesupplies.us`, the main fuel site, or `login.securesupplies.us`.

## Post-deploy verification

After the workflow completes:
- Confirm the Netlify production deploy is Published and references the expected Git commit.
- Check the Creator Network homepage and health endpoint.
- Check the Patreon campaign discovery/member sync job logs; do not expose token values or member PII.
- Confirm social auto-reply remains disabled until its separate enable flag is explicitly configured.
- Confirm Telegram and Stripe functions remain gated by their missing credentials and approval checks.
- Confirm no commission or payout action has been initiated.

## Current release gates

- Supabase migration 0007 is merged in source but not applied to production; the live Auth profile table still needs controlled migration and role mapping.
- Patreon tier-to-offer mapping remains absent. The webhook handler therefore fails closed for conversion attribution until verified tier IDs are mapped to approved existing offer IDs.
- Historical Patreon event payloads contain known PII. New source code sanitizes future events, but the existing 328 affected rows have not been redacted; see the private Master Index PII remediation review.
- The Creator Network has a production deployment, but it is not yet cleared for external onboarding, commission processing or payouts.

**Never bypass the manual YES gate or add a token to source control.**
