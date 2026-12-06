import { blueskyConnector } from './bluesky.ts'
import { telegramConnector } from './telegram.ts'
import type { DirectPlatform, FetchLike, SocialConnector } from './types.ts'

/** Builds only the connectors whose credentials are present. Secrets stay server-side. */
export function buildConnectors(
  envVars: Record<string, string | undefined>,
  fetchImpl?: FetchLike,
): Partial<Record<DirectPlatform, SocialConnector>> {
  const out: Partial<Record<DirectPlatform, SocialConnector>> = {}
  if (envVars.BLUESKY_HANDLE && envVars.BLUESKY_APP_PASSWORD) {
    out.bluesky = blueskyConnector({
      handle: envVars.BLUESKY_HANDLE,
      appPassword: envVars.BLUESKY_APP_PASSWORD,
      fetchImpl,
    })
  }
  if (envVars.TELEGRAM_BOT_TOKEN && envVars.TELEGRAM_CHAT_ID) {
    out.telegram = telegramConnector({
      botToken: envVars.TELEGRAM_BOT_TOKEN,
      chatId: envVars.TELEGRAM_CHAT_ID,
      fetchImpl,
    })
  }
  return out
}

export const DIRECT_PLATFORMS = ['bluesky', 'telegram'] as const
