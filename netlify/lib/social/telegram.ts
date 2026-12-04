import type { FetchLike, InboxItem, PublishResult, SocialConnector } from './types.ts'

/**
 * Telegram connector — official Bot API.
 * Docs: https://core.telegram.org/bots/api#sendmessage
 *       https://core.telegram.org/bots/api#getupdates
 * Setup: create a bot with @BotFather and make it admin of the channel. To receive
 * comments, link a discussion group to the channel, add the bot there and turn its
 * privacy mode off (/setprivacy). getUpdates does not work while a webhook is set.
 */
interface TgMessage {
  message_id: number
  date: number
  text?: string
  chat: { id: number }
  from?: { is_bot?: boolean; username?: string; first_name?: string }
}

export function telegramConnector(opts: { botToken: string; chatId: string; fetchImpl?: FetchLike }): SocialConnector {
  const doFetch: FetchLike = opts.fetchImpl ?? fetch

  async function call<T>(method: string, body: Record<string, unknown>): Promise<T> {
    const res = await doFetch(`https://api.telegram.org/bot${opts.botToken}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string }
    // Never include the bot token in errors.
    if (!data.ok) throw new Error(`telegram_${method}_failed: ${data.description ?? res.status}`)
    return data.result as T
  }

  const toResult = (m: TgMessage): PublishResult => ({
    remoteId: `${m.chat.id}:${m.message_id}`,
    remoteRef: { chat_id: m.chat.id, message_id: m.message_id },
  })

  return {
    platform: 'telegram',
    maxLength: 4096,
    async publish(text) {
      return toResult(await call<TgMessage>('sendMessage', { chat_id: opts.chatId, text }))
    },
    async fetchInbox(cursor) {
      const updates = await call<{ update_id: number; message?: TgMessage }[]>('getUpdates', {
        offset: cursor ? Number(cursor) : undefined,
        timeout: 0,
      })
      const items: InboxItem[] = []
      let next = cursor
      for (const u of updates) {
        next = String(u.update_id + 1)
        const m = u.message
        if (!m?.text || m.from?.is_bot) continue
        items.push({
          ...toResult(m),
          author: m.from?.username ?? m.from?.first_name ?? 'unknown',
          text: m.text,
          receivedAt: new Date(m.date * 1000).toISOString(),
        })
      }
      return { items, cursor: next }
    },
    async reply(target, text) {
      const m = await call<TgMessage>('sendMessage', {
        chat_id: target.remoteRef.chat_id,
        text,
        reply_parameters: { message_id: target.remoteRef.message_id },
      })
      return toResult(m)
    },
  }
}
