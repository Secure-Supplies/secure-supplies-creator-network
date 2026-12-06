# SOCIAL_INBOX — direct connectors + unified inbox

Part of the Agentic Growth Network. Works alongside the Ayrshare route in
`publish-social` (see SOCIAL_PUBLISHING.md). It adds:

- **Direct publishing** to platforms whose official APIs are supported: Bluesky and Telegram.
- **One unified inbox**: replies, mentions and discussion-group messages are pulled into `social_inbox`.
- **Human approval for staff-authored outbound replies.** An AI agent may draft; a signed-in staff member approves and sends.
- **Optional narrow auto-acknowledgements** through `scheduled-social-auto-reply`. These use fixed, non-binding templates only and are disabled by default.

## Auto-reply safety boundary

The scheduled worker is inert unless both `SOCIAL_AUTOREPLY_ENABLED=true` and an explicit
`SOCIAL_AUTOREPLY_PLATFORMS` allowlist are set. Supported values are `bluesky` and
`telegram`. No platform is enabled by default.

Only two message classes can receive an automated acknowledgement:
- agent-network join / registration questions; and
- general fuel, DEF, gas or industrial-supply enquiries.

Messages mentioning prices, quotes, RFQs, purchase orders, contracts, invoices, payments,
refunds, disputes, bank or wallet details, delivery status, complaints, legal matters,
accounts, passwords, tokens or credentials are left for staff. The worker never generates
prices, offers, delivery promises, contract terms, account access or financial instructions.
It sends fixed copy only. A sender receives at most one automated reply per platform in a
rolling 24-hour window. Each send is recorded in `audit_logs`; an ambiguous send failure
is held as a draft for staff review and is not automatically retried.

The worker polls the configured official connectors every five minutes after deployment.
It uses the existing `social_inbox` and `social_sync_state` tables; it creates no second
inbox or customer identity store.

## Functions (all server-side)

| Function | Purpose |
|---|---|
| `/api/social-inbox-sync` | Staff-only, read-only platform sync |
| `/api/social-inbox-reply` | Staff draft, send with `humanApproved: true`, or dismiss |
| `scheduled-social-auto-reply` | Optional fixed-template acknowledgements, feature-flagged off by default |

Identity for staff actions comes from the verified Supabase token, never the request body.
Every automated send/failure is written to `audit_logs`.

## Environment variables

`BLUESKY_HANDLE`, `BLUESKY_APP_PASSWORD`, `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`
remain server-side only.

Auto-reply controls:
- `SOCIAL_AUTOREPLY_ENABLED=false` by default.
- `SOCIAL_AUTOREPLY_PLATFORMS=` empty by default; explicitly allowlist `bluesky`, `telegram`, or both.

## Tests

`netlify/lib/social/social.test.ts` tests official connector behaviour.
`netlify/lib/social/auto-reply.test.ts` tests fixed-template classification and staff-only exclusions.
