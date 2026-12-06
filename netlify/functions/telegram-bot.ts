import { timingSafeEqual } from "node:crypto";
import { routeTelegramUpdate } from "../lib/telegram-bot/router";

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
  if (!token || !webhookSecret || process.env.TELEGRAM_COMMANDS_ENABLED !== "true") {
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
    const routed = await routeTelegramUpdate(update, process.env);
    if (!routed) return json({ ok: true, ignored: true });

    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: routed.chatId, text: routed.text, disable_web_page_preview: true }),
    });
    if (!response.ok) return json({ ok: false, error: "telegram_delivery_failed" }, 502);
    return json({ ok: true, replied: true });
  } catch {
    return json({ ok: false, error: "telegram_handler_failed" }, 500);
  }
}
