import { describe, expect, it, vi } from "vitest";
import { handleTelegramStarsUpdate } from "./stars";
import type { TelegramStarsStore } from "./stars-store";

const baseOrder = {
  id: "order-uuid", invoice_payload: "invoice-uuid", created_from_update_id: 11,
  product_code: "book-alpha", telegram_user_id: 12345, telegram_chat_id: 12345,
  amount_stars: 25, currency: "XTR" as const, status: "pending" as const,
  expires_at: new Date(Date.now() + 60_000).toISOString(),
};
const product = {
  product_code: "book-alpha", title: "Secure Supplies Manual", description: "Digital manual",
  amount_stars: 25, storage_bucket: "telegram-digital-products",
  storage_path: "books/manual.pdf", file_name: "manual.pdf",
};
type MockFetch = typeof fetch & { mock: { calls: Array<[RequestInfo | URL, RequestInit?]> } };

function fakeStore(overrides: Partial<TelegramStarsStore> = {}): TelegramStarsStore {
  return {
    createOrder: vi.fn(async () => ({ order: { ...baseOrder }, product })),
    findOrder: vi.fn(async () => ({ ...baseOrder })),
    markPreCheckout: vi.fn(async () => undefined),
    recordWebhookEvent: vi.fn(async () => "new" as const),
    markWebhookEvent: vi.fn(async () => undefined),
    finalizePayment: vi.fn(async () => ({ status: "paid" as const, order_id: "order-uuid" })),
    getDelivery: vi.fn(async () => ({
      status: "pending" as const, signedUrl: "https://storage.example/signed/manual.pdf", fileName: "manual.pdf",
    })),
    markDelivered: vi.fn(async () => undefined),
    ...overrides,
  };
}
function telegramFetch(): MockFetch {
  const mocked = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
    new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { status: 200 })
  );
  return mocked as unknown as MockFetch;
}

describe("Telegram Stars checkout handler", () => {
  it("creates XTR invoices without a provider token", async () => {
    const store = fakeStore();
    const fetchImpl = telegramFetch();
    const response = await handleTelegramStarsUpdate({
      update_id: 11,
      message: { text: "/buy book-alpha", chat: { id: 12345, type: "private" }, from: { id: 12345, is_bot: false } },
    }, { env: { TELEGRAM_BOT_TOKEN: "test-token", TELEGRAM_STARS_ENABLED: "true" }, fetchImpl, store });
    expect(response?.status).toBe(200);
    const sent = JSON.parse(String(fetchImpl.mock.calls[0][1]?.body));
    expect(sent.currency).toBe("XTR");
    expect(sent.prices[0].amount).toBe(25);
    expect(sent.provider_token).toBeUndefined();
    expect(store.createOrder).toHaveBeenCalledTimes(1);
  });

  it("keeps checkout closed by default", async () => {
    const fetchImpl = telegramFetch();
    const response = await handleTelegramStarsUpdate({
      update_id: 12,
      message: { text: "/buy book-alpha", chat: { id: 12345, type: "private" }, from: { id: 12345, is_bot: false } },
    }, { env: { TELEGRAM_BOT_TOKEN: "test-token" }, fetchImpl, store: fakeStore() });
    expect(response?.status).toBe(200);
    expect(JSON.parse(String(fetchImpl.mock.calls[0][1]?.body)).text).toContain("not open");
  });

  it("does not instantiate the database store for unrelated commands", async () => {
    const response = await handleTelegramStarsUpdate({
      update_id: 13,
      message: { text: "/start", chat: { id: 12345, type: "private" }, from: { id: 12345, is_bot: false } },
    }, { env: { TELEGRAM_BOT_TOKEN: "test-token" }, fetchImpl: telegramFetch() });
    expect(response?.status).toBe(200);
  });

  it("rejects a pre-checkout amount mismatch", async () => {
    const store = fakeStore();
    const fetchImpl = telegramFetch();
    await handleTelegramStarsUpdate({
      update_id: 14,
      pre_checkout_query: {
        id: "pre-checkout-1", from: { id: 12345 }, currency: "XTR",
        total_amount: 999, invoice_payload: "invoice-uuid",
      },
    }, { env: { TELEGRAM_BOT_TOKEN: "test-token", TELEGRAM_STARS_ENABLED: "true" }, fetchImpl, store });
    const answer = JSON.parse(String(fetchImpl.mock.calls[0][1]?.body));
    expect(answer.ok).toBe(false);
    expect(store.markPreCheckout).not.toHaveBeenCalled();
  });

  it("approves a matching pre-checkout and persists the state", async () => {
    const store = fakeStore();
    const fetchImpl = telegramFetch();
    await handleTelegramStarsUpdate({
      update_id: 15,
      pre_checkout_query: {
        id: "pre-checkout-2", from: { id: 12345 }, currency: "XTR",
        total_amount: 25, invoice_payload: "invoice-uuid",
      },
    }, { env: { TELEGRAM_BOT_TOKEN: "test-token", TELEGRAM_STARS_ENABLED: "true" }, fetchImpl, store });
    const answer = JSON.parse(String(fetchImpl.mock.calls[0][1]?.body));
    expect(answer.ok).toBe(true);
    expect(store.markPreCheckout).toHaveBeenCalledWith("order-uuid");
  });

  it("records chat identity and delivers only after successful_payment", async () => {
    const store = fakeStore();
    const fetchImpl = telegramFetch();
    const response = await handleTelegramStarsUpdate({
      update_id: 16,
      message: {
        chat: { id: 12345, type: "private" }, from: { id: 12345, is_bot: false },
        successful_payment: {
          currency: "XTR", total_amount: 25, invoice_payload: "invoice-uuid",
          telegram_payment_charge_id: "charge-1",
        },
      },
    }, { env: { TELEGRAM_BOT_TOKEN: "test-token" }, fetchImpl, store });
    expect(response?.status).toBe(200);
    expect(store.finalizePayment).toHaveBeenCalledWith(expect.objectContaining({
      telegramUserId: 12345, telegramChatId: 12345,
    }));
    expect(store.markDelivered).toHaveBeenCalledWith("order-uuid");
    expect(fetchImpl.mock.calls).toHaveLength(1);
    const delivery = JSON.parse(String(fetchImpl.mock.calls[0][1]?.body));
    expect(delivery.text).toContain("signed/manual.pdf");
  });

  it("quarantines an update ID reused with different content", async () => {
    const store = fakeStore({ recordWebhookEvent: vi.fn(async () => "quarantined" as const) });
    const response = await handleTelegramStarsUpdate({
      update_id: 17,
      message: {
        chat: { id: 12345, type: "private" }, from: { id: 12345, is_bot: false },
        successful_payment: {
          currency: "XTR", total_amount: 25, invoice_payload: "invoice-uuid",
          telegram_payment_charge_id: "charge-2",
        },
      },
    }, { env: { TELEGRAM_BOT_TOKEN: "test-token" }, fetchImpl: telegramFetch(), store });
    expect(response?.status).toBe(200);
    expect(store.markWebhookEvent).toHaveBeenCalledWith(17, "quarantined", "update_id_payload_conflict");
  });

  it("does not send a second delivery after entitlement is delivered", async () => {
    const store = fakeStore({ getDelivery: vi.fn(async () => ({ status: "delivered" as const })) });
    const fetchImpl = telegramFetch();
    await handleTelegramStarsUpdate({
      update_id: 18,
      message: {
        chat: { id: 12345, type: "private" }, from: { id: 12345, is_bot: false },
        successful_payment: {
          currency: "XTR", total_amount: 25, invoice_payload: "invoice-uuid",
          telegram_payment_charge_id: "charge-3",
        },
      },
    }, { env: { TELEGRAM_BOT_TOKEN: "test-token" }, fetchImpl, store });
    expect(fetchImpl.mock.calls).toHaveLength(0);
  });
});
