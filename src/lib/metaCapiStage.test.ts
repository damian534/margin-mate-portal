// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { sendMetaCapiEvent, sha256Hex } from "../../supabase/functions/_shared/metaCapi";
import {
  ACQUIRE_SOURCE, alreadySent, customDataFor, isEligible, isStageEventName, markSent, purchaseValue, STAGE_EVENTS,
  stageCapiInput, stageEvent, stageEventId,
} from "../../supabase/functions/meta-capi-stage/rules";

// Fixed unit-test fixtures, not actual credentials or people.
const TOKEN = "fixture-token";
const LEAD_ID = "11111111-2222-4333-8444-555555555555";
const lead = {
  id: LEAD_ID, source: ACQUIRE_SOURCE, email: " Jane.Sample@Example.com ", phone: "0412 345 678", first_name: "Jane", last_name: "Sample",
  loan_amount: 500000, mandate_fee: 990,
  metadata: { webflow: { form: "apply" }, meta_tracking: { fbp: "fb.1.1.2", fbc: "fb.1.1.AbC", lead_event_id: "evt-lead" } },
};
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const silence = () => (["log", "info", "warn", "error"] as const).forEach(level => vi.spyOn(console, level).mockImplementation(() => {}));

afterEach(() => vi.restoreAllMocks());

describe("Stage to Meta event mapping", () => {
  it("maps each reported stage to its event", () => {
    expect(stageEvent("lodged", "in_progress")).toEqual({ stage: "lodged", event: "SubmitApplication" });
    expect(stageEvent("settled", "in_progress")).toEqual({ stage: "settled", event: "Purchase" });
    expect(stageEvent("lite_onboard", "new")).toEqual({ stage: "lite_onboard", event: "CompleteRegistration" });
  });
  it("counts the three onboarding stages as the same single event", () => {
    const events = ["lite_onboard", "pending_fact_find", "sent_for_onboarding"].map(stage => stageEvent(stage)?.event);
    expect(events).toEqual(["CompleteRegistration", "CompleteRegistration", "CompleteRegistration"]);
    expect(new Set(Object.values(STAGE_EVENTS))).toEqual(new Set(["CompleteRegistration", "SubmitApplication", "Purchase"]));
  });
  it("reports a settled status as a purchase whatever the WIP stage", () => {
    expect(stageEvent(null, "settled")).toEqual({ stage: "settled", event: "Purchase" });
    expect(stageEvent("lodged", "settled")).toEqual({ stage: "settled", event: "Purchase" });
  });
  it("reports nothing for other stages", () => {
    for (const stage of ["meeting_booked", "preapproved", "proposal_sent", "formal_approval", "conditional_approval", "pending_documents", "", null, undefined]) {
      expect(stageEvent(stage, "in_progress")).toBeNull();
    }
    expect(stageEvent("no_show", "new")).toBeNull();
    expect(stageEvent("no_show", "in_progress")).toBeNull();
    expect(stageEvent("toString", "new")).toBeNull();
    expect(stageEvent(null, "parked")).toBeNull();
  });
  it("recognises only the stage events", () => {
    expect(isStageEventName("Purchase")).toBe(true);
    expect(isStageEventName("Lead")).toBe(false);
    expect(isStageEventName(null)).toBe(false);
  });
});

describe("Stage event eligibility", () => {
  it("accepts landing-page leads and leads carrying Meta tracking", () => {
    expect(isEligible({ source: ACQUIRE_SOURCE, metadata: null })).toBe(true);
    expect(isEligible({ source: "paid_ads", metadata: { meta_tracking: {} } })).toBe(true);
  });
  it("refuses every other lead", () => {
    expect(isEligible({ source: "existing_client", metadata: null })).toBe(false);
    expect(isEligible({ source: "paid_ads", metadata: { utm: { utm_source: "facebook" } } })).toBe(false);
    expect(isEligible({ source: null, metadata: ["meta_tracking"] })).toBe(false);
    expect(isEligible({ source: "margin acquire landing page", metadata: {} })).toBe(false);
  });
});

describe("Stage event details", () => {
  it("builds the event id from the lead and stage", () => {
    expect(stageEventId(LEAD_ID, "lodged")).toBe(`stage_${LEAD_ID}_lodged`);
  });
  it("values a purchase at the mandate fee plus 0.65% of the loan", () => {
    expect(purchaseValue({ mandate_fee: 990, loan_amount: 500000 })).toBe(4240);
    expect(purchaseValue({ mandate_fee: 0, loan_amount: 733333 })).toBe(4766.66);
    expect(purchaseValue({ mandate_fee: "1500.50", loan_amount: null })).toBe(1500.5);
    expect(purchaseValue({ mandate_fee: null, loan_amount: undefined })).toBe(0);
    expect(purchaseValue({ mandate_fee: "n/a", loan_amount: Number.NaN })).toBe(0);
  });
  it("adds currency and value to purchases only", () => {
    expect(customDataFor("Purchase", lead)).toEqual({ currency: "AUD", value: 4240 });
    expect(customDataFor("Purchase", { loan_amount: null, mandate_fee: null })).toEqual({ currency: "AUD", value: 0 });
    expect(customDataFor("SubmitApplication", lead)).toBeUndefined();
    expect(customDataFor("CompleteRegistration", lead)).toBeUndefined();
  });
});

describe("Stage event idempotency", () => {
  const entry = { event_id: `stage_${LEAD_ID}_lodged`, stage: "lodged", sent_at: "2026-12-12T04:00:00.000Z" };

  it("skips an event already recorded on the lead", () => {
    const metadata = { meta_capi_events_sent: { SubmitApplication: entry } };
    expect(alreadySent(metadata, "SubmitApplication")).toBe(true);
    expect(alreadySent(metadata, "Purchase")).toBe(false);
    expect(alreadySent(null, "Purchase")).toBe(false);
    expect(alreadySent({ meta_capi_events_sent: "SubmitApplication" }, "SubmitApplication")).toBe(false);
    expect(alreadySent({}, "toString")).toBe(false);
  });
  it("records an event without disturbing other keys or events", () => {
    const earlier = { event_id: `stage_${LEAD_ID}_lite_onboard`, stage: "lite_onboard", sent_at: "2026-12-01T00:00:00.000Z" };
    const metadata = { ...lead.metadata, calendly_invitee_uri: "https://api.calendly.com/x", meta_capi_events_sent: { CompleteRegistration: earlier } };
    const merged = markSent(metadata, "SubmitApplication", entry);
    expect(merged).toEqual({ ...metadata, meta_capi_events_sent: { CompleteRegistration: earlier, SubmitApplication: entry } });
    expect(metadata.meta_capi_events_sent).toEqual({ CompleteRegistration: earlier });
    expect(markSent(null, "Purchase", entry)).toEqual({ meta_capi_events_sent: { Purchase: entry } });
  });
});

describe("Sending a stage event", () => {
  const job = (meta_event: "CompleteRegistration" | "SubmitApplication" | "Purchase", stage: string) =>
    ({ meta_event, event_id: stageEventId(LEAD_ID, stage) });

  it("sends a system-generated event with hashed details and click ids", async () => {
    silence();
    const fetchImpl = vi.fn(async () => reply(200, { events_received: 1 }));
    const result = await sendMetaCapiEvent(stageCapiInput(lead, job("SubmitApplication", "lodged")), { accessToken: TOKEN, fetchImpl, now: () => 1797000000000 });
    expect(result).toEqual({ sent: true, status: 200 });
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const event = JSON.parse(String(init.body)).data[0];
    expect(event).toEqual({
      event_name: "SubmitApplication", event_time: 1797000000, event_id: `stage_${LEAD_ID}_lodged`, action_source: "system_generated",
      user_data: {
        em: [await sha256Hex("jane.sample@example.com")], ph: [await sha256Hex("61412345678")],
        fn: [await sha256Hex("jane")], ln: [await sha256Hex("sample")], country: [await sha256Hex("au")],
        fbp: "fb.1.1.2", fbc: "fb.1.1.AbC",
      },
    });
    expect(String(init.body)).not.toContain("example.com");
  });
  it("includes custom data for purchases only", async () => {
    silence();
    const fetchImpl = vi.fn(async () => reply(200, {}));
    await sendMetaCapiEvent(stageCapiInput(lead, job("Purchase", "settled")), { accessToken: TOKEN, fetchImpl });
    await sendMetaCapiEvent(stageCapiInput(lead, job("CompleteRegistration", "pending_fact_find")), { accessToken: TOKEN, fetchImpl });
    const [purchase, registration] = fetchImpl.mock.calls.map(call => JSON.parse(String((call as unknown as [string, RequestInit])[1].body)).data[0]);
    expect(purchase.custom_data).toEqual({ currency: "AUD", value: 4240 });
    expect(purchase.event_id).toBe(`stage_${LEAD_ID}_settled`);
    expect(purchase).not.toHaveProperty("event_source_url");
    expect(registration.event_name).toBe("CompleteRegistration");
    expect(registration).not.toHaveProperty("custom_data");
  });
  it("omits click ids a lead does not have", () => {
    const input = stageCapiInput({ id: LEAD_ID, source: ACQUIRE_SOURCE, email: "jane@example.com", phone: " ", metadata: null }, job("SubmitApplication", "lodged"));
    expect(input).toMatchObject({ eventName: "SubmitApplication", actionSource: "system_generated", email: "jane@example.com" });
    for (const key of ["phone", "first_name", "last_name", "fbp", "fbc", "customData", "eventSourceUrl"] as const) expect(input[key]).toBeUndefined();
  });
  it("skips without calling Meta when no token is set", async () => {
    silence();
    const fetchImpl = vi.fn();
    await expect(sendMetaCapiEvent(stageCapiInput(lead, job("Purchase", "settled")), { accessToken: "", fetchImpl }))
      .resolves.toEqual({ sent: false, reason: "not_configured" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
