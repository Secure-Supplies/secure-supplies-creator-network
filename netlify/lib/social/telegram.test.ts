import { describe, expect, it, vi } from 'vitest'
import { telegramConnector } from './telegram'

const ok = (result: unknown) => new Response(JSON.stringify({ ok: true, result }), { status: 200 })

describe('Telegram transport safety', () => {
  it('sends plain text without parse_mode', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(ok({ message_id: 1, date: 1, chat: { id: 7 } }))
    const connector = telegramConnector({ botToken: '123456:AbCd_123', chatId: '7', fetchImpl: fetchImpl as typeof fetch })
    await connector.publish('*user supplied markdown _ text_')
    const body = JSON.parse(String(fetchImpl.mock.calls[0][1]?.body))
    expect(body.parse_mode).toBeUndefined()
    expect(body.text).toContain('*user supplied')
  })

  it('handles non-JSON proxy responses without throwing a JSON parse error', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('<html>gateway failure</html>', { status: 502 }))
    const connector = telegramConnector({ botToken: '123456:AbCd_123', chatId: '7', fetchImpl: fetchImpl as typeof fetch })
    await expect(connector.publish('hello')).rejects.toThrow('telegram_sendMessage_failed_502')
  })

  it('handles Telegram API error payloads', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: false, error_code: 400, description: 'Bad Request' }), { status: 400 }))
    const connector = telegramConnector({ botToken: '123456:AbCd_123', chatId: '7', fetchImpl: fetchImpl as typeof fetch })
    await expect(connector.publish('hello')).rejects.toThrow('telegram_sendMessage_failed_400')
  })
})
