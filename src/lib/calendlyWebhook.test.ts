// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  bookingNote, bookingRecorded, buildMetadataPatch, cancellationNote, cancellationPatch, computeSignature, configuredEventTypeUris, escapeLike, eventTypeMatches, ACCEPTED_EVENT_TYPE_URIS, normaliseEmail,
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
  const NEW_URI = "https://api.calendly.com/event_types/66948a3f-f669-4379-b452-ebc2c9d1f29a";
  const OLD_URI = "https://api.calendly.com/event_types/777078fb-62a6-4c4d-b7c3-9bce8b3ff2e5";
  const EXTRA_URI = "https://api.calendly.com/event_types/ET1";
  // Only the event-type address identifies these: the name and booking page say nothing useful.
  const withType = (event_type: unknown) => ({ uri: "https://api.calendly.com/x/invitees/I1", email: "a@example.com", scheduled_event: { name: "Other", event_type } });
  const secrets = [undefined, null, "", OLD_URI, NEW_URI, `${OLD_URI},${NEW_URI}`, ` ${EXTRA_URI} , ,${OLD_URI},`, [EXTRA_URI], []];

  it("exposes the two always-accepted event types", () => {
    expect(ACCEPTED_EVENT_TYPE_URIS).toEqual([NEW_URI, OLD_URI]);
  });
  it("accepts the new Margin Acquire event type with no secret", () => {
    expect(eventTypeMatches(withType(NEW_URI))).toBe(true);
    expect(eventTypeMatches(withType(NEW_URI), { eventTypeUri: undefined, eventName: undefined })).toBe(true);
  });
  it("accepts the old Property Strategy Call event type with no secret", () => {
    expect(eventTypeMatches(withType(OLD_URI))).toBe(true);
    expect(eventTypeMatches(withType(OLD_URI), { eventTypeUri: null })).toBe(true);
  });
  it("accepts both whatever the secret holds: old, new, a comma-separated list, or nothing", () => {
    for (const eventTypeUri of secrets) {
      expect(eventTypeMatches(withType(NEW_URI), { eventTypeUri }), `new with ${JSON.stringify(eventTypeUri)}`).toBe(true);
      expect(eventTypeMatches(withType(OLD_URI), { eventTypeUri }), `old with ${JSON.stringify(eventTypeUri)}`).toBe(true);
    }
  });
  it("also accepts extra event types from the secret, trimmed, ignoring empty entries", () => {
    expect(configuredEventTypeUris(` ${EXTRA_URI} , ,${OLD_URI},`)).toEqual([EXTRA_URI, OLD_URI]);
    expect(configuredEventTypeUris(null)).toEqual([]);
    expect(configuredEventTypeUris([" a ", "", "b,c", 5])).toEqual(["a", "b", "c"]);
    expect(eventTypeMatches(withType(EXTRA_URI), { eventTypeUri: ` ${EXTRA_URI} ` })).toBe(true);
    expect(eventTypeMatches(withType(EXTRA_URI), { eventTypeUri: `${OLD_URI}, ${EXTRA_URI}` })).toBe(true);
    expect(eventTypeMatches(withType(EXTRA_URI), { eventTypeUri: [EXTRA_URI] })).toBe(true);
    expect(eventTypeMatches(withType(EXTRA_URI))).toBe(false);
  });
  it("matches event-type addresses exactly, with no prefix or suffix tricks", () => {
    for (const eventTypeUri of secrets) {
      for (const tricky of [`${NEW_URI}0`, `${NEW_URI}/extra`, `x${OLD_URI}`, NEW_URI.slice(0, -1), NEW_URI.toUpperCase(), `${OLD_URI}?a=1`, "https://api.calendly.com/event_types/OTHER", "x"]) {
        expect(eventTypeMatches(withType(tricky), { eventTypeUri }), tricky).toBe(false);
      }
    }
  });
  it("a configured secret no longer switches off the name and booking page matches", () => {
    expect(eventTypeMatches({ scheduled_event: { name: "Property Strategy Call", event_type: "x" } }, { eventTypeUri: OLD_URI })).toBe(true);
    expect(eventTypeMatches({ scheduled_event: { name: "Other", event_type: "x" }, scheduling_url: "https://calendly.com/marginfinance/20min" }, { eventTypeUri: NEW_URI })).toBe(true);
  });
  it("accepts the known event name and an extra configured name, case-insensitively", () => {
    expect(eventTypeMatches({ scheduled_event: { name: " property strategy call " } })).toBe(true);
    expect(eventTypeMatches({ scheduled_event: { name: "Intro Chat" } })).toBe(false);
    expect(eventTypeMatches({ scheduled_event: { name: "intro chat" } }, { eventName: "Intro Chat" })).toBe(true);
    expect(eventTypeMatches({ scheduled_event: { name: "Property Strategy Call follow-up" } })).toBe(false);
  });
  it("accepts the old booking page slug on its own", () => {
    expect(eventTypeMatches({ scheduled_event: { name: "Other" }, scheduling_url: "https://calendly.com/MarginFinance/20min" })).toBe(true);
    expect(eventTypeMatches({ scheduled_event: { name: "Other", event_type: "https://calendly.com/marginfinance/20min" } })).toBe(true);
    expect(eventTypeMatches({ scheduled_event: { name: "Other" }, event_type: "calendly.com/marginfinance/20min" })).toBe(true);
  });
  it("accepts the Margin Acquire booking page slug on its own", () => {
    expect(eventTypeMatches({ scheduled_event: { name: "Other" }, scheduling_url: "https://calendly.com/marginfinance/Margin-Acquire-Property-Strategy-Call?month=2026-12" })).toBe(true);
    expect(eventTypeMatches({ scheduled_event: { name: "Other", event_type: "https://calendly.com/marginfinance/margin-acquire-property-strategy-call" } })).toBe(true);
    expect(eventTypeMatches({ scheduled_event: { name: "Other" }, event_type: "calendly.com/marginfinance/margin-acquire-property-strategy-call" })).toBe(true);
  });
  it("rejects an unrelated event type and an unrelated booking page", () => {
    expect(eventTypeMatches(withType("https://api.calendly.com/event_types/11111111-2222-3333-4444-555555555555"))).toBe(false);
    expect(eventTypeMatches({ scheduled_event: { name: "Other" }, scheduling_url: "https://calendly.com/marginfinance/60min" })).toBe(false);
    expect(eventTypeMatches({ scheduled_event: { name: "Other" }, scheduling_url: "https://calendly.com/marginfinance/property-strategy-call" })).toBe(false);
    expect(eventTypeMatches({ scheduled_event: { name: "Other", event_type: "https://api.calendly.com/event_types/OTHER" }, scheduling_url: "https://calendly.com/someone-else/30min" }, { eventTypeUri: OLD_URI })).toBe(false);
    expect(eventTypeMatches({ scheduled_event: null })).toBe(false);
  });
  it("uses the same matcher for cancellations on either event", () => {
    const canceled = (event_type: unknown, scheduling_url?: string) => ({ ...withType(event_type), scheduling_url, cancellation: { reason: "Something came up", created_at: "2026-12-13T01:00:00.000000Z" }, rescheduled: false });
    for (const eventTypeUri of [undefined, OLD_URI, NEW_URI]) {
      expect(eventTypeMatches(canceled(NEW_URI), { eventTypeUri })).toBe(true);
      expect(eventTypeMatches(canceled(OLD_URI), { eventTypeUri })).toBe(true);
      expect(eventTypeMatches(canceled("x", "https://calendly.com/marginfinance/margin-acquire-property-strategy-call"), { eventTypeUri })).toBe(true);
      expect(eventTypeMatches(canceled("x", "https://calendly.com/marginfinance/20min"), { eventTypeUri })).toBe(true);
      expect(eventTypeMatches(canceled("https://api.calendly.com/event_types/OTHER", "https://calendly.com/marginfinance/60min"), { eventTypeUri })).toBe(false);
    }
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
      calendly_history: [{ event: "booked", invitee_uri: payload.uri, at: payload.created_at, start_time: payload.scheduled_event.start_time }],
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
  it("moves a No Show deal back to Meeting Booked when a new booking arrives", () => {
    const withNoShow = [...wip, { name: "no_show", dashboard: "leads" }];
    expect(stageChange({ status: "new", wip_status: "no_show" }, withNoShow, statuses)).toEqual({ change: true, update: { wip_status: "meeting_booked" } });
    expect(stageChange({ status: "new", wip_status: "lodged" }, withNoShow, statuses)).toEqual({ change: false, update: {} });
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

describe("Calendly cancellation and re-booking", () => {
  const booked = buildMetadataPatch({ webflow: { submission_id: "s1" } }, payload);
  const cancelPayload = { ...payload, cancellation: { reason: "Something came up", created_at: "2026-12-13T01:00:00.000000Z" }, rescheduled: true };
  it("records the cancellation, its reason and the history, keeping other metadata", () => {
    const result = cancellationPatch(booked, cancelPayload);
    expect(result.kind).toBe("cancel");
    if (result.kind !== "cancel") return;
    expect(result.metadata).toMatchObject({
      webflow: { submission_id: "s1" }, calendly_booked_at: payload.created_at, calendly_canceled_at: "2026-12-13T01:00:00.000000Z",
      calendly_canceled_invitee_uri: payload.uri, calendly_cancel_reason: "Something came up", calendly_rescheduled: true,
    });
    expect((result.metadata.calendly_history as { event: string }[]).map(entry => entry.event)).toEqual(["booked", "canceled"]);
    expect(cancellationNote(result.metadata)).toContain("Calendly booking cancelled");
    expect(cancellationNote(result.metadata)).toContain("Something came up");
  });
  it("treats a retry of the same cancellation as a duplicate", () => {
    const first = cancellationPatch(booked, cancelPayload);
    if (first.kind !== "cancel") throw new Error("expected a cancellation");
    expect(cancellationPatch(first.metadata, cancelPayload).kind).toBe("duplicate");
  });
  it("only notes a late cancellation of an older booking once a newer booking is live", () => {
    const rebooked = buildMetadataPatch(booked, { ...payload, uri: "https://api.calendly.com/scheduled_events/EV2/invitees/INV2", created_at: "2026-12-13T01:00:01.000000Z" });
    const late = cancellationPatch(rebooked, cancelPayload);
    expect(late.kind).toBe("superseded");
    if (late.kind !== "superseded") return;
    expect(late.metadata.calendly_canceled_at).toBeUndefined();
    expect(late.metadata.calendly_invitee_uri).toBe("https://api.calendly.com/scheduled_events/EV2/invitees/INV2");
    expect(cancellationPatch(late.metadata, cancelPayload).kind).toBe("duplicate");
  });
  it("a re-booking becomes the current booking and clears the cancellation and no-show", () => {
    const cancelled = cancellationPatch(booked, cancelPayload);
    if (cancelled.kind !== "cancel") throw new Error("expected a cancellation");
    const next = buildMetadataPatch({ ...cancelled.metadata, calendly_no_show_at: "2026-12-13T02:00:00Z" },
      { ...payload, uri: "https://api.calendly.com/scheduled_events/EV2/invitees/INV2", created_at: "2026-12-13T03:00:00.000000Z" }) as Record<string, unknown>;
    expect(next.calendly_booked_at).toBe("2026-12-13T03:00:00.000000Z");
    expect(next.calendly_canceled_at).toBeUndefined();
    expect(next.calendly_no_show_at).toBeUndefined();
    expect(next.calendly_cancel_reason).toBeUndefined();
    // A late retry of the first booking is recognised and must not replace the newer one.
    expect(bookingRecorded(next, payload.uri)).toBe(true);
    expect(bookingRecorded(next, "https://api.calendly.com/scheduled_events/EV9/invitees/INV9")).toBe(false);
  });
});
