# SOCIAL_INBOX — direct connectors + unified inbox

Part of the Agentic Growth Network (step 1). Works alongside the Ayrshare route in
`publish-social` (see SOCIAL_PUBLISHING.md). It adds:

- **Direct publishing** to platforms whose official APIs are free and open: **Bluesky** and **Telegram**.
- **One unified inbox**: replies, mentions and discussion-group messages are pulled into `social_inbox`.
- **Human approval on everything outbound.** An AI agent may draft, but a signed-in staff member sends.

## Why (lesson from Mass Planner / Jarvee)
Mass Planner (2014–2017), later Jarvee (closed 2022), logged in as the user and automated
the websites: auto-comment, auto-follow, auto-join groups. That led to bans and a cease-and-desist
letter from Instagram. This module keeps the useful part (post everywhere, answer every reply in one place)
and uses only official APIs and revocable credentials. There is no auto-engagement of any kind.

## Functions (all `POST`, all need `Authorization: Bearer <Supabase access token>` of a staff profile)
| Function | Body | Notes |
|---|---|---|
| `/api/publish-direct` | `{ platform: 'bluesky'\|'telegram', text, humanApproved: true, draftedBy? }` | Without config / in demo mode → MVP manual-posting instructions. Rate limit 10/min per staff member. |
| `/api/social-inbox-sync` | `{ platform }` | Read-only towards the platform; duplicates ignored. |
| `/api/social-inbox-reply` | `{ action: 'draft', inboxId, text, draftedBy? }` | Saves a proposed reply; sends nothing. |
| | `{ action: 'send', inboxId, humanApproved: true }` | Atomically claims the item (no double sends), replies threaded, records approver. |
| | `{ action: 'dismiss', inboxId }` | |

Identity comes from the verified Supabase token (`netlify/lib/staffAuth.ts`), never from the request body.
Every action is written to `audit_logs`.

## Database
`supabase/migrations/0004_social_inbox.sql` adds `social_posts`, `social_inbox` and `social_sync_state`.
RLS is on. Staff can read. Only server functions (service role) can write.

## Environment variables (server-side only, never `VITE_`)
```
BLUESKY_HANDLE=yourname.bsky.social
BLUESKY_APP_PASSWORD=          # Bluesky → Settings → Privacy and security → App passwords
TELEGRAM_BOT_TOKEN=            # from @BotFather
TELEGRAM_CHAT_ID=@yourchannel  # e.g. @AIAgentAffiliates; bot must be admin
```
Telegram comments: link a discussion group to the channel, add the bot there, and turn its privacy mode off
with `/setprivacy`. `getUpdates` does not work while a webhook is set on the bot.

## Adding a platform
Implement `SocialConnector` (`netlify/lib/social/types.ts`): `platform`, `maxLength`, `publish`,
`fetchInbox`, `reply`. Register it in `connectors.ts`, extend the platform check constraint in a new migration,
and add mocked-fetch tests like `social.test.ts`. Suggested next: Mastodon, then YouTube comments, then Meta
(Facebook Pages/Instagram need app review), then LinkedIn (approval needed), then X (paid tier).

## Tests
`netlify/lib/social/social.test.ts` has 8 tests with mocked platform APIs: login + publish, inbox filtering, reply threading,
token-expiry re-login, error surfacing, no token leakage in errors, Telegram cursor, connector selection.
