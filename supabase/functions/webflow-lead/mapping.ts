export interface WebflowSubmission {
  triggerType: "form_submission";
  payload: {
    name: string;
    submittedAt: string;
    id: string;
    data: Record<string, string>;
  };
}

export function authorisedKey(key: string | null, secret: string | undefined): boolean {
  if (!key || !secret || key.length !== secret.length) return false;
  let difference = 0;
  for (let i = 0; i < key.length; i++) difference |= key.charCodeAt(i) ^ secret.charCodeAt(i);
  return difference === 0;
}

const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;
const META_KEYS = { meta_fbp: "fbp", meta_fbc: "fbc", meta_lead_event_id: "lead_event_id" } as const;
const TRACKING_LIMIT = 500;

/** Webflow labels vary ("UTM Source", "utm-source"), so tracking fields are matched on a normalised key. */
export function trackingKey(name: string): string {
  return name.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

export function isTrackingField(name: string): boolean {
  const key = trackingKey(name);
  return (UTM_KEYS as readonly string[]).includes(key) || key in META_KEYS;
}

/** Hidden form field carrying the signed proof that the mobile number passed its SMS code check. */
export const PHONE_TOKEN_FIELD = "phone_verification_token";
export const PHONE_VERIFIED = { verified: true, method: "sms_otp" } as const;

export function phoneVerificationToken(data: Record<string, string>): string {
  for (const [name, value] of Object.entries(data)) if (trackingKey(name) === PHONE_TOKEN_FIELD && value?.trim()) return value.trim();
  return "";
}

/** Hidden attribution fields from the form: trimmed, capped, empty ones ignored. */
export function trackingFields(data: Record<string, string>) {
  const found: Record<string, string> = {};
  for (const [name, raw] of Object.entries(data)) {
    const key = trackingKey(name);
    const value = typeof raw === "string" ? raw.trim().slice(0, TRACKING_LIMIT) : "";
    if (value && isTrackingField(name) && !found[key]) found[key] = value;
  }
  const utm: Record<string, string> = {};
  for (const key of UTM_KEYS) if (found[key]) utm[key] = found[key];
  const metaTracking: Record<string, string> = {};
  for (const [key, target] of Object.entries(META_KEYS)) if (found[key]) metaTracking[target] = found[key];
  return { utm, metaTracking };
}

export function mapWebflowLead(submission: WebflowSubmission, brokerId: string, phoneVerified = false) {
  const { payload } = submission;
  const field = (name: string) => payload.data[name]?.trim() || "";
  const { utm, metaTracking } = trackingFields(payload.data);
  const answers = Object.entries(payload.data)
    .filter(([name]) => !["First Name", "Last Name", "Email", "Phone"].includes(name) && !isTrackingField(name) && trackingKey(name) !== PHONE_TOKEN_FIELD)
    .map(([question, answer]) => ({ question, answer: answer.trim() }));
  return {
    first_name: field("First Name") || "Unknown",
    last_name: field("Last Name"),
    email: field("Email").toLowerCase() || null,
    phone: field("Phone") || null,
    loan_purpose: field("What They Need") || null,
    source: "Margin Acquire landing page",
    // New enquiries start on the Leads dashboard under New, like other intake sources.
    status: "new",
    wip_status: null,
    broker_id: brokerId,
    referral_partner_id: null,
    webflow_submission_id: payload.id,
    created_at: new Date(payload.submittedAt).toISOString(),
    custom_fields: {
      form_answers: answers,
      ...(utm.utm_campaign ? { ad_attribution: { campaign: utm.utm_campaign } } : {}),
    } as { form_answers: typeof answers; ad_attribution?: { campaign: string } },
    metadata: {
      webflow: { form_name: payload.name, submission_id: payload.id, submitted_at: payload.submittedAt },
      form_answers: answers,
      ...(Object.keys(utm).length ? { utm } : {}),
      ...(Object.keys(metaTracking).length ? { meta_tracking: metaTracking } : {}),
      ...(phoneVerified ? { phone_verification: PHONE_VERIFIED } : {}),
    } as {
      webflow: { form_name: string; submission_id: string; submitted_at: string };
      form_answers: typeof answers;
      utm?: Record<string, string>;
      meta_tracking?: { fbp?: string; fbc?: string; lead_event_id?: string };
      phone_verification?: typeof PHONE_VERIFIED;
    },
  };
}

/** Input for the server-side Meta "Lead" event; the event id matches the browser pixel's when the form supplied one. */
export function leadCapiInput(lead: ReturnType<typeof mapWebflowLead>, submissionId: string) {
  const tracking = lead.metadata.meta_tracking ?? {};
  return {
    eventName: "Lead" as const,
    eventId: tracking.lead_event_id || `webflow_${submissionId}`,
    email: lead.email ?? undefined,
    phone: lead.phone ?? undefined,
    first_name: lead.first_name === "Unknown" ? undefined : lead.first_name || undefined,
    last_name: lead.last_name || undefined,
    fbp: tracking.fbp,
    fbc: tracking.fbc,
    eventSourceUrl: "https://acquire.margin.com.au/",
  };
}

export function isSubmissionDuplicate(error: { code?: string } | null): boolean {
  return error?.code === "23505";
}
/** Follow-up consent recorded with a new enquiry; an address that has already opted out is recorded as not given. */
export function enquiryConsent(leadId: string, payload: { id: string; name: string }, optedOut: boolean, nowIso: string = new Date().toISOString()) {
  return {
    lead_id: leadId, applicant_id: null, consent_type: "email_follow_up", granted: !optedOut,
    granted_at: optedOut ? null : nowIso, captured_via: "margin_acquire_enquiry",
    evidence: `Webflow submission ${payload.id} (form: ${payload.name})`.slice(0, 500),
    notes: optedOut ? "This email address had already opted out when the enquiry arrived." : null,
  };
}

// ---------- Repeat submissions: merge into the existing lead ----------
export const ACQUIRE_SOURCE = "Margin Acquire landing page";
const SUBMISSION_HISTORY_LIMIT = 20;

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, character => `\\${character}`);
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const filled = (value: unknown): boolean => Object.keys(record(value)).length > 0;
const cleanEmail = (value: unknown): string => typeof value === "string" ? value.trim().toLowerCase() : "";
type Answer = { question: string; answer: string };
type HistoryEntry = { submitted_at: string; submission_id: string; form_name: string; utm: Record<string, string>; lead_event_id: string | null };
const historyOf = (metadata: unknown): HistoryEntry[] => {
  const history = record(metadata).submission_history;
  return Array.isArray(history) ? history.filter(entry => entry && typeof entry === "object") as HistoryEntry[] : [];
};

export interface ExistingLead {
  id: string; email: string | null; source: string | null; created_at: string; wip_status: string | null;
  webflow_submission_id?: string | null; phone?: string | null; loan_purpose?: string | null;
  metadata?: unknown; custom_fields?: unknown;
}

/** The Acquire lead a repeat submission belongs to: exact email, a lead already in a stage first, then the newest. */
export function pickAcquireLead<T extends ExistingLead>(leads: T[], email: string | null): T | null {
  const wanted = cleanEmail(email);
  if (!wanted) return null;
  return leads
    .filter(lead => lead.source === ACQUIRE_SOURCE && cleanEmail(lead.email) === wanted)
    .sort((a, b) => Number(Boolean(b.wip_status)) - Number(Boolean(a.wip_status)) || Date.parse(b.created_at) - Date.parse(a.created_at))[0] ?? null;
}

/** True when this Webflow submission is already on the lead, as its original or as a merged repeat. */
export function submissionRecorded(lead: Pick<ExistingLead, "webflow_submission_id" | "metadata">, submissionId: string): boolean {
  return lead.webflow_submission_id === submissionId || historyOf(lead.metadata).some(entry => entry.submission_id === submissionId);
}

/** Answers from the new form replace the same question's answer; blank answers never remove an existing one. */
function mergeAnswers(existing: unknown, incoming: Answer[]): Answer[] {
  const merged: Answer[] = Array.isArray(existing)
    ? existing.filter(item => item && typeof item === "object" && typeof (item as Answer).question === "string").map(item => ({ ...(item as Answer) }))
    : [];
  for (const { question, answer } of incoming) {
    if (!answer) continue;
    const found = merged.find(item => item.question === question);
    if (found) found.answer = answer; else merged.push({ question, answer });
  }
  return merged;
}

/**
 * Columns to write when a repeat submission is merged into its existing lead.
 * Only the keys named here change: stage, owner, dates, the original submission id and every calendly_* key stay as they are.
 */
export function mergeRepeatSubmission(existing: ExistingLead, incoming: ReturnType<typeof mapWebflowLead>) {
  const base = record(existing.metadata);
  const next = incoming.metadata;
  const utm = next.utm ?? {};
  const metadata: Record<string, unknown> = { ...base };

  // First touch is written once, from what the lead already held, and never replaced.
  const firstTouch: [string, unknown, unknown, boolean][] = [
    ["first_touch_utm", base.utm, next.utm, filled(base.utm) || filled(next.utm)],
    ["first_touch_submitted_at", record(base.webflow).submitted_at, next.webflow.submitted_at, true],
    ["first_touch_webflow", filled(base.webflow) ? base.webflow : undefined, next.webflow, true],
    ["first_touch_meta_tracking", base.meta_tracking, next.meta_tracking, filled(base.meta_tracking) || filled(next.meta_tracking)],
  ];
  for (const [key, current, fallback, known] of firstTouch) {
    if (!(key in base) && known) metadata[key] = (key === "first_touch_submitted_at" ? current : filled(current) ? current : undefined) ?? fallback;
  }

  metadata.webflow = next.webflow;
  if (filled(next.utm)) metadata.utm = next.utm;
  if (filled(next.meta_tracking)) metadata.meta_tracking = next.meta_tracking;
  metadata.form_answers = mergeAnswers(base.form_answers, next.form_answers);
  // The verified flag belongs to the number: a repeat that brings a number replaces it, one without a number keeps it.
  if (next.phone_verification) metadata.phone_verification = next.phone_verification;
  else if (incoming.phone) delete metadata.phone_verification;
  metadata.submission_history = [...historyOf(base), {
    submitted_at: next.webflow.submitted_at, submission_id: next.webflow.submission_id, form_name: next.webflow.form_name,
    utm, lead_event_id: next.meta_tracking?.lead_event_id ?? null,
  }].slice(-SUBMISSION_HISTORY_LIMIT);

  const fields = record(existing.custom_fields);
  const custom_fields: Record<string, unknown> = { ...fields, form_answers: mergeAnswers(fields.form_answers, incoming.custom_fields.form_answers) };
  if (utm.utm_campaign) custom_fields.ad_attribution = { ...record(fields.ad_attribution), campaign: utm.utm_campaign };

  return {
    metadata, custom_fields,
    ...(incoming.phone ? { phone: incoming.phone } : {}),
    ...(incoming.loan_purpose ? { loan_purpose: incoming.loan_purpose } : {}),
  };
}

function melbourne(iso: string): string {
  const date = new Date(iso);
  if (!iso || Number.isNaN(date.getTime())) return "an unknown time";
  return new Intl.DateTimeFormat("en-AU", {
    timeZone: "Australia/Melbourne", weekday: "short", day: "numeric", month: "short", year: "numeric",
    hour: "numeric", minute: "2-digit", hour12: true, timeZoneName: "short",
  }).format(date);
}

/** Note left on the lead for a merged repeat submission, built from the merged metadata. */
export function repeatSubmissionNote(metadata: Record<string, unknown>): string {
  const text = (value: unknown) => typeof value === "string" && value.trim() ? value.trim().slice(0, 200) : "";
  const latest = historyOf(metadata).at(-1);
  const utm = record(latest?.utm);
  const term = text(utm.utm_term);
  const first = text(record(metadata.first_touch_utm).utm_content) || "unknown ad";
  return `Repeat form submission from ${text(utm.utm_content) || "unknown ad"}${term ? ` (${term})` : ""} at ${melbourne(latest?.submitted_at ?? "")}. First touch remains ${first}.`;
}
