import { describe, expect, it, vi } from "vitest";
import { sendTelegramAdminAlert } from "./notify";

const env = {
  TELEGRAM_COMMANDS_ENABLED: "true",
  TELEGRAM_BOT_TOKEN: "123456:TEST_TOKEN_SENTINEL",
  TELEGRAM_ADMIN_ALERT_CHAT_ID: "12345",
  ALLOWED_ADMIN_CHAT_IDS: "12345",
};

describe("Telegram admin alert adapter", () => {
  it("does not send while the command plane is disabled", async () => {
    const fetchImpl = vi.fn();
    const result = await sendTelegramAdminAlert("Worker heartbeat restored", {
      env: { ...env, TELEGRAM_COMMANDS_ENABLED: "false" },
      fetchImpl: fetchImpl as typeof fetch,
    });
    expect(result).toEqual({ sent: false, reason: "disabled" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("requires the destination chat to be allowlisted", async () => {
    const fetchImpl = vi.fn();
    const result = await sendTelegramAdminAlert("Worker heartbeat restored", {
      env: { ...env, ALLOWED_ADMIN_CHAT_IDS: "99999" },
      fetchImpl: fetchImpl as typeof fetch,
    });
    expect(result).toEqual({ sent: false, reason: "destination_not_allowlisted" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("blocks sensitive message content", async () => {
    const fetchImpl = vi.fn();
    const result = await sendTelegramAdminAlert("Buyer email is buyer@example.com", {
      env,
      fetchImpl: fetchImpl as typeof fetch,
    });
    expect(result).toEqual({ sent: false, reason: "unsafe_message" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("sends a non-sensitive alert through the existing Telegram connector", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      ok: true,
      result: { message_id: 77, date: 1796539000, chat: { id: 12345 }, text: "Worker heartbeat restored" },
    }), { status: 200 }));
    const result = await sendTelegramAdminAlert("Worker heartbeat restored", {
      env,
      fetchImpl: fetchImpl as typeof fetch,
    });
    expect(result.sent).toBe(true);
    expect(result.remoteId).toBe("12345:77");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
