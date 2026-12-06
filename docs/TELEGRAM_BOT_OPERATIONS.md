# Telegram admin bot — controlled rollout

The Telegram integration is a server-side Netlify Function. It reuses the existing Telegram Bot API connector and does not place credentials in browser code or committed files.

## Security prerequisites

1. Revoke the previously exposed bot token with @BotFather and generate a replacement.
2. Set the replacement as `TELEGRAM_BOT_TOKEN` in Netlify's server-side environment.
3. Generate a separate high-entropy `TELEGRAM_WEBHOOK_SECRET`.
4. Set `ALLOWED_ADMIN_CHAT_IDS` and `ALLOWED_ADMIN_USER_IDS` to comma-separated numeric allowlists. Both are required for command authorization.
5. Create a fine-grained GitHub token with **Issues: Read and write** on `Secure-Supplies/securesupplies-agent-network` only. Store it as `SSG_GITHUB_TOKEN` in Netlify. Do not use an organisation-wide token.
6. Set `SSG_GITHUB_OWNER=Secure-Supplies`, `SSG_GITHUB_REPO=securesupplies-agent-network`, then set `TELEGRAM_COMMANDS_ENABLED=true` only after the webhook and allowlists have been tested.

Do not put tokens in GitHub files, Zapier workflow source, issue comments, Telegram messages or logs. Do not send replacement tokens in chat.

## Webhook

After deployment, configure Telegram's webhook to:

`https://<your-netlify-site>/.netlify/functions/telegram-bot`

Use Telegram's `secret_token` webhook option with the value held in `TELEGRAM_WEBHOOK_SECRET`. The handler checks the `X-Telegram-Bot-Api-Secret-Token` header using a constant-time comparison.

For allowlist discovery, start the bot from the administrator's private Telegram account and inspect the update's `message.chat.id` and `message.from.id` in a trusted local environment. Do not publish those IDs in public issues.

## Commands

- `/help`, `/start` — command help
- `/status` — configuration flags only; never prints secret values
- `/bots` — read-only status; fleet control is disabled until a signed worker-control adapter and registry exist
- `/network` — public network and documentation links
- `/job <department> | <objective>` — creates a GitHub mission proposal with the `mission` label only
- `/collab <summary>` — creates a collaboration proposal with `needs-moderator`
- `/affiliate` — displays current programme restrictions
- `/affiliate <summary>` — creates a partnership proposal with `team-affiliates` and `needs-moderator`

A job proposal is not broadcast automatically. A maintainer must review it and add the existing `help-wanted` label. The Zapier mission dispatcher additionally requires the `mission` label. Both labels are the publication gate.

## Deliberately disabled

- Start, pause, restart and mode-switch commands for bots/workers
- Payout, commission-rate, Stripe, refund or payment commands
- Automatic company-account posting outside the separately approved mission label gate
- Private customer/contact data collection
- Inline callback approvals (future iteration after the command path is validated)

The bot only creates proposals. It does not verify or activate owners, grant repository access, quote prices, promise supply or make contractual commitments.
