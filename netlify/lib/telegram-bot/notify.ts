import { telegramConnector } from "../social/telegram";

type Env = Record<string, string | undefined>;

export interface TelegramAdminAlertResult {
  sent: boolean;
  reason?: "disabled" | "missing_configuration" | "destination_not_allowlisted" | "unsafe_message" | "delivery_failed";
  remoteId?: string;
}

function csvSet(value: string | undefined): Set<string> {
  return new Set((value ?? "").split(",").map((item) => item.trim()).filter(Boolean));
}

function hasSensitiveData(value: string): boolean {
  return (
    /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(value) ||
    /\+?\d[\d\s().-]{7,}\d/.test(value) ||
    /(?:gh[pousr]_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|\d{8,10}:[A-Za-z0-9_-]{25,})/.test(value) ||
    /\b(?:bank account|routing number|iban|swift|password|private key|api key|secret token)\b/i.test(value)
  );
}

/**
 * Send a non-sensitive operational alert to the allowlisted Telegram admin chat.
 * This is intended for server-side Netlify functions and agent/workflow adapters only.
 */
export async function sendTelegramAdminAlert(
  message: string,
  options: { env?: Env; fetchImpl?: typeof fetch } = {},
): Promise<TelegramAdminAlertResult> {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? fetch;
  if (env.TELEGRAM_COMMANDS_ENABLED !== "true") return { sent: false, reason: "disabled" };

  const token = env.TELEGRAM_BOT_TOKEN;
  const chatId = env.TELEGRAM_ADMIN_ALERT_CHAT_ID;
  if (!token || !chatId) return { sent: false, reason: "missing_configuration" };
  if (!csvSet(env.ALLOWED_ADMIN_CHAT_IDS).has(chatId)) {
    return { sent: false, reason: "destination_not_allowlisted" };
  }

  const text = message.trim();
  if (!text || text.length > 4096 || hasSensitiveData(text)) {
    return { sent: false, reason: "unsafe_message" };
  }

  try {
    const connector = telegramConnector({ botToken: token, chatId, fetchImpl });
    const result = await connector.publish(text);
    return { sent: true, remoteId: result.remoteId };
  } catch {
    return { sent: false, reason: "delivery_failed" };
  }
}
