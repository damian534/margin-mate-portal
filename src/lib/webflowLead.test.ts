// @vitest-environment node
import { describe, expect, it } from "vitest";
import { authorisedKey, isSubmissionDuplicate, mapWebflowLead, type WebflowSubmission } from "../../supabase/functions/webflow-lead/mapping";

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
  it("sets New application and maps the existing application stage", () => {
    const lead = mapWebflowLead(submission, "broker-fixture");
    expect(lead.status).toBe("New application");
    expect(lead.wip_status).toBe("new_application");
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