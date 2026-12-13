// Pure rules for the Calendly booking webhook. No Deno or database access here,
// so the browser test suite can exercise them directly.

export const MEETING_BOOKED = "meeting_booked";
export const ACQUIRE_SOURCE = "Margin Acquire landing page";
export const DEFAULT_EVENT_NAME = "Property Strategy Call";
export const DEFAULT_EVENT_SLUG = "marginfinance/20min";
export const REPLAY_WINDOW_SECONDS = 300;

export interface SignatureHeader { t: string; v1: string }

/** Parses "t=<unix_timestamp>,v1=<hex>"; null when missing or malformed. */
export function parseSignatureHeader(header: string | null | undefined): SignatureHeader | null {
  if (!header) return null;
  const parts: Record<string, string> = {};
  for (const piece of header.split(",")) {
    const at = piece.indexOf("=");
    if (at < 1) return null;
    parts[piece.slice(0, at).trim()] = piece.slice(at + 1).trim();
  }
  const { t, v1 } = parts;
  if (!t || !v1 || !/^\d{1,16}$/.test(t) || !/^[0-9a-fA-F]{64}$/.test(v1)) return null;
  return { t, v1: v1.toLowerCase() };
}

export async function computeSignature(secret: string, t: string, rawBody: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, encoder.encode(`${t}.${rawBody}`));
  return Array.from(new Uint8Array(digest)).map(byte => byte.toString(16).padStart(2, "0")).join("");
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}

/** The timestamp is in seconds; milliseconds are accepted when it is clearly too large for seconds. */
export function timestampFresh(t: string, nowMs: number = Date.now()): boolean {
  const value = Number(t);
  if (!Number.isFinite(value)) return false;
  const seconds = value > 1e12 ? value / 1000 : value;
  return Math.abs(nowMs / 1000 - seconds) <= REPLAY_WINDOW_SECONDS;
}

export type SignatureResult = "ok" | "missing" | "mismatch" | "stale";

export async function verifySignature(
  secret: string, header: string | null | undefined, rawBody: string, nowMs: number = Date.now(),
): Promise<SignatureResult> {
  const parsed = parseSignatureHeader(header);
  if (!parsed || !secret) return "missing";
  const expected = await computeSignature(secret, parsed.t, rawBody);
  if (!constantTimeEqual(expected, parsed.v1)) return "mismatch";
  return timestampFresh(parsed.t, nowMs) ? "ok" : "stale";
}

const text = (value: unknown): string => typeof value === "string" ? value.trim() : "";

export interface CalendlyPayload {
  uri?: unknown; email?: unknown; created_at?: unknown; scheduling_url?: unknown; event_type?: unknown;
  scheduled_event?: { uri?: unknown; name?: unknown; start_time?: unknown; event_type?: unknown } | null;
  cancellation?: { reason?: unknown; created_at?: unknown } | null; rescheduled?: unknown;
}

/** Event types that always count as the Property Strategy Call, whatever the optional secret holds. */
export const ACQUIRE_EVENT_TYPE_URI = "https://api.calendly.com/event_types/66948a3f-f669-4379-b452-ebc2c9d1f29a";
export const LEGACY_EVENT_TYPE_URI = "https://api.calendly.com/event_types/777078fb-62a6-4c4d-b7c3-9bce8b3ff2e5";
export const ACCEPTED_EVENT_TYPE_URIS: readonly string[] = [ACQUIRE_EVENT_TYPE_URI, LEGACY_EVENT_TYPE_URI];
export const ACQUIRE_EVENT_SLUG = "margin-acquire-property-strategy-call";
export const ACCEPTED_EVENT_SLUGS: readonly string[] = [ACQUIRE_EVENT_SLUG, DEFAULT_EVENT_SLUG];

/** Extra event-type URIs from configuration: a string (comma-separated allowed), a list, or nothing. */
export function configuredEventTypeUris(value: unknown): string[] {
  const pieces = Array.isArray(value) ? value : [value];
  return pieces.flatMap(piece => typeof piece === "string" ? piece.split(",") : []).map(piece => piece.trim()).filter(Boolean);
}

/**
 * Accepts the two known event types, any extra configured ones (exact match only), the known event
 * names, or a booking page address containing one of the known slugs. Everything else is ignored.
 */
export function eventTypeMatches(
  payload: CalendlyPayload, config: { eventTypeUri?: string | readonly string[] | null; eventName?: string | null } = {},
): boolean {
  const event = payload?.scheduled_event;
  const eventType = text(event?.event_type);
  if (eventType && [...ACCEPTED_EVENT_TYPE_URIS, ...configuredEventTypeUris(config.eventTypeUri)].includes(eventType)) return true;
  const name = text(event?.name).toLowerCase();
  if (name && [DEFAULT_EVENT_NAME, text(config.eventName)].filter(Boolean).some(wanted => wanted.toLowerCase() === name)) return true;
  return [eventType, text(payload?.scheduling_url), text(payload?.event_type)]
    .some(value => ACCEPTED_EVENT_SLUGS.some(slug => value.toLowerCase().includes(slug)));
}

export function normaliseEmail(email: unknown): string {
  return text(email).toLowerCase();
}

/** Escapes the pattern characters so ilike compares the address literally. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, character => `\\${character}`);
}

export interface LeadCandidate { id: string; email: string | null; source: string | null; created_at: string }

/** Exact email match after trimming and lower-casing; Acquire leads first, then the newest. */
export function pickLead<T extends LeadCandidate>(leads: T[], email: string): T | null {
  const wanted = normaliseEmail(email);
  if (!wanted) return null;
  const matches = leads.filter(lead => normaliseEmail(lead.email) === wanted);
  matches.sort((a, b) => {
    const acquire = Number(b.source === ACQUIRE_SOURCE) - Number(a.source === ACQUIRE_SOURCE);
    return acquire || Date.parse(b.created_at) - Date.parse(a.created_at);
  });
  return matches[0] ?? null;
}

const HISTORY_LIMIT = 20;
const CANCEL_KEYS = ["calendly_canceled_at", "calendly_canceled_invitee_uri", "calendly_cancel_reason", "calendly_rescheduled", "calendly_no_show_at"];
type History = { event: string; invitee_uri: string; at: string; start_time?: string | null; reason?: string }[];
const metadataOf = (existing: unknown): Record<string, unknown> =>
  existing && typeof existing === "object" && !Array.isArray(existing) ? existing as Record<string, unknown> : {};
const historyOf = (base: Record<string, unknown>): History => Array.isArray(base.calendly_history) ? base.calendly_history as History : [];

/** True when this booking was already saved on the lead, even if a newer booking has replaced it since. */
export function bookingRecorded(existing: unknown, inviteeUri: string): boolean {
  const base = metadataOf(existing);
  return base.calendly_invitee_uri === inviteeUri || historyOf(base).some(entry => entry.event === "booked" && entry.invitee_uri === inviteeUri);
}

/** A new booking becomes the current one: any earlier cancellation or no-show is cleared and kept in the history. */
export function buildMetadataPatch(existing: unknown, payload: CalendlyPayload, nowIso: string = new Date().toISOString()) {
  const base = { ...metadataOf(existing) };
  for (const key of CANCEL_KEYS) delete base[key];
  const event = payload.scheduled_event;
  const bookedAt = text(payload.created_at) || nowIso;
  return {
    ...base,
    calendly_invitee_uri: text(payload.uri),
    calendly_event_uri: text(event?.uri) || null,
    calendly_start_time: text(event?.start_time) || null,
    calendly_event_name: text(event?.name) || null,
    calendly_booked_at: bookedAt,
    calendly_history: [...historyOf(base), { event: "booked", invitee_uri: text(payload.uri), at: bookedAt, start_time: text(event?.start_time) || null }].slice(-HISTORY_LIMIT),
  };
}

export type CancellationResult =
  | { kind: "duplicate" }
  | { kind: "superseded" | "cancel"; metadata: Record<string, unknown> };

/**
 * A cancellation ends the current booking. One for an older booking that a newer live booking has
 * already replaced (a reschedule whose two events arrived out of order) is only added to the history.
 */
export function cancellationPatch(existing: unknown, payload: CalendlyPayload, nowIso: string = new Date().toISOString()): CancellationResult {
  const base = metadataOf(existing);
  const uri = text(payload.uri);
  const history = historyOf(base);
  if (base.calendly_canceled_invitee_uri === uri || history.some(entry => entry.event === "canceled" && entry.invitee_uri === uri)) return { kind: "duplicate" };
  const at = text(payload.cancellation?.created_at) || nowIso;
  const reason = text(payload.cancellation?.reason).slice(0, 500);
  const entry = { event: "canceled", invitee_uri: uri, at, ...(reason ? { reason } : {}) };
  const calendly_history = [...history, entry].slice(-HISTORY_LIMIT);
  const current = text(base.calendly_invitee_uri);
  const live = !!text(base.calendly_booked_at) && !text(base.calendly_canceled_at);
  if (current && current !== uri && live) return { kind: "superseded", metadata: { ...base, calendly_history } };
  return {
    kind: "cancel",
    metadata: {
      ...base, calendly_canceled_at: at, calendly_canceled_invitee_uri: uri, calendly_history,
      ...(reason ? { calendly_cancel_reason: reason } : {}), ...(payload.rescheduled === true ? { calendly_rescheduled: true } : {}),
    },
  };
}

export function cancellationNote(metadata: Record<string, unknown>): string {
  const name = (text(metadata.calendly_event_name) || DEFAULT_EVENT_NAME).slice(0, 200);
  const reason = text(metadata.calendly_cancel_reason);
  return `Calendly booking cancelled: ${name} on ${melbourne(text(metadata.calendly_start_time))}${reason ? ` (reason: ${reason})` : ""}`;
}

export interface StageRow { name: string; dashboard: string | null }

/** Mirrors the CRM: an explicit board on the status wins, then the parked/lost/settled names. */
export function leadStatusDashboard(status: string | null, leadStatuses: StageRow[]): string | null {
  const row = leadStatuses.find(candidate => candidate.name === status);
  if (row?.dashboard) return row.dashboard;
  const name = (status || "").trim().toLowerCase();
  if (name === "parked") return "parked";
  if (name === "lost/archived" || name === "lost") return "lost";
  if (name === "settled") return "settled";
  return null;
}

/** Only deals still on the Leads board move; anything further along keeps its stage. */
export function stageChange(
  lead: { status: string | null; wip_status: string | null }, wipStatuses: StageRow[], leadStatuses: StageRow[],
): { change: boolean; update: { wip_status?: string; status?: string } } {
  const statusBoard = leadStatusDashboard(lead.status, leadStatuses);
  const wip = lead.wip_status;
  const onLeads = !wip || wip === MEETING_BOOKED || wipStatuses.find(row => row.name === wip)?.dashboard === "leads";
  if (!onLeads || statusBoard === "settled") return { change: false, update: {} };
  const update: { wip_status: string; status?: string } = { wip_status: MEETING_BOOKED };
  if (statusBoard === "parked" || statusBoard === "lost") update.status = "in_progress";
  return { change: true, update };
}

function melbourne(iso: string): string {
  const date = new Date(iso);
  if (!iso || Number.isNaN(date.getTime())) return "an unknown time";
  return new Intl.DateTimeFormat("en-AU", {
    timeZone: "Australia/Melbourne", weekday: "short", day: "numeric", month: "short", year: "numeric",
    hour: "numeric", minute: "2-digit", hour12: true, timeZoneName: "short",
  }).format(date);
}

export function bookingNote(metadata: { calendly_event_name: string | null; calendly_start_time: string | null; calendly_booked_at: string }): string {
  const name = (metadata.calendly_event_name || DEFAULT_EVENT_NAME).slice(0, 200);
  return `Calendly booking: ${name} on ${melbourne(metadata.calendly_start_time || "")} (booked ${melbourne(metadata.calendly_booked_at)})`;
}

// ---------- Meta "Schedule" event ----------
export interface ScheduleLead {
  email?: string | null; phone?: string | null; first_name?: string | null; last_name?: string | null; metadata?: unknown;
}

/** Input for the server-side Meta "Schedule" event, using the click ids saved when the lead first enquired. */
export function scheduleCapiInput(lead: ScheduleLead, inviteeUri: string) {
  const metadata = lead.metadata && typeof lead.metadata === "object" && !Array.isArray(lead.metadata)
    ? lead.metadata as Record<string, unknown> : {};
  const tracking = metadata.meta_tracking && typeof metadata.meta_tracking === "object" && !Array.isArray(metadata.meta_tracking)
    ? metadata.meta_tracking as Record<string, unknown> : {};
  const text = (value: unknown) => typeof value === "string" && value.trim() ? value.trim() : undefined;
  const inviteeId = inviteeUri.split(/[?#]/)[0].split("/").filter(Boolean).pop() ?? "";
  return {
    eventName: "Schedule" as const,
    eventId: `calendly_${inviteeId}`,
    email: text(lead.email),
    phone: text(lead.phone),
    first_name: text(lead.first_name),
    last_name: text(lead.last_name),
    fbp: text(tracking.fbp),
    fbc: text(tracking.fbc),
    eventSourceUrl: "https://acquire.margin.com.au/confirmed",
  };
}
