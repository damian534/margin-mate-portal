// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  bookingNote, buildMetadataPatch, computeSignature, escapeLike, eventTypeMatches, normaliseEmail,
  parseSignatureHeader, pickLead, stageChange, timestampFresh, verifySignature,
} from "../../supabase/functions/calendly-webhook/rules";

// Fixed unit-test fixtures, not actual credentials.
const SECRET = "fixture-signing-key";
const NOW = Date.parse("2026-12-12T03:00:00Z");
const T = String(Math.floor(NOW / 1000));
const payload = {
  uri: "https://api.calendly.com/scheduled_events/EV1/invitees/INV1",
  email: "  Jane@Example.com ",
  created_at: "2026-12-12T02:59:00.000000Z",
  scheduled_event: {
    uri: "https://api.calendly.com/scheduled_events/EV1", name: "Property Strategy Call",
    start_time: "2026-12-15T00:30:00.000000Z", event_type: "https://api.calendly.com/event_types/ET1",
  },
};
const body = JSON.stringify({ event: "invitee.created", payload });
const header = async (secret = SECRET, t = T, raw = body) => `t=${t},v1=${await computeSignature(secret, t, raw)}`;

describe("Calendly webhook signature", () => {
  it("accepts a valid signature", async () => {
    expect(await verifySignature(SECRET, await header(), body, NOW)).toBe("ok");
  });
  it("matches a known HMAC-SHA256 value", async () => {
    // Independently computed HMAC-SHA256 of "1.body" with the key "key".
    expect(await computeSignature("key", "1", "body")).toBe("91b5374b153842ad05b2c4eab9349b8321b14703165bd3fb8b034dfb8be98ae5");
  });
  it("rejects a tampered body", async () => {
    expect(await verifySignature(SECRET, await header(), body.replace("Jane", "Mallory"), NOW)).toBe("mismatch");
  });
  it("rejects a signature made with the wrong key", async () => {
    expect(await verifySignature(SECRET, await header("another-key"), body, NOW)).toBe("mismatch");
  });
  it("rejects a missing or malformed header", async () => {
    for (const bad of [null, undefined, "", "v1=abc", `t=${T}`, `t=${T},v1=nothex`, `t=abc,v1=${"a".repeat(64)}`, "garbage"]) {
      expect(await verifySignature(SECRET, bad, body, NOW)).toBe("missing");
    }
    expect(parseSignatureHeader(` t=${T} , v1=${"A".repeat(64)} `)).toEqual({ t: T, v1: "a".repeat(64) });
  });
  it("rejects a stale or future timestamp even when correctly signed", async () => {
    const old = String(Math.floor(NOW / 1000) - 301);
    const future = String(Math.floor(NOW / 1000) + 301);
    expect(await verifySignature(SECRET, await header(SECRET, old), body, NOW)).toBe("stale");
    expect(await verifySignature(SECRET, await header(SECRET, future), body, NOW)).toBe("stale");
    const edge = String(Math.floor(NOW / 1000) - 300);
    expect(await verifySignature(SECRET, await header(SECRET, edge), body, NOW)).toBe("ok");
  });
  it("accepts a millisecond timestamp", () => {
    expect(timestampFresh(String(NOW - 10_000), NOW)).toBe(true);
    expect(timestampFresh(String(NOW - 301_000), NOW)).toBe(false);
  });
});

describe("Calendly event-type filter", () => {
  const typeUri = "https://api.calendly.com/event_types/ET1";
  it("requires the exact configured event-type URI", () => {
    expect(eventTypeMatches(payload, { eventTypeUri: ` ${typeUri} ` })).toBe(true);
    expect(eventTypeMatches(payload, { eventTypeUri: "https://api.calendly.com/event_types/OTHER" })).toBe(false);
    // The name no longer counts once the URI is configured.
    expect(eventTypeMatches({ ...payload, scheduled_event: { ...payload.scheduled_event, event_type: "x" } }, { eventTypeUri: typeUri })).toBe(false);
  });
  it("falls back to the event name, case-insensitively", () => {
    expect(eventTypeMatches({ scheduled_event: { name: " property strategy call " } })).toBe(true);
    expect(eventTypeMatches({ scheduled_event: { name: "Intro Chat" } })).toBe(false);
    expect(eventTypeMatches({ scheduled_event: { name: "intro chat" } }, { eventName: "Intro Chat" })).toBe(true);
    expect(eventTypeMatches({ scheduled_event: { name: "Property Strategy Call follow-up" } })).toBe(false);
  });
  it("falls back to the booking page address", () => {
    expect(eventTypeMatches({ scheduled_event: { name: "Other" }, scheduling_url: "https://calendly.com/MarginFinance/20min" })).toBe(true);
    expect(eventTypeMatches({ scheduled_event: { name: "Other", event_type: "https://calendly.com/marginfinance/20min" } })).toBe(true);
    expect(eventTypeMatches({ scheduled_event: { name: "Other" }, event_type: "calendly.com/marginfinance/20min" })).toBe(true);
    expect(eventTypeMatches({ scheduled_event: { name: "Other" }, scheduling_url: "https://calendly.com/marginfinance/60min" })).toBe(false);
    expect(eventTypeMatches({ scheduled_event: null })).toBe(false);
  });
});

describe("Calendly lead matching", () => {
  it("normalises emails", () => {
    expect(normaliseEmail("  Jane@Example.COM ")).toBe("jane@example.com");
    expect(normaliseEmail(null)).toBe("");
    expect(escapeLike("a_b%c\\d@example.com")).toBe("a\\_b\\%c\\\\d@example.com");
  });
  it("prefers an Acquire lead, then the newest, and only exact matches", () => {
    const leads = [
      { id: "new-other", email: "jane@example.com", source: "Referral", created_at: "2026-12-10T00:00:00Z" },
      { id: "old-acquire", email: " JANE@example.com ", source: "Margin Acquire landing page", created_at: "2026-11-01T00:00:00Z" },
      { id: "new-acquire", email: "jane@example.com", source: "Margin Acquire landing page", created_at: "2026-12-01T00:00:00Z" },
      { id: "lookalike", email: "janeXexample.com", source: "Margin Acquire landing page", created_at: "2026-12-11T00:00:00Z" },
    ];
    expect(pickLead(leads, "Jane@example.com ")?.id).toBe("new-acquire");
    expect(pickLead(leads.slice(0, 1), "jane@example.com")?.id).toBe("new-other");
    expect(pickLead(leads, "nobody@example.com")).toBeNull();
  });
});

describe("Calendly booking update", () => {
  it("merges the booking keys and keeps other metadata", () => {
    const existing = { webflow: { submission_id: "s1" }, form_answers: [{ question: "Q", answer: "A" }] };
    expect(buildMetadataPatch(existing, payload)).toEqual({
      ...existing,
      calendly_invitee_uri: payload.uri,
      calendly_event_uri: payload.scheduled_event.uri,
      calendly_start_time: payload.scheduled_event.start_time,
      calendly_event_name: "Property Strategy Call",
      calendly_booked_at: payload.created_at,
    });
    expect(buildMetadataPatch(null, { ...payload, created_at: undefined }, "2026-12-12T03:00:00.000Z"))
      .toMatchObject({ calendly_invitee_uri: payload.uri, calendly_booked_at: "2026-12-12T03:00:00.000Z" });
  });
  const wip = [{ name: "meeting_booked", dashboard: "leads" }, { name: "pipeline", dashboard: "leads" }, { name: "lodged", dashboard: "wip" }, { name: "pending_fact_find", dashboard: "onboarding" }, { name: "settled", dashboard: "settled" }];
  const statuses = [{ name: "new", dashboard: "leads" }, { name: "parked", dashboard: "parked" }, { name: "lost/archived", dashboard: "lost" }];
  it("moves a Leads-board deal to Meeting Booked without touching its status", () => {
    expect(stageChange({ status: "new", wip_status: null }, wip, statuses)).toEqual({ change: true, update: { wip_status: "meeting_booked" } });
    expect(stageChange({ status: "following_up", wip_status: "pipeline" }, wip, statuses).update).toEqual({ wip_status: "meeting_booked" });
    expect(stageChange({ status: "new", wip_status: "meeting_booked" }, wip, statuses).change).toBe(true);
  });
  it("reactivates a parked or lost deal as the CRM does", () => {
    expect(stageChange({ status: "parked", wip_status: null }, wip, statuses).update).toEqual({ wip_status: "meeting_booked", status: "in_progress" });
    expect(stageChange({ status: "lost/archived", wip_status: null }, wip, []).update).toEqual({ wip_status: "meeting_booked", status: "in_progress" });
  });
  it("leaves a deal that is further along where it is", () => {
    for (const stage of ["lodged", "pending_fact_find", "settled", "unknown_stage"]) {
      expect(stageChange({ status: "in_progress", wip_status: stage }, wip, statuses)).toEqual({ change: false, update: {} });
    }
    expect(stageChange({ status: "settled", wip_status: null }, wip, statuses)).toEqual({ change: false, update: {} });
  });
  it("writes the note in Melbourne time", () => {
    const note = bookingNote(buildMetadataPatch({}, payload));
    expect(note).toContain("Calendly booking: Property Strategy Call on ");
    expect(note).toContain("15 Dec 2026");
    expect(note).toMatch(/11:30\s?am/i);
    expect(note).toContain("(booked ");
  });
});
