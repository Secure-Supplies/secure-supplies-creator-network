import { randomUUID } from "node:crypto";
import { serviceClient } from "../supabase";

export type TelegramStarsProduct = {
  product_code: string; title: string; description: string; amount_stars: number;
  storage_bucket: string; storage_path: string; file_name: string;
};
export type TelegramStarsOrder = {
  id: string; invoice_payload: string; created_from_update_id: number; product_code: string;
  telegram_user_id: number | string; telegram_chat_id: number | string; amount_stars: number;
  currency: "XTR"; status: "pending" | "pre_checkout" | "paid" | "refunded" | "expired" | "cancelled";
  expires_at: string;
};
export type FinalizePaymentResult = { status: string; order_id?: string; product_code?: string };

export interface TelegramStarsStore {
  createOrder(input: { updateId: number; productCode: string; telegramUserId: number; telegramChatId: number }):
    Promise<{ order: TelegramStarsOrder; product: TelegramStarsProduct } | null>;
  findOrder(invoicePayload: string): Promise<TelegramStarsOrder | null>;
  markPreCheckout(orderId: string): Promise<void>;
  recordWebhookEvent(input: { updateId: number; eventType: string; payloadSha256: string }):
    Promise<"new" | "retry" | "processed" | "quarantined">;
  markWebhookEvent(updateId: number, status: "processed" | "quarantined" | "failed", errorCode?: string): Promise<void>;
  finalizePayment(input: { updateId: number; invoicePayload: string; telegramUserId: number;
    telegramChatId: number; currency: string; amountStars: number; telegramChargeId: string;
    providerChargeId?: string }): Promise<FinalizePaymentResult>;
  getDelivery(orderId: string): Promise<
    { status: "pending"; signedUrl: string; fileName: string } | { status: "delivered" } | null
  >;
  markDelivered(orderId: string): Promise<void>;
}

export function createTelegramStarsStore(): TelegramStarsStore {
  const db = serviceClient();
  return {
    async createOrder(input) {
      const existingResult = await db.from("telegram_stars_orders")
        .select("*").eq("created_from_update_id", input.updateId).maybeSingle();
      if (existingResult.error) throw existingResult.error;
      if (existingResult.data) {
        const existingOrder = existingResult.data as TelegramStarsOrder;
        const existingProduct = await db.from("telegram_stars_products")
          .select("product_code,title,description,amount_stars,storage_bucket,storage_path,file_name")
          .eq("product_code", existingOrder.product_code).maybeSingle();
        if (existingProduct.error) throw existingProduct.error;
        if (!existingProduct.data) throw new Error("telegram_stars_order_product_missing");
        return { order: existingOrder, product: existingProduct.data as TelegramStarsProduct };
      }

      const productResult = await db.from("telegram_stars_products")
        .select("product_code,title,description,amount_stars,storage_bucket,storage_path,file_name")
        .eq("product_code", input.productCode).eq("is_active", true).maybeSingle();
      if (productResult.error) throw productResult.error;
      if (!productResult.data) return null;
      const product = productResult.data as TelegramStarsProduct;

      const inserted = await db.from("telegram_stars_orders").insert({
        invoice_payload: randomUUID(),
        created_from_update_id: input.updateId,
        product_code: product.product_code,
        telegram_user_id: input.telegramUserId,
        telegram_chat_id: input.telegramChatId,
        amount_stars: product.amount_stars,
        currency: "XTR",
        status: "pending",
        expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      }).select("*").single();

      if (inserted.error?.code === "23505") {
        const retry = await db.from("telegram_stars_orders")
          .select("*").eq("created_from_update_id", input.updateId).single();
        if (retry.error) throw retry.error;
        return { order: retry.data as TelegramStarsOrder, product };
      }
      if (inserted.error) throw inserted.error;
      return { order: inserted.data as TelegramStarsOrder, product };
    },

    async findOrder(invoicePayload) {
      const result = await db.from("telegram_stars_orders")
        .select("*").eq("invoice_payload", invoicePayload).maybeSingle();
      if (result.error) throw result.error;
      return (result.data as TelegramStarsOrder | null) ?? null;
    },

    async markPreCheckout(orderId) {
      const result = await db.from("telegram_stars_orders")
        .update({ status: "pre_checkout", updated_at: new Date().toISOString() })
        .eq("id", orderId).in("status", ["pending", "pre_checkout"]);
      if (result.error) throw result.error;
    },

    async recordWebhookEvent(input) {
      const inserted = await db.from("telegram_stars_webhook_events").insert({
        update_id: input.updateId, event_type: input.eventType,
        payload_sha256: input.payloadSha256, signature_verified: true, status: "received",
      });
      if (!inserted.error) return "new";
      if (inserted.error.code !== "23505") throw inserted.error;
      const existing = await db.from("telegram_stars_webhook_events")
        .select("payload_sha256,status").eq("update_id", input.updateId).single();
      if (existing.error) throw existing.error;
      if (existing.data.payload_sha256 !== input.payloadSha256) return "quarantined";
      if (existing.data.status === "processed") return "processed";
      if (existing.data.status === "quarantined") return "quarantined";
      return "retry";
    },

    async markWebhookEvent(updateId, status, errorCode) {
      const result = await db.from("telegram_stars_webhook_events").update({
        status, error_code: errorCode ?? null,
        processed_at: status === "processed" ? new Date().toISOString() : null,
      }).eq("update_id", updateId);
      if (result.error) throw result.error;
    },

    async finalizePayment(input) {
      const result = await db.rpc("finalize_telegram_stars_payment", {
        p_update_id: input.updateId, p_invoice_payload: input.invoicePayload,
        p_telegram_user_id: input.telegramUserId, p_telegram_chat_id: input.telegramChatId,
        p_currency: input.currency, p_amount_stars: input.amountStars,
        p_telegram_payment_charge_id: input.telegramChargeId,
        p_provider_payment_charge_id: input.providerChargeId ?? null,
      });
      if (result.error) throw result.error;
      return result.data as FinalizePaymentResult;
    },

    async getDelivery(orderId) {
      const result = await db.from("telegram_stars_entitlements")
        .select("delivery_status,storage_bucket,storage_path,file_name")
        .eq("order_id", orderId).single();
      if (result.error) throw result.error;
      if (result.data.delivery_status === "delivered") return { status: "delivered" };
      const signed = await db.storage.from(result.data.storage_bucket)
        .createSignedUrl(result.data.storage_path, 10 * 60);
      if (signed.error || !signed.data?.signedUrl) throw signed.error ?? new Error("signed_url_unavailable");
      return { status: "pending", signedUrl: signed.data.signedUrl, fileName: result.data.file_name };
    },

    async markDelivered(orderId) {
      const result = await db.from("telegram_stars_entitlements").update({
        delivery_status: "delivered", delivered_at: new Date().toISOString(),
        last_error_code: null, delivery_attempts: 1,
      }).eq("order_id", orderId).neq("delivery_status", "delivered");
      if (result.error) throw result.error;
    },
  };
}
