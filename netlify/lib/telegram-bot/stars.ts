import { createHash } from "node:crypto";
import { createTelegramStarsStore, type TelegramStarsStore } from "./stars-store";

type TelegramStarsEnv = Record<string, string | undefined>;
type TelegramMessage = {
  text?: string;
  chat?: { id?: number | string; type?: string };
  from?: { id?: number | string; is_bot?: boolean };
  successful_payment?: {
    currency?: string; total_amount?: number; invoice_payload?: string;
    telegram_payment_charge_id?: string; provider_payment_charge_id?: string;
  };
};
type TelegramUpdate = {
  update_id?: number;
  message?: TelegramMessage;
  pre_checkout_query?: {
    id?: string; from?: { id?: number | string }; currency?: string;
    total_amount?: number; invoice_payload?: string;
  };
};
type Dependencies = { env?: TelegramStarsEnv; fetchImpl?: typeof fetch; store?: TelegramStarsStore };

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { "content-type": "application/json; charset=utf-8" },
  });
}
function hashUpdate(update: unknown): string {
  return createHash("sha256").update(JSON.stringify(update)).digest("hex");
}
async function callTelegram(token: string, method: string, payload: Record<string, unknown>,
  fetchImpl: typeof fetch): Promise<Record<string, unknown>> {
  const response = await fetchImpl("https://api.telegram.org/bot" + token + "/" + method, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload),
  });
  const result = (await response.json()) as Record<string, unknown>;
  if (!response.ok || result.ok !== true) throw new Error("TELEGRAM_" + method.toUpperCase() + "_FAILED");
  return result;
}
function isPrivateHumanMessage(message: TelegramMessage | undefined): boolean {
  return Boolean(message?.chat?.type === "private" && message.chat.id !== undefined &&
    message.from?.id !== undefined && message.from.is_bot !== true);
}

export async function handleTelegramStarsUpdate(input: unknown, dependencies: Dependencies = {}):
  Promise<Response | null> {
  const update = input as TelegramUpdate;
  const env = dependencies.env ?? process.env;
  const fetchImpl = dependencies.fetchImpl ?? fetch;
  const token = env.TELEGRAM_BOT_TOKEN;
  const starsEnabled = env.TELEGRAM_STARS_ENABLED === "true";
  const getStore = (): TelegramStarsStore | undefined =>
    dependencies.store ?? (token ? createTelegramStarsStore() : undefined);

  if (update?.pre_checkout_query) {
    const query = update.pre_checkout_query;
    const updateId = update.update_id;
    const store = getStore();
    if (!token || !store || typeof updateId !== "number" || !query.id) {
      return json({ ok: false, error: "stars_checkout_unavailable" }, 503);
    }
    const eventStatus = await store.recordWebhookEvent({
      updateId, eventType: "pre_checkout_query", payloadSha256: hashUpdate(update),
    });
    let accepted = false;
    let reason = "This checkout is not available. Please start a new order.";
    if (starsEnabled && query.invoice_payload && query.from?.id !== undefined) {
      const order = await store.findOrder(query.invoice_payload);
      if (order) {
        const valid = String(order.telegram_user_id) === String(query.from.id) &&
          order.currency === "XTR" && query.currency === "XTR" &&
          order.amount_stars === query.total_amount &&
          (order.status === "pending" || order.status === "pre_checkout") &&
          new Date(order.expires_at).getTime() > Date.now();
        if (valid) {
          await store.markPreCheckout(order.id);
          accepted = true;
          reason = "";
        }
      }
    }
    if (eventStatus === "quarantined") {
      accepted = false;
      reason = "The checkout update could not be verified. Please contact payment support.";
    }
    await callTelegram(token, "answerPreCheckoutQuery", {
      pre_checkout_query_id: query.id, ok: accepted,
      ...(accepted ? {} : { error_message: reason }),
    }, fetchImpl);
    await store.markWebhookEvent(updateId, accepted ? "processed" : "quarantined",
      accepted ? undefined : "pre_checkout_rejected");
    return json({ ok: true, pre_checkout_accepted: accepted });
  }

  const message = update?.message;
  const payment = message?.successful_payment;
  if (payment) {
    const updateId = update.update_id;
    const store = getStore();
    if (!token || !store || typeof updateId !== "number" ||
        message?.chat?.id === undefined || message.from?.id === undefined ||
        !payment.invoice_payload || !payment.telegram_payment_charge_id ||
        typeof payment.total_amount !== "number" || !payment.currency) {
      return json({ ok: false, error: "successful_payment_incomplete" }, 500);
    }
    const eventStatus = await store.recordWebhookEvent({
      updateId, eventType: "successful_payment", payloadSha256: hashUpdate(update),
    });
    if (eventStatus === "quarantined") {
      await store.markWebhookEvent(updateId, "quarantined", "update_id_payload_conflict");
      return json({ ok: true, quarantined: true, reason: "update_id_payload_conflict" });
    }
    const finalized = await store.finalizePayment({
      updateId, invoicePayload: payment.invoice_payload,
      telegramUserId: Number(message.from.id), telegramChatId: Number(message.chat.id),
      currency: payment.currency, amountStars: payment.total_amount,
      telegramChargeId: payment.telegram_payment_charge_id,
      providerChargeId: payment.provider_payment_charge_id,
    });
    if (!finalized.order_id || !["paid", "duplicate"].includes(finalized.status)) {
      await store.markWebhookEvent(updateId, "quarantined", finalized.status || "payment_validation_failed");
      return json({ ok: true, quarantined: true, reason: finalized.status });
    }
    const delivery = await store.getDelivery(finalized.order_id);
    if (!delivery) {
      await store.markWebhookEvent(updateId, "failed", "entitlement_missing");
      return json({ ok: false, error: "entitlement_missing" }, 500);
    }
    if (delivery.status === "pending") {
      try {
        await callTelegram(token, "sendMessage", {
          chat_id: message.chat.id,
          text: "Payment confirmed. Your digital purchase is ready: " + delivery.signedUrl,
          disable_web_page_preview: true,
        }, fetchImpl);
        await store.markDelivered(finalized.order_id);
      } catch {
        await store.markWebhookEvent(updateId, "failed", "digital_delivery_failed");
        return json({ ok: false, error: "digital_delivery_failed" }, 500);
      }
    }
    await store.markWebhookEvent(updateId, "processed");
    return json({ ok: true, payment_recorded: true, delivered: delivery.status === "pending" });
  }

  const messageText = message?.text?.trim() ?? "";
  if (!isPrivateHumanMessage(message)) return null;
  const firstToken = messageText.split(/\s+/, 1)[0].split("@")[0].toLowerCase();

  if (firstToken === "/terms") {
    await callTelegram(token ?? "", "sendMessage", {
      chat_id: message!.chat!.id!,
      text: env.TELEGRAM_TERMS_URL
        ? "Secure Supplies terms: " + env.TELEGRAM_TERMS_URL
        : "The digital checkout terms page is not published yet. Purchases are not being accepted.",
      disable_web_page_preview: true,
    }, fetchImpl);
    return json({ ok: true, terms_reply: true });
  }
  if (firstToken === "/paysupport" || firstToken === "/support") {
    const supportEmail = env.TELEGRAM_PAY_SUPPORT_EMAIL || "procurement@securesupplies.us";
    await callTelegram(token ?? "", "sendMessage", {
      chat_id: message!.chat!.id!,
      text: "Payment support: " + supportEmail +
        ". Include your order details only. Never send passwords, card details or security codes.",
    }, fetchImpl);
    return json({ ok: true, support_reply: true });
  }
  if (firstToken === "/buy") {
    if (!starsEnabled) {
      await callTelegram(token ?? "", "sendMessage", {
        chat_id: message!.chat!.id!, text: "Secure Supplies digital checkout is not open yet.",
      }, fetchImpl);
      return json({ ok: true, checkout_disabled: true });
    }
    const productCode = messageText.split(/\s+/)[1]?.trim().toLowerCase();
    const updateId = update.update_id;
    const store = getStore();
    if (!productCode || !/^[a-z0-9][a-z0-9_-]{1,63}$/.test(productCode) ||
        typeof updateId !== "number" || !token || !store) {
      await callTelegram(token ?? "", "sendMessage", {
        chat_id: message!.chat!.id!, text: "Usage: /buy product-code",
      }, fetchImpl);
      return json({ ok: true, usage: true });
    }
    const created = await store.createOrder({
      updateId, productCode, telegramUserId: Number(message!.from!.id),
      telegramChatId: Number(message!.chat!.id),
    });
    if (!created) {
      await callTelegram(token, "sendMessage", {
        chat_id: message!.chat!.id!, text: "That digital product is not currently available.",
      }, fetchImpl);
      return json({ ok: true, product_unavailable: true });
    }
    await callTelegram(token, "sendInvoice", {
      chat_id: message!.chat!.id!,
      title: created.product.title,
      description: created.product.description,
      payload: created.order.invoice_payload,
      currency: "XTR",
      prices: [{ label: created.product.title, amount: created.order.amount_stars }],
    }, fetchImpl);
    return json({ ok: true, invoice_created: true });
  }
  if (firstToken === "/start") {
    await callTelegram(token ?? "", "sendMessage", {
      chat_id: message!.chat!.id!,
      text: "Welcome to Secure Supplies. Use /buy product-code when digital checkout is available. Use /terms or /paysupport for payment information.",
    }, fetchImpl);
    return json({ ok: true, start_reply: true });
  }
  return null;
}
