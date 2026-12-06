import type { FetchLike, InboxItem, PublishResult, SocialConnector } from './types'

/**
 * Telegram Bot API transport. Replies are plain text by default: no parse_mode
 * is supplied, so user-provided intake text cannot break delivery through
 * Markdown/HTML parse errors.
 */
interface TgMessage {
  message_id: number
  date: number
  text?: string
  chat: { id: number }
  from?: { is_bot?: boolean; username?: string; first_name?: string }
}

interface TgApiResponse<T> {
  ok?: boolean
  result?: T
  description?: string
  error_code?: number
}

export function telegramConnector(opts: {
  botToken: string
  chatId: string
  fetchImpl?: FetchLike
  timeoutMs?: number
}): SocialConnector {
  const doFetch: FetchLike = opts.fetchImpl ?? fetch
  const timeoutMs = Math.max(1000, Math.min(opts.timeoutMs ?? 10000, 30000))

  async function call<T>(method: string, body: Record<string, unknown>): Promise<T> {
    if (!opts.botToken || !/^\d+:[A-Za-z0-9_-]+$/.test(opts.botToken)) {
      throw new Error('telegram_not_configured')
    }
    let res: Response
    try {
      res = await doFetch(`https://api.telegram.org/bot${opts.botToken}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch {
      throw new Error(`telegram_${method}_network_error`)
    }

    // Telegram normally returns JSON, but proxies and upstream failures may not.
    const raw = await res.text().catch(() => '')
    let data: TgApiResponse<T> | null = null
    try { data = raw ? JSON.parse(raw) as TgApiResponse<T> : null } catch { /* handled below */ }
    if (!res.ok || !data || data.ok !== true || data.result === undefined) {
      const code = data?.error_code ?? res.status
      const reason = data?.description?.slice(0, 160) ?? 'non_json_or_empty_response'
      throw new Error(`telegram_${method}_failed_${code}:${reason}`)
    }
    return data.result
  }

  const toResult = (m: TgMessage): PublishResult => ({
    remoteId: `${m.chat.id}:${m.message_id}`,
    remoteRef: { chat_id: m.chat.id, message_id: m.message_id },
  })

  return {
    platform: 'telegram',
    maxLength: 4096,
    async publish(text: string) {
      // Intentionally omit parse_mode; Telegram treats content as plain text.
      return toResult(await call<TgMessage>('sendMessage', {
        chat_id: opts.chatId,
        text: text.slice(0, 4096),
        link_preview_options: { is_disabled: true },
      }))
    },
    async fetchInbox(cursor) {
      const updates = await call<Array<{ update_id: number; message?: TgMessage }>>('getUpdates', {
        offset: cursor ? Number(cursor) : undefined,
        timeout: 0,
        allowed_updates: ['message'],
      })
      const items: InboxItem[] = []
      let next = cursor
      for (const update of updates) {
        next = String(update.update_id + 1)
        const m = update.message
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
      const ref = target.remoteRef as { chat_id?: number; message_id?: number } | undefined
      if (!ref?.chat_id || !ref.message_id) throw new Error('telegram_reply_target_invalid')
      return toResult(await call<TgMessage>('sendMessage', {
        chat_id: ref.chat_id,
        text: text.slice(0, 4096),
        reply_parameters: { message_id: ref.message_id },
        link_preview_options: { is_disabled: true },
      }))
    },
  }
}
