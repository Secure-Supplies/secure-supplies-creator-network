import { timingSafeEqual } from "node:crypto";
import { telegramConnector } from "../lib/social/telegram";
import { routeTelegramUpdate } from "../lib/telegram-bot/router";
import { handleTelegramStarsUpdate } from "../lib/telegram-bot/stars";

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);

  const token = process.env.TELEGRAM_BOT_TOKEN;
  const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!token || !webhookSecret) {
    return json({ ok: false, error: "telegram_bot_not_configured" }, 503);
  }

  const suppliedSecret = req.headers.get("x-telegram-bot-api-secret-token") ?? "";
  if (!safeEqual(webhookSecret, suppliedSecret)) {
    return json({ ok: false, error: "unauthorised_webhook" }, 401);
  }

  let update: unknown;
  try {
    update = await req.json();
  } catch {
    return json({ ok: false, error: "invalid_json" }, 400);
  }

  try {
    const starsResponse = await handleTelegramStarsUpdate(update, { env: process.env });
    if (starsResponse) return starsResponse;

    const routed = await routeTelegramUpdate(update, process.env);
    if (!routed) return json({ ok: true, ignored: true });

    const connector = telegramConnector({ botToken: token, chatId: routed.chatId });
    await connector.publish(routed.text);
    return json({ ok: true, replied: true });
  } catch {
    return json({ ok: false, error: "telegram_handler_failed" }, 500);
  }
}
