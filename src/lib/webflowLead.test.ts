// @vitest-environment node
import { describe, expect, it } from "vitest";
import { authorisedKey, enquiryConsent, isSubmissionDuplicate, leadCapiInput, mapWebflowLead, type WebflowSubmission } from "../../supabase/functions/webflow-lead/mapping";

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
