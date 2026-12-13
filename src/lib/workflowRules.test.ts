// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  afterQuietHours, attachmentNames, brandForWorkflow, cleanAttachments, cleanExitConditions, cleanStepConfig, cleanTriggerConfig, conditionPasses, dryRun, entryMatches, exitReason,
  ACQUIRE_BOOKING_LINK, bookingLinkForWorkflow, DEFAULT_BOOKING_LINK, SAMPLE_VALUES, sampleValuesFor,
  formatMelbourne, hasLiveBooking, isBooked, mergeValues, remapPosition, renderEmailHtml, renderText, stepProblems, waitTarget,
  type WorkflowStep,
} from "../../supabase/functions/_shared/workflowRules";

const ACQUIRE = "Margin Acquire landing page";
const lead = (over: Record<string, unknown> = {}) => ({
  first_name: "Jane", last_name: "Sample", email: "jane@example.com", loan_purpose: null, status: "new", wip_status: null, source: ACQUIRE, metadata: {}, ...over,
});
const enrolled = (context: Record<string, unknown> = {}) => ({ enrolled_at: "2026-12-10T00:00:00Z", context: { status: "new", wip_status: null, invitee_uri: null, ...context } });
const BOOKING = { calendly_invitee_uri: "inv-1", calendly_booked_at: "2026-12-10T01:00:00Z", calendly_start_time: "2026-12-15T03:00:00Z" };

describe("workflow booking state", () => {
  it("is booked through Calendly or by a hand move to Meeting Booked", () => {
    expect(isBooked(lead())).toBe(false);
    expect(isBooked(lead({ metadata: BOOKING }))).toBe(true);
    expect(isBooked(lead({ wip_status: "meeting_booked" }))).toBe(true);
  });
  it("is not booked once cancelled or marked a no-show", () => {
    expect(hasLiveBooking(lead({ metadata: { ...BOOKING, calendly_canceled_at: "2026-12-11T00:00:00Z" } }))).toBe(false);
    expect(isBooked(lead({ wip_status: "meeting_booked", metadata: { ...BOOKING, calendly_no_show_at: "2026-12-15T04:00:00Z" } }))).toBe(false);
  });
});

describe("workflow entry and exit", () => {
  it("matches the entry filter exactly", () => {
    expect(entryMatches({ source: ACQUIRE }, lead())).toBe(true);
    expect(entryMatches({ source: ACQUIRE }, lead({ source: "Referral" }))).toBe(false);
    expect(entryMatches({}, lead({ source: null }))).toBe(true);
  });
  it("an opt-out always ends the enrollment", () => {
    expect(exitReason([], lead(), enrolled(), true)).toBe("opted_out");
    expect(exitReason([{ type: "booked" }], lead(), enrolled(), false)).toBeNull();
  });
  it("exits when booked, and when the status is one of the listed ones", () => {
    const exits = [{ type: "booked" }, { type: "status_in", values: ["parked", "lost/archived"] }];
    expect(exitReason(exits, lead({ metadata: BOOKING }), enrolled(), false)).toBe("booked");
    expect(exitReason(exits, lead({ status: "lost/archived" }), enrolled(), false)).toBe("status_in:lost/archived");
    expect(exitReason(exits, lead({ status: "following_up" }), enrolled(), false)).toBeNull();
  });
  it("pre-call reminders stop when the booking is cancelled", () => {
    const exits = [{ type: "booking_canceled" }];
    expect(exitReason(exits, lead({ wip_status: "meeting_booked", metadata: BOOKING }), enrolled(), false)).toBeNull();
    expect(exitReason(exits, lead({ metadata: { ...BOOKING, calendly_canceled_at: "2026-12-11T00:00:00Z" } }), enrolled(), false)).toBe("booking_canceled");
  });
  it("recovery stops only for a booking made after it began", () => {
    const exits = [{ type: "booked_after_enrollment" }];
    const cancelled = { ...BOOKING, calendly_canceled_at: "2026-12-09T23:59:00Z" };
    expect(exitReason(exits, lead({ metadata: cancelled }), enrolled({ invitee_uri: "inv-1" }), false)).toBeNull();
    // A no-show keeps the lead in Meeting Booked; that old booking must not count as a new one.
    expect(exitReason(exits, lead({ wip_status: "meeting_booked", metadata: { ...BOOKING, calendly_no_show_at: "2026-12-15T04:00:00Z" } }),
      enrolled({ invitee_uri: "inv-1", wip_status: "meeting_booked" }), false)).toBeNull();
    // A reschedule: the new booking's Calendly time can be earlier than our enrollment, so the new invitee is what counts.
    expect(exitReason(exits, lead({ metadata: { ...BOOKING, calendly_invitee_uri: "inv-2", calendly_booked_at: "2026-12-09T23:59:30Z" } }),
      enrolled({ invitee_uri: "inv-1" }), false)).toBe("booked_after_enrollment");
    expect(exitReason(exits, lead({ wip_status: "meeting_booked" }), enrolled(), false)).toBe("booked_after_enrollment");
  });
  it("stage moved forward ignores the workflow's own stage change", () => {
    const exits = [{ type: "stage_moved_forward" }];
    expect(exitReason(exits, lead({ status: "parked" }), enrolled({ status: "parked" }), false)).toBeNull();
    expect(exitReason(exits, lead({ status: "following_up" }), enrolled({ status: "parked" }), false)).toBe("stage_moved_forward");
    expect(exitReason(exits, lead({ wip_status: "pipeline" }), enrolled(), false)).toBe("stage_moved_forward");
    // The worker records its own move in the context, so the same status no longer looks like a change.
    expect(exitReason(exits, lead({ status: "parked" }), enrolled({ status: "parked" }), false)).toBeNull();
  });
  it("No Show workflow stays until the lead rebooks, moves stage, is parked or opts out", () => {
    const exits = [{ type: "booked_after_enrollment" }, { type: "stage_moved_forward" }, { type: "status_in", values: ["parked", "lost/archived"] }, { type: "opted_out" }];
    const run = enrolled({ status: "new", wip_status: "no_show", invitee_uri: "inv-1" });
    const missed = { ...BOOKING, calendly_booked_at: "2026-12-08T01:00:00Z" };
    const at = (over: Record<string, unknown> = {}) => lead({ wip_status: "no_show", metadata: missed, ...over });
    expect(exitReason(exits, at(), run, false)).toBeNull();
    // A hand move back to Meeting Booked ends the run; the rebooking exit is listed first, so it names the reason.
    expect(exitReason(exits, at({ wip_status: "meeting_booked" }), run, false)).toBe("booked_after_enrollment");
    expect(exitReason([{ type: "stage_moved_forward" }], at({ wip_status: "meeting_booked" }), run, false)).toBe("stage_moved_forward");
    expect(exitReason(exits, at({ wip_status: "lodged" }), run, false)).toBe("stage_moved_forward");
    expect(exitReason(exits, at({ metadata: { ...missed, calendly_invitee_uri: "inv-2", calendly_booked_at: "2026-12-11T00:00:00Z" } }), run, false)).toBe("booked_after_enrollment");
    // Parking also changes the status, so the earlier-listed stage exit names the reason; the status exit alone agrees.
    expect(exitReason(exits, at({ status: "parked" }), run, false)).toBe("stage_moved_forward");
    expect(exitReason(exits.slice(2), at({ status: "parked" }), run, false)).toBe("status_in:parked");
    expect(exitReason(exits, at(), run, true)).toBe("opted_out");
  });
  it("checks conditions", () => {
    expect(conditionPasses({ check: "not_booked" }, lead())).toBe(true);
    expect(conditionPasses({ check: "not_booked" }, lead({ metadata: BOOKING }))).toBe(false);
    expect(conditionPasses({ check: "booked" }, lead({ metadata: BOOKING }))).toBe(true);
    expect(conditionPasses({ check: "status_in", values: ["new"] }, lead())).toBe(true);
  });
});

describe("workflow timing", () => {
  const start = Date.parse("2026-12-10T00:00:00Z");
  it("works out fixed waits", () => {
    expect(waitTarget({ amount: 8, unit: "minutes" }, start, null)).toBe(start + 8 * 60_000);
    expect(waitTarget({ amount: 2, unit: "hours" }, start, null)).toBe(start + 2 * 3_600_000);
    expect(waitTarget({ amount: 3, unit: "days" }, start, null)).toBe(start + 3 * 86_400_000);
  });
  it("works out waits before the call, and has none without a call time", () => {
    const call = "2026-12-15T03:00:00Z";
    expect(waitTarget({ relative_to: "call_time", offset_minutes: -1440 }, start, call)).toBe(Date.parse("2026-12-14T03:00:00Z"));
    expect(waitTarget({ relative_to: "call_time", offset_minutes: -60 }, start, call)).toBe(Date.parse("2026-12-15T02:00:00Z"));
    expect(waitTarget({ relative_to: "call_time", offset_minutes: -60 }, start, null)).toBeNull();
  });
  it("formats call times in Melbourne time", () => {
    expect(formatMelbourne("2026-12-15T03:00:00Z")).toBe("Tue 15 Dec, 2:00pm AEDT");
    expect(formatMelbourne("2026-06-15T23:30:00Z")).toBe("Tue 16 Jun, 9:30am AEST");
    expect(formatMelbourne(null)).toBe("");
  });
  it("holds emails between 9pm and 7am Melbourne time until 7am", () => {
    const day = Date.parse("2026-12-15T03:00:00Z"); // 2pm AEDT
    expect(afterQuietHours(day)).toBe(day);
    expect(afterQuietHours(Date.parse("2026-12-15T10:30:20Z"))).toBe(Date.parse("2026-12-15T20:00:00Z")); // 9:30pm -> 7am next day
    expect(afterQuietHours(Date.parse("2026-12-15T17:15:00Z"))).toBe(Date.parse("2026-12-15T20:00:00Z")); // 4:15am -> 7am
    expect(afterQuietHours(Date.parse("2026-12-15T09:59:00Z"))).toBe(Date.parse("2026-12-15T09:59:00Z")); // 8:59pm
    expect(afterQuietHours(Date.parse("2026-12-15T20:00:00Z"))).toBe(Date.parse("2026-12-15T20:00:00Z")); // 7:00am
  });
});

describe("workflow emails", () => {
  it("uses the fallbacks for missing details", () => {
    const values = mergeValues(lead({ first_name: "Unknown", last_name: null }), null);
    expect(values).toMatchObject({
      first_name: "there", last_name: "", loan_purpose: "your property plans", booking_link: "https://calendly.com/marginfinance/20min", broker_name: "Damian",
    });
    expect(mergeValues(lead({ metadata: BOOKING }), "Damian Medici")).toMatchObject({ call_time: "Tue 15 Dec, 2:00pm AEDT", broker_name: "Damian Medici" });
  });
  it("uses the Margin Acquire booking page only for workflows that take Acquire leads", () => {
    expect(DEFAULT_BOOKING_LINK).toBe("https://calendly.com/marginfinance/20min");
    expect(ACQUIRE_BOOKING_LINK).toBe("https://calendly.com/marginfinance/margin-acquire-property-strategy-call");
    expect(bookingLinkForWorkflow({ source: ACQUIRE })).toBe(ACQUIRE_BOOKING_LINK);
    expect(bookingLinkForWorkflow({ source: "  margin ACQUIRE landing page " })).toBe(ACQUIRE_BOOKING_LINK);
    for (const filter of [{}, null, undefined, "Margin Acquire landing page", [], { source: "Referral" }, { source: "Margin Acquire landing page 2" }, { source: 5 }, { status: ACQUIRE }]) {
      expect(bookingLinkForWorkflow(filter), JSON.stringify(filter)).toBe(DEFAULT_BOOKING_LINK);
    }
  });
  it("keeps the usual booking link unless one is passed in", () => {
    expect(mergeValues(lead(), "Damian").booking_link).toBe(DEFAULT_BOOKING_LINK);
    expect(mergeValues(lead(), "Damian", undefined).booking_link).toBe(DEFAULT_BOOKING_LINK);
    expect(mergeValues(lead(), "Damian", "").booking_link).toBe(DEFAULT_BOOKING_LINK);
    expect(mergeValues(lead(), "Damian", ACQUIRE_BOOKING_LINK).booking_link).toBe(ACQUIRE_BOOKING_LINK);
    expect(sampleValuesFor({ source: ACQUIRE }).booking_link).toBe(ACQUIRE_BOOKING_LINK);
    expect(sampleValuesFor({}).booking_link).toBe(DEFAULT_BOOKING_LINK);
    expect(SAMPLE_VALUES.booking_link).toBe(DEFAULT_BOOKING_LINK);
  });
  it("fills merge tags and leaves unknown ones visible", () => {
    expect(renderText("Hi {{first_name}} {{ last_name }} {{nope}}", { first_name: "Jane", last_name: "S" })).toBe("Hi Jane S {{nope}}");
  });
  it("escapes merge values and message text in the HTML", () => {
    const html = renderEmailHtml("Hi {{first_name}},\n<b>bold</b>\n{{booking_link}}", { first_name: '<script>alert("x")</script>', booking_link: "https://calendly.com/marginfinance/20min" }, "https://example.test/u?t=1&x=2");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>bold</b>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain('<a href="https://calendly.com/marginfinance/20min"');
    expect(html).toContain("Hi &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;,<br>");
    expect(html).toContain('href="https://example.test/u?t=1&amp;x=2"');
    expect(html).toContain("Unsubscribe");
  });
});

describe("workflow saving rules", () => {
  it("never keeps settings a step type does not understand, and has no SMS step", () => {
    expect(cleanStepConfig("email", { subject: " Hello ", body: "Body", channel: "sms", to: "x" })).toEqual({ subject: "Hello", body: "Body" });
    expect(cleanStepConfig("wait", { relative_to: "call_time", offset_minutes: -60 })).toEqual({ relative_to: "call_time", offset_minutes: -60, skip_next_if_past: true });
    expect(cleanStepConfig("wait", { amount: 2, unit: "weeks" })).toEqual({ amount: 2, unit: "minutes" });
    expect(cleanStepConfig("set_stage", { field: "other", value: "parked" })).toEqual({ field: "status", value: "parked" });
    expect(stepProblems([{ type: "sms" as never, config: {} }])).toEqual(["Step 1: unsupported step type"]);
  });
  it("reports incomplete steps in plain words", () => {
    expect(stepProblems([{ type: "email", config: { subject: "", body: "x" } }, { type: "wait", config: { amount: 0, unit: "days" } }, { type: "create_task", config: {} }]))
      .toEqual(["Step 1: add a subject and a message", "Step 2: enter how long to wait", "Step 3: add a task title"]);
    expect(stepProblems([{ type: "wait", config: { amount: 8, unit: "minutes" } }, { type: "condition", config: { check: "not_booked" } }])).toEqual([]);
  });
  it("cleans triggers and exit conditions", () => {
    expect(cleanTriggerConfig("inactivity", { statuses: ["parked", 3], days: 1000, x: 1 })).toEqual({ statuses: ["parked"], days: 365 });
    expect(cleanTriggerConfig("booking_canceled", {})).toEqual({ events: ["canceled", "no_show"] });
    expect(cleanTriggerConfig("lead_created", { anything: true })).toEqual({});
    expect(cleanExitConditions([{ type: "booked" }, { type: "booked" }, { type: "bogus" }, { type: "status_in", values: ["parked"] }]))
      .toEqual([{ type: "booked" }, { type: "status_in", values: ["parked"] }]);
  });
  it("keeps a running lead on its step when steps are edited", () => {
    expect(remapPosition(["a", "b", "c"], ["x", "a", "b", "c"], 1)).toBe(2);
    expect(remapPosition(["a", "b", "c"], ["a", "c"], 1)).toBe(1);
    expect(remapPosition(["a", "b"], ["a", "b"], 2)).toBe(2);
  });
});

describe("workflow dry run", () => {
  const steps: WorkflowStep[] = [
    { position: 0, type: "wait", config: { amount: 8, unit: "minutes" } },
    { position: 1, type: "condition", config: { check: "not_booked", on_false: "exit" } },
    { position: 2, type: "email", config: { subject: "Hi {{first_name}}", body: "Book: {{booking_link}}" } },
    { position: 3, type: "set_stage", config: { field: "status", value: "following_up" } },
    { position: 4, type: "create_task", config: { title: "Call lead", due_in_hours: 2 } },
  ];
  const workflow = { entry_filter: { source: ACQUIRE }, exit_conditions: [{ type: "booked" }, { type: "opted_out" }] };
  const nowMs = Date.parse("2026-12-15T03:00:00Z");
  it("walks every step for an unbooked lead", () => {
    const rows = dryRun({ workflow, steps, lead: lead(), optedOut: false, nowMs });
    expect(rows.map(row => [row.type, row.status])).toEqual([["wait", "would_run"], ["condition", "would_run"], ["email", "would_run"], ["set_stage", "would_run"], ["create_task", "would_run"], ["end", "info"]]);
    expect(rows[2]).toMatchObject({ subject: "Hi Jane", body: "Book: https://calendly.com/marginfinance/margin-acquire-property-strategy-call", at: "2026-12-15T03:08:00.000Z" });
  });
  it("previews the usual booking link for a workflow that is not Acquire-only", () => {
    for (const entry_filter of [{}, null, { source: "Referral" }]) {
      const rows = dryRun({ workflow: { ...workflow, entry_filter }, steps, lead: lead({ source: "Referral" }), optedOut: false, nowMs });
      expect(rows.find(row => row.type === "email")).toMatchObject({ body: "Book: https://calendly.com/marginfinance/20min" });
    }
  });
  it("stops at once for a booked or opted-out lead, and flags a lead outside the filter", () => {
    expect(dryRun({ workflow, steps, lead: lead({ metadata: BOOKING }), optedOut: false, nowMs })[0]).toMatchObject({ status: "exit", detail: expect.stringContaining("booked") });
    expect(dryRun({ workflow, steps, lead: lead(), optedOut: true, nowMs })[0]).toMatchObject({ status: "exit", detail: expect.stringContaining("opted_out") });
    expect(dryRun({ workflow, steps, lead: lead({ source: "Referral" }), optedOut: false, nowMs })[0]).toMatchObject({ type: "trigger", status: "info" });
  });
  it("skips a reminder whose time has passed and sends the later one on time, even at night", () => {
    const reminders: WorkflowStep[] = [
      { position: 0, type: "wait", config: { relative_to: "call_time", offset_minutes: -1440, skip_next_if_past: true } },
      { position: 1, type: "email", config: { subject: "Tomorrow", body: "x" } },
      { position: 2, type: "wait", config: { relative_to: "call_time", offset_minutes: -60, skip_next_if_past: true } },
      { position: 3, type: "email", config: { subject: "In an hour", body: "x" } },
    ];
    // Call at 6:30am Melbourne, booked 10 hours before: the day-before reminder is skipped, the hour-before one goes at 5:30am.
    const call = "2026-12-15T19:30:00Z";
    const rows = dryRun({ workflow: { exit_conditions: [] }, steps: reminders, lead: lead({ metadata: { ...BOOKING, calendly_start_time: call } }), optedOut: false, nowMs: Date.parse("2026-12-15T09:30:00Z") });
    expect(rows.map(row => [row.position, row.status])).toEqual([[0, "skipped"], [1, "skipped"], [2, "would_run"], [3, "would_run"], [4, "info"]]);
    expect(rows[3].at).toBe("2026-12-15T18:30:00.000Z");
  });
  it("holds an ordinary email until 7am", () => {
    const rows = dryRun({ workflow: { exit_conditions: [] }, steps: [{ position: 0, type: "email", config: { subject: "s", body: "b" } }], lead: lead(), optedOut: false, nowMs: Date.parse("2026-12-15T12:00:00Z") });
    expect(rows[0].at).toBe("2026-12-15T20:00:00.000Z");
  });
});

describe("seeded Margin Acquire workflows", () => {
  const sql = readFileSync("drizzle/migrations/0024_email_workflow_engine.sql", "utf8");
  it("seeds four workflows, all switched off, with no SMS step", () => {
    const inserts = sql.split("INSERT INTO public.workflows(").slice(1);
    expect(inserts).toHaveLength(4);
    for (const insert of inserts) expect(insert).toMatch(/\$wft\$, false, '/);
    expect(sql).toContain("active boolean NOT NULL DEFAULT false");
    expect(sql).toContain("CHECK (type IN ('wait','email','condition','set_stage','create_task'))");
    expect(sql.toLowerCase()).not.toMatch(/'sms'/);
  });
});

describe("seeded No Show workflow", () => {
  const sql = readFileSync("drizzle/migrations/0025_no_show_stage_and_workflow.sql", "utf8");
  const steps = [...sql.matchAll(/^ \((\d+), '(\w+)', \$wfj\$(.*)\$wfj\$::jsonb\)/gm)]
    .map(match => ({ position: Number(match[1]), type: match[2] as "wait" | "email", config: JSON.parse(match[3]) as Record<string, unknown> }));
  it("is switched off and every step passes the saving rules", () => {
    expect(sql.split("INSERT INTO public.workflows(")).toHaveLength(2);
    expect(sql).toMatch(/\$wft\$, false, 'stage_changed', \$wfj\$\{"to_wip_status": "no_show"\}/);
    expect(steps.map(step => step.type)).toEqual(["wait", "email", "wait", "email", "wait", "email"]);
    expect(stepProblems(steps)).toEqual([]);
    expect(sql.toLowerCase()).not.toMatch(/'sms'/);
  });
  it("uses statement subjects and never the plain booked exit", () => {
    const subjects = steps.filter(step => step.type === "email").map(step => String(step.config.subject));
    expect(subjects).toEqual(["Sorry we missed you", "Your Property Strategy Call spot is still open", "A last note before I close your file for now"]);
    for (const subject of subjects) expect(subject).not.toContain("?");
    expect(sql).not.toContain('{"type": "booked"}');
    expect(steps.some(step => (step.type as string) === "condition")).toBe(false);
  });
});

describe("workflow branding", () => {
  it("brands Margin Acquire workflows as Margin and everything else as Margin Finance", () => {
    expect(brandForWorkflow("Margin Acquire — Pre-Call Show-Up")).toEqual({ brand_name: "Margin", from: "Margin <notifications@margin.com.au>" });
    expect(brandForWorkflow("  margin ACQUIRE follow-up ")).toEqual({ brand_name: "Margin", from: "Margin <notifications@margin.com.au>" });
    for (const name of ["Refinance nurture", "New Margin Acquire test", "Margin Finance welcome", "", null, undefined]) {
      expect(brandForWorkflow(name)).toEqual({ brand_name: "Margin Finance", from: "Margin Finance <notifications@margin.com.au>" });
    }
  });
  it("renders the header and footer for each brand, defaulting to Margin Finance", () => {
    const standard = renderEmailHtml("Hi", {});
    expect(standard).toContain(">Margin Finance</div>");
    expect(standard).toContain("You're receiving this because you enquired with Margin Finance.<br>");
    const acquire = renderEmailHtml("Hi", {}, undefined, brandForWorkflow("Margin Acquire — No Show").brand_name);
    expect(acquire).toContain(">Margin</div>");
    expect(acquire).toContain("You're receiving this because you enquired with Margin.<br>");
    expect(acquire).not.toContain("Margin Finance");
  });
});

describe("workflow email attachments", () => {
  const pdf = (over: Record<string, unknown> = {}) => ({ name: "Guide.pdf", bucket: "workflow-attachments", path: "margin-acquire/Guide.pdf", contentType: "application/pdf", ...over });
  it("keeps a valid PDF attachment on an email step and nothing else", () => {
    expect(cleanStepConfig("email", { subject: "S", body: "B", attachments: [{ ...pdf(), size: 5, url: "x" }] }))
      .toEqual({ subject: "S", body: "B", attachments: [pdf()] });
    expect(cleanStepConfig("email", { subject: "S", body: "B", attachments: [] })).toEqual({ subject: "S", body: "B" });
    expect(cleanStepConfig("wait", { amount: 1, unit: "days", attachments: [pdf()] })).toEqual({ amount: 1, unit: "days" });
    expect(stepProblems([{ type: "email", config: { subject: "S", body: "B", attachments: [pdf()] } }])).toEqual([]);
  });
  it("drops anything that is not a PDF in the workflow store with a safe path and name", () => {
    const bad = [
      pdf({ contentType: "image/png" }), pdf({ bucket: "client-documents" }), pdf({ path: "../secret.pdf" }), pdf({ path: "a/../b.pdf" }),
      pdf({ path: "/abs.pdf" }), pdf({ path: "a//b.pdf" }), pdf({ path: "a b.pdf" }), pdf({ path: "folder/" }), pdf({ path: 5 }),
      pdf({ name: "" }), pdf({ name: "x".repeat(121) }), pdf({ name: "a/b.pdf" }), "text", null,
    ];
    expect(cleanAttachments(bad)).toEqual([]);
    expect(cleanAttachments("nope")).toEqual([]);
    expect(cleanStepConfig("email", { subject: "S", body: "B", attachments: [...bad, pdf()] }).attachments).toEqual([pdf()]);
  });
  it("keeps at most three, without repeats", () => {
    const many = [1, 1, 2, 3, 4, 5].map(n => pdf({ path: `b/${n}.pdf` }));
    expect(cleanAttachments(many).map(a => a.path)).toEqual(["b/1.pdf", "b/2.pdf", "b/3.pdf"]);
  });
  it("makes a readable name and a safe storage name from an uploaded file", () => {
    expect(attachmentNames("My Guide (v2).PDF")).toEqual({ name: "My Guide (v2).pdf", segment: "My-Guide-v2.pdf" });
    expect(attachmentNames('../..\\"<x>')).toEqual({ name: "....x.pdf", segment: "x.pdf" });
    const made = attachmentNames("x".repeat(300) + ".pdf");
    expect(cleanAttachments([pdf({ name: made.name, path: `b/u/${made.segment}` })])).toHaveLength(1);
  });
});

describe("Pre-Call Show-Up with the Pre-Call Guide step", () => {
  const guide = { name: "Margin-Acquire-Pre-Call-Guide.pdf", bucket: "workflow-attachments", path: "margin-acquire/Margin-Acquire-Pre-Call-Guide.pdf", contentType: "application/pdf" };
  const steps: WorkflowStep[] = [
    { type: "email", config: { subject: "Locked in", body: "B" } },
    { type: "wait", config: { amount: 15, unit: "minutes" } },
    { type: "email", config: { subject: "Guide", body: "Before {{call_time}}", attachments: [guide] } },
    { type: "wait", config: { relative_to: "call_time", offset_minutes: -1440, skip_next_if_past: true } },
    { type: "email", config: { subject: "Tomorrow", body: "B" } },
    { type: "wait", config: { relative_to: "call_time", offset_minutes: -60, skip_next_if_past: true } },
    { type: "email", config: { subject: "In an hour", body: "B" } },
  ].map((step, position) => ({ ...step, position } as WorkflowStep));
  const workflow = { entry_filter: { source: ACQUIRE }, exit_conditions: [{ type: "booking_canceled" }, { type: "opted_out" }] };
  const now = Date.parse("2026-12-14T01:00:00Z"); // midday Monday in Melbourne
  const run = (start: string) => dryRun({
    workflow, steps, optedOut: false, nowMs: now,
    lead: lead({ wip_status: "meeting_booked", metadata: { calendly_invitee_uri: "inv-1", calendly_booked_at: new Date(now).toISOString(), calendly_start_time: start } }),
  }).map(row => [row.position, row.type, row.status, row.at]);

  it("sends all four emails for a call three days out", () => {
    expect(run("2026-12-17T01:00:00Z")).toEqual([
      [0, "email", "would_run", "2026-12-14T01:00:00.000Z"],
      [1, "wait", "would_run", "2026-12-14T01:15:00.000Z"],
      [2, "email", "would_run", "2026-12-14T01:15:00.000Z"],
      [3, "wait", "would_run", "2026-12-16T01:00:00.000Z"],
      [4, "email", "would_run", "2026-12-16T01:00:00.000Z"],
      [5, "wait", "would_run", "2026-12-17T00:00:00.000Z"],
      [6, "email", "would_run", "2026-12-17T00:00:00.000Z"],
      [7, "end", "info", "2026-12-17T00:00:00.000Z"],
    ]);
  });
  it("skips only the day-before reminder for a call three hours out", () => {
    expect(run("2026-12-14T04:00:00Z")).toEqual([
      [0, "email", "would_run", "2026-12-14T01:00:00.000Z"],
      [1, "wait", "would_run", "2026-12-14T01:15:00.000Z"],
      [2, "email", "would_run", "2026-12-14T01:15:00.000Z"],
      [3, "wait", "skipped", "2026-12-14T01:15:00.000Z"],
      [4, "email", "skipped", "2026-12-14T01:15:00.000Z"],
      [5, "wait", "would_run", "2026-12-14T03:00:00.000Z"],
      [6, "email", "would_run", "2026-12-14T03:00:00.000Z"],
      [7, "end", "info", "2026-12-14T03:00:00.000Z"],
    ]);
  });
  it("names the attached file in the dry run", () => {
    const row = dryRun({ workflow, steps, optedOut: false, nowMs: now, lead: lead({ wip_status: "meeting_booked", metadata: { calendly_booked_at: new Date(now).toISOString(), calendly_start_time: "2026-12-17T01:00:00Z" } }) })[2];
    expect(row.detail).toContain("with Margin-Acquire-Pre-Call-Guide.pdf attached");
  });
});
