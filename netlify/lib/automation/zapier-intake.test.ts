import { describe, expect, it, vi } from "vitest";
import { sendZapierIntakeEvent } from "./zapier-intake";

const event = {
  eventId: "evt_20261206_0001",
  recordType: "b2b_lead" as const,
  department: "Fuel & Energy",
  publicSummary: "Fleet operator is exploring recurring ULSD supply for multiple depots.",
  sourceRef: "secure-supplies-private-intake",
  submittedAt: "2026-12-06T00:00:00Z",
  referralId: "AGENT-1001",
  utmSource: "telegram",
  utmCampaign: "fleet-fuel",
};

const env = {
  ZAPIER_INTAKE_ENABLED: "true",
  ZAPIER_INTAKE_HOOK_URL: "https://code-substrate-workflows.zapier.com/api/v0/workflows/trigger/test-hook",
};

describe("Zapier intake adapter", () => {
  it("does not send while disabled", async () => {
    const fetchImpl = vi.fn();
    const result = await sendZapierIntakeEvent(event, { env: { ...env, ZAPIER_INTAKE_ENABLED: "false" }, fetchImpl: fetchImpl as typeof fetch });
    expect(result).toEqual({ sent: false, reason: "disabled" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects non-Zapier or non-HTTPS hook URLs", async () => {
    const fetchImpl = vi.fn();
    const result = await sendZapierIntakeEvent(event, { env: { ...env, ZAPIER_INTAKE_HOOK_URL: "http://attacker.example/hook" }, fetchImpl: fetchImpl as typeof fetch });
    expect(result).toEqual({ sent: false, reason: "invalid_hook_url" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("blocks private contact data before transmission", async () => {
    const fetchImpl = vi.fn();
    const result = await sendZapierIntakeEvent({ ...event, publicSummary: "Contact buyer@example.com for details about the order." }, { env, fetchImpl: fetchImpl as typeof fetch });
    expect(result).toEqual({ sent: false, reason: "sensitive_data" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("blocks confidential prices, volumes and commercial terms", async () => {
    const fetchImpl = vi.fn();
    const result = await sendZapierIntakeEvent({ ...event, publicSummary: "Buyer requests 50,000 gallons of ULSD at USD 2.50 per gallon FOB." }, { env, fetchImpl: fetchImpl as typeof fetch });
    expect(result).toEqual({ sent: false, reason: "sensitive_data" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("sends only the approved public-safe payload fields", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response("ok", { status: 200 }));
    const result = await sendZapierIntakeEvent(event, { env, fetchImpl: fetchImpl as typeof fetch });
    expect(result).toEqual({ sent: true, eventId: event.eventId });
    const request = fetchImpl.mock.calls[0]?.[1];
    const body = JSON.parse(String(request?.body));
    expect(Object.keys(body).sort()).toEqual([
      "department", "event_id", "public_summary", "record_type", "referral_id",
      "source_ref", "submitted_at", "utm_campaign", "utm_source",
    ]);
    expect(body.event_id).toBe(event.eventId);
    expect(body.record_type).toBe("b2b_lead");
  });
});
