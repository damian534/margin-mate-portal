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

export function mapWebflowLead(submission: WebflowSubmission, brokerId: string) {
  const { payload } = submission;
  const field = (name: string) => payload.data[name]?.trim() || "";
  const { utm, metaTracking } = trackingFields(payload.data);
  const answers = Object.entries(payload.data)
    .filter(([name]) => !["First Name", "Last Name", "Email", "Phone"].includes(name) && !isTrackingField(name))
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
    } as {
      webflow: { form_name: string; submission_id: string; submitted_at: string };
      form_answers: typeof answers;
      utm?: Record<string, string>;
      meta_tracking?: { fbp?: string; fbc?: string; lead_event_id?: string };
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
