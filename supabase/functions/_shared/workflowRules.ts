// Pure rules for the email workflow engine. No Deno, database or network access here, so the
// worker, the builder function, the builder screen and the test suite all share one implementation.

export const TRIGGER_TYPES = ["lead_created", "stage_changed", "booking_created", "booking_canceled", "inactivity"] as const;
export const STEP_TYPES = ["wait", "email", "condition", "set_stage", "create_task"] as const;
export const EXIT_TYPES = ["booked", "booked_after_enrollment", "booking_canceled", "status_in", "stage_moved_forward", "opted_out"] as const;
export const CONDITION_CHECKS = ["not_booked", "booked", "status_in"] as const;
export const MERGE_TAGS = ["first_name", "last_name", "loan_purpose", "booking_link", "call_time", "broker_name"] as const;
export const DEFAULT_BOOKING_LINK = "https://calendly.com/marginfinance/20min";
export const ACQUIRE_BOOKING_LINK = "https://calendly.com/marginfinance/margin-acquire-property-strategy-call";
/** Lead source of the Margin Acquire landing page (the same value the Calendly and Webflow functions use). */
export const ACQUIRE_LEAD_SOURCE = "Margin Acquire landing page";
/** {{booking_link}} for a workflow: the Margin Acquire page when the workflow only takes Acquire leads. */
export function bookingLinkForWorkflow(entryFilter: unknown): string {
  const source = entryFilter && typeof entryFilter === "object" && !Array.isArray(entryFilter) ? (entryFilter as Record<string, unknown>).source : null;
  return typeof source === "string" && source.trim().toLowerCase() === ACQUIRE_LEAD_SOURCE.toLowerCase() ? ACQUIRE_BOOKING_LINK : DEFAULT_BOOKING_LINK;
}
export const MEETING_BOOKED = "meeting_booked";
export const QUIET_START_HOUR = 21;
export const QUIET_END_HOUR = 7;
export const MAX_STEPS = 40;
export const ATTACHMENT_BUCKET = "workflow-attachments";
export const MAX_ATTACHMENTS = 3;
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const NOTIFICATIONS_ADDRESS = "notifications@margin.com.au";

export type TriggerType = typeof TRIGGER_TYPES[number];
export type StepType = typeof STEP_TYPES[number];
export type ExitType = typeof EXIT_TYPES[number];
export type MergeTag = typeof MERGE_TAGS[number];
export interface ExitCondition { type: ExitType; values?: string[] }
export interface WorkflowStep { id?: string; position: number; type: StepType; config: Record<string, unknown> }
export interface LeadState {
  first_name?: string | null; last_name?: string | null; email?: string | null; loan_purpose?: string | null;
  status?: string | null; wip_status?: string | null; source?: string | null; metadata?: unknown;
}
/** A PDF kept in the private workflow-attachments store and sent with an email step. */
export interface EmailAttachment { name: string; bucket: string; path: string; contentType: string }
export interface WorkflowBrand { brand_name: string; from: string }
export interface EnrollmentState { enrolled_at: string; context?: unknown }

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown): string => typeof value === "string" ? value.trim() : "";
const time = (value: unknown): number => { const ms = Date.parse(text(value)); return Number.isFinite(ms) ? ms : NaN; };
const list = (value: unknown): string[] => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

// ---------- Booking state ----------
/** A Calendly booking that has not been cancelled or marked as a no-show. */
export function hasLiveBooking(lead: LeadState): boolean {
  const metadata = record(lead.metadata);
  return !!text(metadata.calendly_booked_at) && !text(metadata.calendly_canceled_at) && !text(metadata.calendly_no_show_at);
}
/** Booked through Calendly, or moved to Meeting Booked by hand (unless that meeting was marked a no-show). */
export function isBooked(lead: LeadState): boolean {
  return hasLiveBooking(lead) || (lead.wip_status === MEETING_BOOKED && !text(record(lead.metadata).calendly_no_show_at));
}
export function callTime(lead: LeadState): string | null {
  const value = text(record(lead.metadata).calendly_start_time);
  return Number.isFinite(time(value)) ? value : null;
}

// ---------- Entry and exit ----------
/** Every key in the filter must equal the lead's value, the same containment test the database trigger uses. */
export function entryMatches(filter: unknown, lead: LeadState): boolean {
  return Object.entries(record(filter)).every(([key, wanted]) => (lead as Record<string, unknown>)[key] === wanted);
}

/** The first exit condition the lead now meets, or null. An opt-out always ends the enrollment. */
export function exitReason(conditions: unknown, lead: LeadState, enrollment: EnrollmentState, optedOut: boolean): string | null {
  if (optedOut) return "opted_out";
  const context = record(enrollment.context);
  const metadata = record(lead.metadata);
  for (const raw of Array.isArray(conditions) ? conditions : []) {
    const condition = record(raw);
    switch (condition.type) {
      case "booked":
        if (isBooked(lead)) return "booked";
        break;
      case "booked_after_enrollment": {
        // A different booking from the one on file at enrollment, one made since, or a hand move back to Meeting Booked.
        const newBooking = text(metadata.calendly_invitee_uri) !== text(context.invitee_uri)
          || time(metadata.calendly_booked_at) > time(enrollment.enrolled_at);
        const movedBack = lead.wip_status === MEETING_BOOKED && context.wip_status !== MEETING_BOOKED;
        if ((hasLiveBooking(lead) && newBooking) || (isBooked(lead) && movedBack)) return "booked_after_enrollment";
        break;
      }
      case "booking_canceled":
        if (!isBooked(lead)) return "booking_canceled";
        break;
      case "status_in":
        if (lead.status && list(condition.values).includes(lead.status)) return `status_in:${lead.status}`;
        break;
      case "stage_moved_forward":
        // Compared with the stage recorded at enrollment; the workflow's own set-stage step updates that record.
        if (lead.wip_status && lead.wip_status !== (context.wip_status ?? null)) return "stage_moved_forward";
        if ((lead.status ?? null) !== (context.status ?? null)) return "stage_moved_forward";
        break;
    }
  }
  return null;
}

export function conditionPasses(config: unknown, lead: LeadState): boolean {
  const { check, values } = record(config);
  if (check === "booked") return isBooked(lead);
  if (check === "status_in") return !!lead.status && list(values).includes(lead.status);
  return !isBooked(lead);
}

// ---------- Time ----------
const UNIT_MS = { minutes: 60_000, hours: 3_600_000, days: 86_400_000 } as const;
export const isCallTimeWait = (config: unknown) => record(config).relative_to === "call_time";

/** When a wait ends (ms), or null for a call-time wait on a lead with no call time. */
export function waitTarget(config: unknown, startMs: number, callTimeIso: string | null): number | null {
  const c = record(config);
  if (isCallTimeWait(c)) {
    const call = time(callTimeIso);
    return Number.isFinite(call) ? call + (Number(c.offset_minutes) || 0) * 60_000 : null;
  }
  const unit = UNIT_MS[c.unit as keyof typeof UNIT_MS] ?? UNIT_MS.minutes;
  return startMs + Math.max(0, Number(c.amount) || 0) * unit;
}

function melbourneParts(date: Date): Record<string, string> {
  const parts = new Intl.DateTimeFormat("en-AU", {
    timeZone: "Australia/Melbourne", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
    hourCycle: "h23", timeZoneName: "short",
  }).formatToParts(date);
  return Object.fromEntries(parts.map(part => [part.type, part.value]));
}

/** "Tue 15 Dec, 2:00pm AEDT" in Melbourne time. */
export function formatMelbourne(iso: string | null | undefined): string {
  const date = new Date(iso ?? "");
  if (!iso || Number.isNaN(date.getTime())) return "";
  const p = melbourneParts(date);
  const hour = Number(p.hour) % 24;
  return `${p.weekday} ${p.day} ${p.month.slice(0, 3)}, ${hour % 12 || 12}:${p.minute}${hour < 12 ? "am" : "pm"} ${p.timeZoneName}`;
}

/** Emails wait until 7am Melbourne time when they fall between 9pm and 7am; otherwise the time is returned unchanged. */
export function afterQuietHours(ms: number): number {
  const p = melbourneParts(new Date(ms));
  const hour = Number(p.hour) % 24;
  const minute = Number(p.minute);
  if (hour >= QUIET_END_HOUR && hour < QUIET_START_HOUR) return ms;
  const hoursLeft = hour >= QUIET_START_HOUR ? 24 - hour + QUIET_END_HOUR : QUIET_END_HOUR - hour;
  return Math.floor(ms / 60_000) * 60_000 + (hoursLeft * 60 - minute) * 60_000;
}

// ---------- Email ----------
/** Margin Acquire workflows are branded "Margin"; every other workflow stays "Margin Finance". */
export function brandForWorkflow(name: unknown): WorkflowBrand {
  const brand_name = /^margin acquire/i.test(text(name)) ? "Margin" : "Margin Finance";
  return { brand_name, from: `${brand_name} <${NOTIFICATIONS_ADDRESS}>` };
}

const SAFE_PATH = /^[A-Za-z0-9][A-Za-z0-9._\-/]{0,299}$/;
const BAD_NAME = /[\u0000-\u001f\\/"<>]/;
/** Only PDFs in the workflow-attachments store, with a plain file name and a safe path, at most three. Anything else is dropped. */
export function cleanAttachments(value: unknown): EmailAttachment[] {
  const kept: EmailAttachment[] = [];
  for (const raw of Array.isArray(value) ? value : []) {
    if (kept.length >= MAX_ATTACHMENTS) break;
    const a = record(raw);
    const name = text(a.name);
    const path = typeof a.path === "string" ? a.path : "";
    if (!name || name.length > 120 || BAD_NAME.test(name)) continue;
    if (a.bucket !== ATTACHMENT_BUCKET || a.contentType !== "application/pdf") continue;
    if (!SAFE_PATH.test(path) || path.includes("..") || path.includes("//") || path.endsWith("/")) continue;
    if (kept.some(item => item.path === path)) continue;
    kept.push({ name, bucket: ATTACHMENT_BUCKET, path, contentType: "application/pdf" });
  }
  return kept;
}
/** The name a client sees on the attachment, and the safe last part of its storage path. */
export function attachmentNames(fileName: string): { name: string; segment: string } {
  const base = fileName.replace(/[\u0000-\u001f\\/"<>]/g, "").trim().replace(/\.pdf$/i, "").slice(0, 110).trim() || "Attachment";
  const segment = base.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "attachment";
  return { name: `${base}.pdf`, segment: `${segment}.pdf` };
}
export function mergeValues(lead: LeadState, brokerName?: string | null, bookingLink: string = DEFAULT_BOOKING_LINK): Record<MergeTag, string> {
  const first = text(lead.first_name);
  return {
    first_name: first && first.toLowerCase() !== "unknown" ? first : "there",
    last_name: text(lead.last_name),
    loan_purpose: text(lead.loan_purpose).replace(/_/g, " ").toLowerCase() || "your property plans",
    booking_link: bookingLink || DEFAULT_BOOKING_LINK,
    call_time: formatMelbourne(callTime(lead)) || "the time in your Calendly confirmation",
    broker_name: text(brokerName) || "Damian",
  };
}
export const SAMPLE_VALUES: Record<MergeTag, string> = {
  first_name: "Alex", last_name: "Taylor", loan_purpose: "buying your first home", booking_link: DEFAULT_BOOKING_LINK,
  call_time: "Tue 15 Dec, 2:00pm AEDT", broker_name: "Damian",
};
/** Sample details for previews and test emails, with the booking link the open workflow would really use. */
export function sampleValuesFor(entryFilter: unknown): Record<MergeTag, string> {
  return { ...SAMPLE_VALUES, booking_link: bookingLinkForWorkflow(entryFilter) };
}

const TAG = /\{\{\s*([a-z_]+)\s*\}\}/g;
export function renderText(template: string, values: Record<string, string>): string {
  return template.replace(TAG, (whole, key: string) => key in values ? values[key] : whole);
}
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

/** Plain text with merge tags to simple branded HTML. Everything, merge values included, is escaped. */
export function renderEmailHtml(body: string, values: Record<string, string>, unsubscribeUrl?: string, brandName = "Margin Finance"): string {
  const brand = escapeHtml(brandName);
  const safe = escapeHtml(renderText(body, values))
    .replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)]/g, url => `<a href="${url}" style="color:#c8102e">${url}</a>`)
    .replace(/\r?\n/g, "<br>");
  const footer = unsubscribeUrl
    ? `<a href="${escapeHtml(unsubscribeUrl)}" style="color:#8a8a8a">Unsubscribe from these emails</a>`
    : "Unsubscribe link appears here";
  return `<!doctype html><html><body style="margin:0;padding:0;background:#ffffff;font-family:Poppins,Arial,Helvetica,sans-serif;color:#1a1a1a">`
    + `<div style="max-width:560px;margin:0 auto;padding:32px 24px">`
    + `<div style="font-weight:700;font-size:18px;letter-spacing:-0.01em;padding-bottom:20px;border-bottom:2px solid #c8102e">${brand}</div>`
    + `<div style="font-size:15px;line-height:1.65;padding:24px 0;word-break:break-word;overflow-wrap:anywhere">${safe}</div>`
    + `<div style="font-size:12px;line-height:1.5;color:#8a8a8a;border-top:1px solid #e5e5e5;padding-top:16px">`
    + `You're receiving this because you enquired with ${brand}.<br>${footer}</div></div></body></html>`;
}
export function renderEmailText(body: string, values: Record<string, string>, unsubscribeUrl?: string): string {
  return renderText(body, values) + (unsubscribeUrl ? `\n\n--\nUnsubscribe: ${unsubscribeUrl}` : "");
}

// ---------- Validation ----------
/** Plain-language problems that stop a workflow being saved; empty when the steps are sound. */
export function stepProblems(steps: Pick<WorkflowStep, "type" | "config">[]): string[] {
  const problems: string[] = [];
  if (steps.length > MAX_STEPS) problems.push(`A workflow can have at most ${MAX_STEPS} steps`);
  steps.forEach((step, index) => {
    const c = record(step.config);
    const at = `Step ${index + 1}`;
    if (!(STEP_TYPES as readonly string[]).includes(step.type)) problems.push(`${at}: unsupported step type`);
    else if (step.type === "email" && (!text(c.subject) || !text(c.body))) problems.push(`${at}: add a subject and a message`);
    else if (step.type === "wait" && !isCallTimeWait(c) && !(Number(c.amount) > 0 && String(c.unit) in UNIT_MS)) problems.push(`${at}: enter how long to wait`);
    else if (step.type === "wait" && isCallTimeWait(c) && !Number.isFinite(Number(c.offset_minutes))) problems.push(`${at}: enter the time before the call`);
    else if (step.type === "condition" && c.check === "status_in" && !list(c.values).length) problems.push(`${at}: choose at least one status`);
    else if (step.type === "set_stage" && (!["status", "wip_status"].includes(String(c.field)) || !text(c.value))) problems.push(`${at}: choose a stage`);
    else if (step.type === "create_task" && !text(c.title)) problems.push(`${at}: add a task title`);
  });
  return problems;
}

// ---------- Dry run ----------
export interface DryRunRow { position: number; type: string; at: string | null; status: "would_run" | "skipped" | "exit" | "info"; detail: string; subject?: string; body?: string }

/** Walks the steps against a lead as it stands now, with a virtual clock. Nothing is sent or changed. */
export function dryRun(input: {
  workflow: { entry_filter?: unknown; exit_conditions?: unknown }; steps: WorkflowStep[]; lead: LeadState;
  optedOut: boolean; brokerName?: string | null; nowMs?: number;
}): DryRunRow[] {
  const rows: DryRunRow[] = [];
  let clock = input.nowMs ?? Date.now();
  const iso = () => new Date(clock).toISOString();
  const lead = { ...input.lead };
  const enrollment = { enrolled_at: iso(), context: { status: lead.status ?? null, wip_status: lead.wip_status ?? null, invitee_uri: text(record(lead.metadata).calendly_invitee_uri) || null } };
  if (!entryMatches(input.workflow.entry_filter, lead)) rows.push({ position: -1, type: "trigger", at: null, status: "info", detail: "This lead does not match the entry filter, so it would not be enrolled." });
  const steps = [...input.steps].sort((a, b) => a.position - b.position);
  const values = mergeValues(lead, input.brokerName, bookingLinkForWorkflow(input.workflow.entry_filter));
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const c = record(step.config);
    const reason = exitReason(input.workflow.exit_conditions, lead, enrollment, input.optedOut);
    if (reason) { rows.push({ position: i, type: step.type, at: iso(), status: "exit", detail: `Leaves the workflow here: ${reason}` }); return rows; }
    if (step.type === "wait") {
      const target = waitTarget(c, clock, callTime(lead));
      if (target === null || (isCallTimeWait(c) && target <= clock)) {
        const skip = !!c.skip_next_if_past && i + 1 < steps.length;
        rows.push({ position: i, type: "wait", at: iso(), status: "skipped", detail: target === null ? "No call time on this lead" : "That time has already passed" });
        if (skip) { i++; rows.push({ position: i, type: steps[i].type, at: iso(), status: "skipped", detail: "Skipped because its send time has passed" }); }
        continue;
      }
      clock = Math.max(clock, target);
      rows.push({ position: i, type: "wait", at: iso(), status: "would_run", detail: `Waits until ${formatMelbourne(iso())}` });
    } else if (step.type === "email") {
      const reminder = i > 0 && steps[i - 1].type === "wait" && isCallTimeWait(steps[i - 1].config);
      if (!reminder) clock = afterQuietHours(clock);
      const attached = cleanAttachments(c.attachments).map(a => a.name);
      rows.push(text(lead.email)
        ? { position: i, type: "email", at: iso(), status: "would_run", detail: `Email to ${text(lead.email)} at ${formatMelbourne(iso())}${attached.length ? `, with ${attached.join(", ")} attached` : ""}`, subject: renderText(text(c.subject), values), body: renderText(String(c.body ?? ""), values) }
        : { position: i, type: "email", at: iso(), status: "skipped", detail: "This lead has no email address" });
    } else if (step.type === "condition") {
      const pass = conditionPasses(c, lead);
      if (pass) rows.push({ position: i, type: "condition", at: iso(), status: "would_run", detail: `Check "${String(c.check)}" passes` });
      else if (c.on_false === "continue") { rows.push({ position: i, type: "condition", at: iso(), status: "skipped", detail: `Check "${String(c.check)}" fails: the next step is skipped` }); i++; }
      else { rows.push({ position: i, type: "condition", at: iso(), status: "exit", detail: `Check "${String(c.check)}" fails: leaves the workflow` }); return rows; }
    } else if (step.type === "set_stage") {
      const field = c.field === "wip_status" ? "wip_status" : "status";
      lead[field] = text(c.value);
      if (c.clear_meeting_booked && lead.wip_status === MEETING_BOOKED) lead.wip_status = null;
      enrollment.context = { ...enrollment.context, status: lead.status ?? null, wip_status: lead.wip_status ?? null };
      rows.push({ position: i, type: "set_stage", at: iso(), status: "would_run", detail: `Moves the lead to ${text(c.value)}` });
    } else if (step.type === "create_task") {
      rows.push({ position: i, type: "create_task", at: iso(), status: "would_run", detail: `Creates the task "${renderText(text(c.title), values)}"` });
    }
  }
  rows.push({ position: steps.length, type: "end", at: iso(), status: "info", detail: "Workflow complete" });
  return rows;
}

// ---------- Saving ----------
const cap = (value: unknown, max: number) => (typeof value === "string" ? value : "").slice(0, max);
const names = (value: unknown) => list(value).map(item => item.trim().slice(0, 100)).filter(Boolean).slice(0, 30);

/** Keeps only the settings each step type understands, so nothing else is ever stored or run. */
export function cleanStepConfig(type: StepType, config: unknown): Record<string, unknown> {
  const c = record(config);
  switch (type) {
    case "wait":
      return isCallTimeWait(c)
        ? { relative_to: "call_time", offset_minutes: Math.round(Math.min(0, Math.max(-43_200, Number(c.offset_minutes) || 0))), skip_next_if_past: c.skip_next_if_past !== false }
        : { amount: Math.round(Math.min(365, Math.max(0, Number(c.amount) || 0))), unit: String(c.unit) in UNIT_MS ? c.unit : "minutes" };
    case "email": {
      const attachments = cleanAttachments(c.attachments);
      return { subject: cap(c.subject, 200).trim(), body: cap(c.body, 5000), ...(attachments.length ? { attachments } : {}) };
    }
    case "condition": {
      const check = (CONDITION_CHECKS as readonly string[]).includes(String(c.check)) ? String(c.check) : "not_booked";
      return { check, ...(check === "status_in" ? { values: names(c.values) } : {}), on_false: c.on_false === "continue" ? "continue" : "exit" };
    }
    case "set_stage":
      return { field: c.field === "wip_status" ? "wip_status" : "status", value: cap(c.value, 100).trim(), ...(c.clear_meeting_booked ? { clear_meeting_booked: true } : {}) };
    case "create_task":
      return { title: cap(c.title, 200).trim(), description: cap(c.description, 1000), due_in_hours: Math.round(Math.min(720, Math.max(0, Number(c.due_in_hours) || 0))), assign_to: "lead_owner" };
  }
}

export function cleanTriggerConfig(type: TriggerType, config: unknown): Record<string, unknown> {
  const c = record(config);
  if (type === "stage_changed") {
    return { ...(text(c.to_status) ? { to_status: cap(c.to_status, 100).trim() } : {}), ...(text(c.to_wip_status) ? { to_wip_status: cap(c.to_wip_status, 100).trim() } : {}) };
  }
  if (type === "booking_canceled") {
    const events = list(c.events).filter(event => event === "canceled" || event === "no_show");
    return { events: events.length ? [...new Set(events)] : ["canceled", "no_show"] };
  }
  if (type === "inactivity") return { statuses: names(c.statuses), days: Math.round(Math.min(365, Math.max(1, Number(c.days) || 14))) };
  return {};
}

export function cleanExitConditions(conditions: unknown): ExitCondition[] {
  const seen = new Set<string>();
  const cleaned: ExitCondition[] = [];
  for (const raw of Array.isArray(conditions) ? conditions : []) {
    const type = String(record(raw).type) as ExitType;
    if (!(EXIT_TYPES as readonly string[]).includes(type) || seen.has(type)) continue;
    seen.add(type);
    cleaned.push(type === "status_in" ? { type, values: names(record(raw).values) } : { type });
  }
  return cleaned;
}

/** After steps are edited, a running lead stays on the step it was on (matched by step id). */
export function remapPosition(oldIds: string[], newIds: string[], position: number): number {
  const at = newIds.indexOf(oldIds[position] ?? "");
  return at >= 0 ? at : Math.min(position, newIds.length);
}
