// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildCapiPayload, buildUserData, DEFAULT_PIXEL_ID, normaliseEmail, normaliseName, normalisePhone, sendMetaCapiEvent, sha256Hex,
} from "../../supabase/functions/_shared/metaCapi";
import { scheduleCapiInput } from "../../supabase/functions/calendly-webhook/rules";

// Fixed unit-test fixtures, not actual credentials or people.
const TOKEN = "fixture-token/+=value";
const EMAIL = "Jane.Sample@Example.com";
const PHONE = "0412 345 678";
const HEX = /^[0-9a-f]{64}$/;

afterEach(() => vi.restoreAllMocks());

function spyOnConsole() {
  return (["log", "info", "warn", "error", "debug"] as const).map(level => vi.spyOn(console, level).mockImplementation(() => {}));
}
const logged = (spies: ReturnType<typeof spyOnConsole>) => JSON.stringify(spies.flatMap(spy => spy.mock.calls));
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("Meta Conversions API hashing and normalisation", () => {
  it("hashes with SHA-256 as lowercase hex", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
  it("normalises emails and names", () => {
    expect(normaliseEmail("  Jane.Sample@Example.COM ")).toBe("jane.sample@example.com");
    expect(normaliseEmail("  ")).toBeUndefined();
    expect(normaliseName("  JANE ")).toBe("jane");
    expect(normaliseName("")).toBeUndefined();
    expect(normaliseName(null)).toBeUndefined();
  });
  it("normalises Australian phone numbers to 61 format", () => {
    expect(normalisePhone("0412345678")).toBe("61412345678");
    expect(normalisePhone("+61 412 345 678")).toBe("61412345678");
    expect(normalisePhone("03 9448 8363")).toBe("61394488363");
    expect(normalisePhone("412345678")).toBe("61412345678");
    expect(normalisePhone("0061 412 345 678")).toBe("61412345678");
    expect(normalisePhone(" - ")).toBeUndefined();
    expect(normalisePhone(undefined)).toBeUndefined();
  });
  it("hashes each identifier from its normalised value and never includes the raw one", async () => {
    const userData = await buildUserData({ email: EMAIL, phone: PHONE, first_name: " Jane ", last_name: "SAMPLE" });
    expect(userData).toEqual({
      em: [await sha256Hex("jane.sample@example.com")],
      ph: [await sha256Hex("61412345678")],
      fn: [await sha256Hex("jane")],
      ln: [await sha256Hex("sample")],
      country: [await sha256Hex("au")],
    });
    const text = JSON.stringify(userData).toLowerCase();
    for (const raw of ["jane", "sample", "example.com", "0412", "61412345678"]) expect(text).not.toContain(raw);
  });
  it("passes fbp and fbc through un-hashed and omits whatever is absent", async () => {
    const userData = await buildUserData({ email: EMAIL, fbp: " fb.1.1700000000000.1234567890 ", fbc: "fb.1.1700000000000.AbCdEf" });
    expect(userData.fbp).toBe("fb.1.1700000000000.1234567890");
    expect(userData.fbc).toBe("fb.1.1700000000000.AbCdEf");
    expect(Object.keys(userData).sort()).toEqual(["country", "em", "fbc", "fbp"]);
    expect(Object.keys(await buildUserData({ phone: PHONE, fbp: "", fbc: null })).sort()).toEqual(["country", "ph"]);
  });
  it("builds the event payload Meta expects", async () => {
    const userData = await buildUserData({ email: EMAIL, phone: PHONE });
    const payload = await buildCapiPayload({ eventName: "Lead", eventId: "evt-1", eventTime: 1797000000.9, userData });
    expect(payload).toEqual({ data: [{
      event_name: "Lead", event_time: 1797000000, event_id: "evt-1", action_source: "website",
      event_source_url: "https://acquire.margin.com.au/", user_data: userData,
    }] });
    expect(userData.em[0]).toMatch(HEX);
    const scheduled = await buildCapiPayload({ eventName: "Schedule", eventId: "evt-2", eventSourceUrl: "https://acquire.margin.com.au/confirmed", userData });
    expect(scheduled.data[0].event_source_url).toBe("https://acquire.margin.com.au/confirmed");
    expect(Number.isInteger(scheduled.data[0].event_time)).toBe(true);
    expect(Math.abs(scheduled.data[0].event_time - Date.now() / 1000)).toBeLessThan(5);
  });
});

describe("Sending a Meta Conversions API event", () => {
  const input = { eventName: "Lead" as const, eventId: "evt-1", email: EMAIL, phone: PHONE, first_name: "Jane", last_name: "Sample", fbp: "fb.1.1.2" };

  it("skips without calling Meta when no token is set", async () => {
    const spies = spyOnConsole();
    const fetchImpl = vi.fn();
    for (const accessToken of [undefined, "", "   "]) {
      await expect(sendMetaCapiEvent(input, { accessToken, fetchImpl })).resolves.toEqual({ sent: false, reason: "not_configured" });
    }
    await expect(sendMetaCapiEvent(input)).resolves.toEqual({ sent: false, reason: "not_configured" });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(logged(spies)).not.toContain("example.com");
  });
  it("skips when there is neither an email nor a phone", async () => {
    spyOnConsole();
    const fetchImpl = vi.fn();
    await expect(sendMetaCapiEvent({ eventName: "Lead", eventId: "evt-1", first_name: "Jane" }, { accessToken: TOKEN, fetchImpl }))
      .resolves.toEqual({ sent: false, reason: "no_user_data" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it("posts hashed data to the default pixel and reports success", async () => {
    const spies = spyOnConsole();
    const fetchImpl = vi.fn(async () => reply(200, { events_received: 1, fbtrace_id: "trace-ok" }));
    const result = await sendMetaCapiEvent(input, { accessToken: ` ${TOKEN} `, fetchImpl, now: () => 1797000000500 });
    expect(result).toEqual({ sent: true, status: 200 });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://graph.facebook.com/v21.0/${DEFAULT_PIXEL_ID}/events?access_token=${encodeURIComponent(TOKEN)}`);
    expect(DEFAULT_PIXEL_ID).toBe("929378363593514");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    const body = JSON.parse(init.body as string);
    expect(body.data[0]).toMatchObject({ event_name: "Lead", event_id: "evt-1", event_time: 1797000000, action_source: "website", event_source_url: "https://acquire.margin.com.au/" });
    expect(body.data[0].user_data).toEqual(await buildUserData(input));
    expect((init.body as string).toLowerCase()).not.toContain("example.com");
    const output = logged(spies) + JSON.stringify(result);
    expect(output).toContain("trace-ok");
    for (const secret of [TOKEN, encodeURIComponent(TOKEN), EMAIL, EMAIL.toLowerCase(), PHONE, "61412345678", "Jane", "Sample", "graph.facebook.com"]) {
      expect(output).not.toContain(secret);
    }
  });
  it("honours a pixel id override", async () => {
    spyOnConsole();
    const fetchImpl = vi.fn(async () => reply(200, {}));
    await sendMetaCapiEvent(input, { accessToken: TOKEN, pixelId: " 1234567890 ", fetchImpl });
    expect((fetchImpl.mock.calls[0] as unknown as [string])[0]).toContain("/v21.0/1234567890/events?");
    vi.stubGlobal("Deno", { env: { get: (name: string) => ({ META_PIXEL_ID: "555", META_CAPI_ACCESS_TOKEN: TOKEN } as Record<string, string>)[name] } });
    try {
      await sendMetaCapiEvent(input, { fetchImpl });
      expect((fetchImpl.mock.calls[1] as unknown as [string])[0]).toBe(`https://graph.facebook.com/v21.0/555/events?access_token=${encodeURIComponent(TOKEN)}`);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("reports a rejection without leaking anything", async () => {
    const spies = spyOnConsole();
    const fetchImpl = vi.fn(async () => reply(400, { error: { message: `Bad token ${TOKEN} for ${EMAIL}`, code: 190, fbtrace_id: "trace-bad" } }));
    const result = await sendMetaCapiEvent(input, { accessToken: TOKEN, fetchImpl });
    expect(result).toEqual({ sent: false, reason: "http_error", status: 400 });
    const output = logged(spies);
    expect(output).toContain("trace-bad");
    expect(output).toContain("190");
    for (const secret of [TOKEN, EMAIL, PHONE, "61412345678"]) expect(output).not.toContain(secret);
    await expect(sendMetaCapiEvent(input, { accessToken: TOKEN, fetchImpl: vi.fn(async () => new Response("not json", { status: 502 })) }))
      .resolves.toEqual({ sent: false, reason: "http_error", status: 502 });
  });
  it("never throws when the request fails", async () => {
    const spies = spyOnConsole();
    const fetchImpl = vi.fn(async () => { throw new TypeError(`network down ${TOKEN} ${EMAIL} ${PHONE}`); });
    await expect(sendMetaCapiEvent(input, { accessToken: TOKEN, fetchImpl })).resolves.toEqual({ sent: false, reason: "error" });
    const output = logged(spies);
    expect(output).toContain("TypeError");
    for (const secret of [TOKEN, EMAIL, PHONE]) expect(output).not.toContain(secret);
  });
});

describe("Calendly booking Schedule event", () => {
  const lead = { email: "jane@example.com", phone: "0412 345 678", first_name: "Jane", last_name: "Sample",
    metadata: { meta_tracking: { fbp: "fb.1.1.2", fbc: "fb.1.1.Click", lead_event_id: "lead-evt" }, webflow: { submission_id: "s1" } } };
  it("uses the invitee id and the click ids saved at enquiry", () => {
    expect(scheduleCapiInput(lead, "https://api.calendly.com/scheduled_events/EVT/invitees/INV-123")).toEqual({
      eventName: "Schedule", eventId: "calendly_INV-123", email: "jane@example.com", phone: "0412 345 678",
      first_name: "Jane", last_name: "Sample", fbp: "fb.1.1.2", fbc: "fb.1.1.Click", eventSourceUrl: "https://acquire.margin.com.au/confirmed",
    });
  });
  it("omits click ids and blank details a lead does not have", () => {
    const input = scheduleCapiInput({ email: "jane@example.com", phone: null, first_name: " ", metadata: null }, "https://api.calendly.com/x/invitees/INV-9/");
    expect(input).toMatchObject({ eventId: "calendly_INV-9", email: "jane@example.com" });
    for (const key of ["phone", "first_name", "last_name", "fbp", "fbc"] as const) expect(input[key]).toBeUndefined();
  });
});

describe("Meta Conversions API system-generated events", () => {
  it("omits the page address and adds custom data only when given", async () => {
    const userData = await buildUserData({ email: EMAIL });
    const lodged = await buildCapiPayload({ eventName: "SubmitApplication", eventId: "evt-3", eventTime: 1797000000, actionSource: "system_generated", userData });
    expect(lodged).toEqual({ data: [{
      event_name: "SubmitApplication", event_time: 1797000000, event_id: "evt-3", action_source: "system_generated", user_data: userData,
    }] });
    const settled = await buildCapiPayload({
      eventName: "Purchase", eventId: "evt-4", actionSource: "system_generated", eventSourceUrl: "https://acquire.margin.com.au/",
      customData: { currency: "AUD", value: 3250 }, userData,
    });
    expect(settled.data[0]).not.toHaveProperty("event_source_url");
    expect(settled.data[0].custom_data).toEqual({ currency: "AUD", value: 3250 });
    const website = await buildCapiPayload({ eventName: "Lead", eventId: "evt-5", actionSource: "website", userData });
    expect(website.data[0].event_source_url).toBe("https://acquire.margin.com.au/");
    expect(website.data[0]).not.toHaveProperty("custom_data");
  });
});
