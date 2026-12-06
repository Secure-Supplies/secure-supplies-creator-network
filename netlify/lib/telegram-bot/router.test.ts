import { describe, expect, it, vi } from "vitest";
import { routeTelegramUpdate } from "./router";

const baseEnv = {
  TELEGRAM_COMMANDS_ENABLED: "true",
  TELEGRAM_BOT_TOKEN: "telegram-secret-sentinel",
  TELEGRAM_WEBHOOK_SECRET: "webhook-secret-sentinel",
  ALLOWED_ADMIN_CHAT_IDS: "12345",
  ALLOWED_ADMIN_USER_IDS: "67890",
  SSG_GITHUB_TOKEN: "github-token-sentinel",
};

const update = (text: string, updateId = 101) => ({
  update_id: updateId,
  message: {
    text,
    chat: { id: 12345, type: "private" },
    from: { id: 67890, is_bot: false },
  },
});

describe("Telegram admin command router", () => {
  it("ignores users outside the chat and user allowlists", async () => {
    const result = await routeTelegramUpdate({
      ...update("/help"),
      message: { ...update("/help").message, from: { id: 99999, is_bot: false } },
    }, baseEnv);
    expect(result).toBeNull();
  });

  it("returns operational help to an authorised admin", async () => {
    const result = await routeTelegramUpdate(update("/help"), baseEnv);
    expect(result?.chatId).toBe("12345");
    expect(result?.text).toContain("/job <department> | <objective>");
  });

  it("does not expose secret values in the status response", async () => {
    const result = await routeTelegramUpdate(update("/status"), baseEnv);
    expect(result?.text).toContain("GitHub intake configured: yes");
    expect(result?.text).not.toContain("telegram-secret-sentinel");
    expect(result?.text).not.toContain("webhook-secret-sentinel");
    expect(result?.text).not.toContain("github-token-sentinel");
  });

  it("blocks private contact data before creating an issue", async () => {
    const fetchImpl = vi.fn();
    const result = await routeTelegramUpdate(update("/job Fuel | Call buyer at buyer@example.com"), baseEnv, fetchImpl as typeof fetch);
    expect(result?.text).toContain("Submission blocked");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("creates a mission proposal with the mission label only", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ total_count: 0, items: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        number: 123,
        html_url: "https://github.com/Secure-Supplies/securesupplies-agent-network/issues/123",
      }), { status: 201 }));
    const result = await routeTelegramUpdate(update("/job Fuel & Energy | Research public fleet diesel demand", 102), baseEnv, fetchImpl as typeof fetch);
    expect(result?.text).toContain("mission proposal #123");
    const createCall = fetchImpl.mock.calls[1];
    const request = JSON.parse(String(createCall?.[1]?.body));
    expect(request.labels).toEqual(["mission"]);
    expect(request.body).toContain("HUMAN REVIEW REQUIRED");
  });

  it("does not create an issue when the GitHub bridge is absent", async () => {
    const env = { ...baseEnv, SSG_GITHUB_TOKEN: "" };
    const result = await routeTelegramUpdate(update("/collab Explore an industrial gas research partnership", 103), env);
    expect(result?.text).toContain("GitHub intake failed");
  });
});
