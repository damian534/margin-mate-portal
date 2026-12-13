// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  authorisedKey, enquiryConsent, isSubmissionDuplicate, leadCapiInput, mapWebflowLead, mergeRepeatSubmission, pickAcquireLead, repeatSubmissionNote,
  submissionRecorded, type ExistingLead, type WebflowSubmission,
} from "../../supabase/functions/webflow-lead/mapping";

const submission: WebflowSubmission = {
  triggerType: "form_submission",
  payload: { id: "webflow-test-submission", name: "Acquire Application", submittedAt: "2026-12-08T06:09:00Z", data: {
    "First Name": "Jane", "Last Name": "Sample", Email: "jane@example.com", Phone: "0412 345 678",
    "What They Need": "Purchase", Timeframe: "3 months", "Found Property": "Yes", Finance: "Pre-approved", Location: "Sydney", Buying: "Investment",
  } },
};

describe("Webflow form intake rules", () => {
  it("requires an exact configured query key", () => {
    // These are fixed unit-test fixtures, not actual credentials.
    expect(authorisedKey("fixture-a", "fixture-a")).toBe(true);
    expect(authorisedKey("fixture-b", "fixture-a")).toBe(false);
    expect(authorisedKey(null, "fixture-a")).toBe(false);
    expect(authorisedKey("fixture-a", undefined)).toBe(false);
  });
  it("uses the requested source", () => {
    expect(mapWebflowLead(submission, "broker-fixture").source).toBe("Margin Acquire landing page");
  });
  it("lands on the Leads dashboard under New with no processing stage", () => {
    const lead = mapWebflowLead(submission, "broker-fixture");
    expect(lead.status).toBe("new");
    expect(lead.wip_status).toBeNull();
  });
  it("preserves the submission ID for database deduplication", () => {
    expect(mapWebflowLead(submission, "broker-fixture").webflow_submission_id).toBe("webflow-test-submission");
    expect(isSubmissionDuplicate({ code: "23505" })).toBe(true);
    expect(isSubmissionDuplicate({ code: "42501" })).toBe(false);
  });
  it("maps contact fields and retains all six application answers", () => {
    const lead = mapWebflowLead(submission, "broker-fixture");
    expect(lead).toMatchObject({ first_name: "Jane", last_name: "Sample", email: "jane@example.com", phone: "0412 345 678", loan_purpose: "Purchase", broker_id: "broker-fixture", created_at: "2026-12-08T06:09:00.000Z" });
    expect(lead.custom_fields.form_answers).toEqual([
      { question: "What They Need", answer: "Purchase" }, { question: "Timeframe", answer: "3 months" },
      { question: "Found Property", answer: "Yes" }, { question: "Finance", answer: "Pre-approved" },
      { question: "Location", answer: "Sydney" }, { question: "Buying", answer: "Investment" },
    ]);
  });
});

describe("Webflow attribution and Meta tracking fields", () => {
  const withData = (extra: Record<string, string>): WebflowSubmission =>
    ({ ...submission, payload: { ...submission.payload, data: { ...submission.payload.data, ...extra } } });
  const tracked = withData({
    utm_source: " facebook ", "UTM Medium": "paid-social", "utm-campaign": "Acquire Dec", UTM_CONTENT: "video-a", "Utm Term": "",
    meta_fbp: "fb.1.1700000000000.1234567890", "Meta FBC": "fb.1.1700000000000.AbCdEf", meta_lead_event_id: "lead-evt-1",
  });

  it("maps an existing submission with no tracking fields exactly as before", () => {
    const lead = mapWebflowLead(submission, "broker-fixture");
    const answers = [
      { question: "What They Need", answer: "Purchase" }, { question: "Timeframe", answer: "3 months" },
      { question: "Found Property", answer: "Yes" }, { question: "Finance", answer: "Pre-approved" },
      { question: "Location", answer: "Sydney" }, { question: "Buying", answer: "Investment" },
    ];
    expect(lead.custom_fields).toEqual({ form_answers: answers });
    expect(lead.metadata).toEqual({
      webflow: { form_name: "Acquire Application", submission_id: "webflow-test-submission", submitted_at: "2026-12-08T06:09:00Z" },
      form_answers: answers,
    });
  });
  it("stores UTM and Meta tracking in metadata, whatever the field label style", () => {
    const lead = mapWebflowLead(tracked, "broker-fixture");
    expect(lead.metadata.utm).toEqual({ utm_source: "facebook", utm_medium: "paid-social", utm_campaign: "Acquire Dec", utm_content: "video-a" });
    expect(lead.metadata.meta_tracking).toEqual({ fbp: "fb.1.1700000000000.1234567890", fbc: "fb.1.1700000000000.AbCdEf", lead_event_id: "lead-evt-1" });
    expect(lead.custom_fields.ad_attribution).toEqual({ campaign: "Acquire Dec" });
    expect(lead.metadata.webflow.submission_id).toBe("webflow-test-submission");
  });
  it("keeps tracking fields out of the application answers", () => {
    const lead = mapWebflowLead(tracked, "broker-fixture");
    expect(lead.custom_fields.form_answers).toEqual(mapWebflowLead(submission, "broker-fixture").custom_fields.form_answers);
    expect(lead.metadata.form_answers).toEqual(lead.custom_fields.form_answers);
  });
  it("omits absent keys and caps long values", () => {
    const lead = mapWebflowLead(withData({ utm_source: "google", meta_fbc: "   ", utm_term: "x".repeat(900) }), "broker-fixture");
    expect(lead.metadata.utm).toEqual({ utm_source: "google", utm_term: "x".repeat(500) });
    expect("meta_tracking" in lead.metadata).toBe(false);
    expect("ad_attribution" in lead.custom_fields).toBe(false);
    expect(lead.custom_fields.form_answers).toHaveLength(6);
  });
  it("builds the Meta Lead event from the lead, reusing the browser event id", () => {
    expect(leadCapiInput(mapWebflowLead(tracked, "broker-fixture"), "webflow-test-submission")).toEqual({
      eventName: "Lead", eventId: "lead-evt-1", email: "jane@example.com", phone: "0412 345 678", first_name: "Jane", last_name: "Sample",
      fbp: "fb.1.1700000000000.1234567890", fbc: "fb.1.1700000000000.AbCdEf", eventSourceUrl: "https://acquire.margin.com.au/",
    });
  });
  it("falls back to the submission id and never sends a placeholder name", () => {
    expect(leadCapiInput(mapWebflowLead(submission, "broker-fixture"), "webflow-test-submission").eventId).toBe("webflow_webflow-test-submission");
    const anonymous: WebflowSubmission = { ...submission, payload: { ...submission.payload, data: { Email: "jane@example.com" } } };
    const input = leadCapiInput(mapWebflowLead(anonymous, "broker-fixture"), "s2");
    expect(input.first_name).toBeUndefined();
    expect(input.last_name).toBeUndefined();
    expect(input.phone).toBeUndefined();
    expect(input.fbp).toBeUndefined();
  });
});

describe("Webflow enquiry consent", () => {
  const payload = { id: "webflow-test-submission", name: "Acquire Application" };
  it("records email follow-up consent with the submission as evidence", () => {
    expect(enquiryConsent("lead-1", payload, false, "2026-12-08T06:10:00.000Z")).toEqual({
      lead_id: "lead-1", applicant_id: null, consent_type: "email_follow_up", granted: true, granted_at: "2026-12-08T06:10:00.000Z",
      captured_via: "margin_acquire_enquiry", evidence: "Webflow submission webflow-test-submission (form: Acquire Application)", notes: null,
    });
  });
  it("records consent as not given for an address that already opted out", () => {
    const consent = enquiryConsent("lead-1", payload, true);
    expect(consent.granted).toBe(false);
    expect(consent.granted_at).toBeNull();
    expect(consent.notes).toContain("opted out");
  });
});

describe("Repeat Acquire submissions merge into the existing lead", () => {
  const first = mapWebflowLead({ ...submission, payload: { ...submission.payload, id: "sub-1", data: {
    ...submission.payload.data, utm_source: "facebook", utm_campaign: "Campaign A", utm_content: "Ad One", utm_term: "Set One",
    meta_fbp: "fb.1.1", meta_lead_event_id: "evt-1",
  } } }, "broker-fixture");
  const stored: ExistingLead & Record<string, unknown> = {
    ...first, id: "lead-1", status: "new", wip_status: "meeting_booked", stage_entered_at: "2026-12-08T07:00:00Z", assigned_to: "user-1",
    opportunity_name: "Jane Sample", created_at: "2026-12-08T06:09:00.000Z",
    metadata: {
      ...first.metadata, calendly_invitee_uri: "https://api.calendly.com/invitees/abc", calendly_start_time: "2026-12-15T03:00:00Z",
      calendly_booked_at: "2026-12-08T07:00:00Z", calendly_history: [{ event: "booked", invitee_uri: "https://api.calendly.com/invitees/abc", at: "2026-12-08T07:00:00Z" }],
    },
  };
  const repeat = (id: string, data: Record<string, string> = {}, submittedAt = "2026-12-08T06:21:00Z") => mapWebflowLead({
    ...submission, payload: { ...submission.payload, id, submittedAt, data: {
      "First Name": "Jane", "Last Name": "Sample", Email: " Jane@Example.com ", Phone: "", "What They Need": "", Timeframe: "",
      Location: "Melbourne", utm_content: "Ad Two", utm_term: "Set Two", utm_campaign: "Campaign B", meta_lead_event_id: "evt-2", ...data,
    } },
  }, "broker-fixture");

  it("finds the Acquire lead by exact email, preferring one in a stage, then the newest", () => {
    const lead = (id: string, extra: Partial<ExistingLead> = {}): ExistingLead =>
      ({ id, email: "jane@example.com", source: "Margin Acquire landing page", created_at: "2026-12-01T00:00:00Z", wip_status: null, ...extra });
    const leads = [
      lead("newest", { created_at: "2026-12-09T00:00:00Z" }), lead("staged", { wip_status: "meeting_booked" }),
      lead("other-source", { source: "referral", created_at: "2026-12-12T00:00:00Z", wip_status: "lodged" }),
      lead("other-email", { email: "jane2@example.com", wip_status: "lodged" }),
    ];
    expect(pickAcquireLead(leads, " JANE@example.com")?.id).toBe("staged");
    expect(pickAcquireLead(leads.filter(l => l.id !== "staged"), "jane@example.com")?.id).toBe("newest");
    expect(pickAcquireLead(leads, "nobody@example.com")).toBeNull();
    expect(pickAcquireLead(leads, null)).toBeNull();
  });
  it("keeps the first touch and never overwrites it on later repeats", () => {
    const once = mergeRepeatSubmission(stored, repeat("sub-2"));
    expect(once.metadata.first_touch_utm).toEqual(first.metadata.utm);
    expect(once.metadata.first_touch_submitted_at).toBe("2026-12-08T06:09:00Z");
    expect(once.metadata.first_touch_webflow).toEqual(first.metadata.webflow);
    expect(once.metadata.first_touch_meta_tracking).toEqual(first.metadata.meta_tracking);
    expect(once.metadata.utm).toMatchObject({ utm_content: "Ad Two", utm_campaign: "Campaign B" });
    expect((once.metadata.webflow as { submission_id: string }).submission_id).toBe("sub-2");
    const twice = mergeRepeatSubmission({ ...stored, ...once }, repeat("sub-3", { utm_content: "Ad Three" }));
    expect(twice.metadata.first_touch_utm).toEqual(first.metadata.utm);
    expect(twice.metadata.first_touch_submitted_at).toBe("2026-12-08T06:09:00Z");
    expect((twice.metadata.utm as { utm_content: string }).utm_content).toBe("Ad Three");
  });
  it("falls back to the new submission for first touch when the lead had no tracking", () => {
    const bare = { ...stored, metadata: { calendly_invitee_uri: "x" } };
    const merged = mergeRepeatSubmission(bare, repeat("sub-2"));
    expect((merged.metadata.first_touch_utm as { utm_content: string }).utm_content).toBe("Ad Two");
    expect(merged.metadata.first_touch_submitted_at).toBe("2026-12-08T06:21:00Z");
  });
  it("keeps the lead's tracking when the repeat has none", () => {
    const merged = mergeRepeatSubmission(stored, repeat("sub-2", { utm_content: "", utm_term: "", utm_campaign: "", meta_lead_event_id: "" }));
    expect(merged.metadata.utm).toEqual(first.metadata.utm);
    expect(merged.metadata.meta_tracking).toEqual(first.metadata.meta_tracking);
    expect(merged.custom_fields.ad_attribution).toEqual({ campaign: "Campaign A" });
  });
  it("appends to the submission history and caps it at 20, dropping the oldest", () => {
    let lead: ExistingLead = stored;
    for (let i = 2; i <= 24; i++) lead = { ...lead, ...mergeRepeatSubmission(lead, repeat(`sub-${i}`)) };
    const history = (lead.metadata as { submission_history: { submission_id: string; utm: unknown; lead_event_id: string; form_name: string; submitted_at: string }[] }).submission_history;
    expect(history).toHaveLength(20);
    expect(history[0].submission_id).toBe("sub-5");
    expect(history[19]).toEqual({
      submitted_at: "2026-12-08T06:21:00Z", submission_id: "sub-24", form_name: "Acquire Application",
      utm: { utm_campaign: "Campaign B", utm_content: "Ad Two", utm_term: "Set Two" }, lead_event_id: "evt-2",
    });
  });
  it("treats the original and any merged submission id as already processed", () => {
    const merged = { ...stored, ...mergeRepeatSubmission(stored, repeat("sub-2")) };
    expect(submissionRecorded(merged, "sub-1")).toBe(true);
    expect(submissionRecorded(merged, "sub-2")).toBe(true);
    expect(submissionRecorded(merged, "sub-3")).toBe(false);
    expect(submissionRecorded({ webflow_submission_id: null, metadata: null }, "sub-1")).toBe(false);
  });
  it("does not blank existing values with empty ones, and updates supplied ones", () => {
    const merged = mergeRepeatSubmission(stored, repeat("sub-2"));
    expect(merged).not.toHaveProperty("phone");
    expect(merged).not.toHaveProperty("loan_purpose");
    const answers = merged.custom_fields.form_answers as { question: string; answer: string }[];
    const answer = (q: string) => answers.find(a => a.question === q)?.answer;
    expect(answer("Timeframe")).toBe("3 months");
    expect(answer("What They Need")).toBe("Purchase");
    expect(answer("Location")).toBe("Melbourne");
    expect(answer("Finance")).toBe("Pre-approved");
    expect(merged.metadata.form_answers).toEqual(answers);
    expect(merged.custom_fields.ad_attribution).toEqual({ campaign: "Campaign B" });
    const supplied = mergeRepeatSubmission(stored, repeat("sub-2", { Phone: "0400 000 000", "What They Need": "Refinance" }));
    expect(supplied.phone).toBe("0400 000 000");
    expect(supplied.loan_purpose).toBe("Refinance");
  });
  it("leaves a booked lead's stage and Calendly details untouched", () => {
    const update = mergeRepeatSubmission(stored, repeat("sub-2"));
    expect(Object.keys(update).sort()).toEqual(["custom_fields", "metadata"]);
    const after: Record<string, unknown> = { ...stored, ...update };
    expect(after.status).toBe("new");
    expect(after.wip_status).toBe("meeting_booked");
    expect(after.stage_entered_at).toBe("2026-12-08T07:00:00Z");
    expect(after.created_at).toBe("2026-12-08T06:09:00.000Z");
    expect(after.assigned_to).toBe("user-1");
    expect(after.opportunity_name).toBe("Jane Sample");
    expect(after.webflow_submission_id).toBe("sub-1");
    const before = stored.metadata as Record<string, unknown>;
    const calendlyKeys = Object.keys(before).filter(key => key.startsWith("calendly_"));
    expect(calendlyKeys).toHaveLength(4);
    for (const key of calendlyKeys) expect(update.metadata[key]).toEqual(before[key]);
  });
  it("writes the repeat note with the ad, ad set, Melbourne time and first touch", () => {
    const merged = mergeRepeatSubmission(stored, repeat("sub-2"));
    expect(repeatSubmissionNote(merged.metadata)).toMatch(
      /^Repeat form submission from Ad Two \(Set Two\) at Tue,? 8 Dec 2026,? 5:21\s?pm AEDT\. First touch remains Ad One\.$/,
    );
    const untracked = mergeRepeatSubmission({ ...stored, metadata: {} }, repeat("sub-2", { utm_content: "", utm_term: "", utm_campaign: "" }));
    expect(repeatSubmissionNote(untracked.metadata)).toContain("from unknown ad at ");
    expect(repeatSubmissionNote(untracked.metadata)).toContain("First touch remains unknown ad.");
  });
  it("reports the repeat to Meta with the new submission's own event id", () => {
    expect(leadCapiInput(repeat("sub-2"), "sub-2").eventId).toBe("evt-2");
    expect(leadCapiInput(repeat("sub-2", { meta_lead_event_id: "" }), "sub-2").eventId).toBe("webflow_sub-2");
  });
});
