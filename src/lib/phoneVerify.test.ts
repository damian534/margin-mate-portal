// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  createVerificationToken, normaliseAuMobile, phoneVerifyCors, twilioConfigured, verifyVerificationToken,
} from "../../supabase/functions/_shared/phoneVerify";
import { mapWebflowLead, mergeRepeatSubmission, phoneVerificationToken, type ExistingLead, type WebflowSubmission } from "../../supabase/functions/webflow-lead/mapping";

describe("normaliseAuMobile", () => {
  it.each([
    ["0412 345 679", "+61412345679"], ["0412-345-679", "+61412345679"], ["0412.345.679", "+61412345679"], ["(04) 1234 5679", "+61412345679"],
    ["412345679", "+61412345679"], ["+61 412 345 679", "+61412345679"], ["61412345679", "+61412345679"], ["0061412345679", "+61412345679"],
    ["0400 123 456", "+61400123456"],
  ])("accepts %s", (input, expected) => {
    expect(normaliseAuMobile(input)).toBe(expected);
  });
  it.each([
    "", "hello", "0312 345 678", "041234567", "04123456790", "+1 412 345 6790", "+0412345679", "0412 345 67a",
    "0400000000", "0444444444", "+61411111111",   // the 8 digits after the 4 are identical
    "0412345678", "0498765432", "0401234567",     // ascending or descending run
    "0400 000 000", "0412 000 000", "0499000000", // last six digits are zero
  ])("rejects %s", input => {
    expect(normaliseAuMobile(input)).toBeNull();
  });
  it("rejects values that are not text", () => {
    expect(normaliseAuMobile(undefined)).toBeNull();
    expect(normaliseAuMobile(412345679)).toBeNull();
  });
});

describe("verification token", () => {
  // Fixed unit-test fixtures, not actual credentials.
  const secret = "fixture-signing-secret";
  const phone = "+61412345679";
  const now = Date.UTC(2026, 11, 17, 7, 0, 0);

  it("verifies a fresh token for the same number", async () => {
    const token = await createVerificationToken(phone, secret, now);
    expect(token.split(".")).toHaveLength(2);
    expect(token).not.toMatch(/[+/=]/);
    expect(await verifyVerificationToken(token, phone, secret, now + 29 * 60 * 1000)).toBe(true);
  });
  it("expires after 30 minutes", async () => {
    const token = await createVerificationToken(phone, secret, now);
    expect(await verifyVerificationToken(token, phone, secret, now + 30 * 60 * 1000)).toBe(false);
    expect(await verifyVerificationToken(await createVerificationToken(phone, secret, now, 1000), phone, secret, now + 1001)).toBe(false);
  });
  it("rejects a token issued for another number", async () => {
    const token = await createVerificationToken(phone, secret, now);
    expect(await verifyVerificationToken(token, "+61412345670", secret, now)).toBe(false);
    expect(await verifyVerificationToken(token, null, secret, now)).toBe(false);
  });
  it("rejects a tampered payload, a tampered signature and a different secret", async () => {
    const token = await createVerificationToken(phone, secret, now);
    const [payload, signature] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ p: "+61412345670", e: now + 9e9 })).toString("base64url");
    expect(await verifyVerificationToken(`${forged}.${signature}`, "+61412345670", secret, now)).toBe(false);
    expect(await verifyVerificationToken(`${payload}.${signature.slice(0, -1)}${signature.endsWith("A") ? "B" : "A"}`, phone, secret, now)).toBe(false);
    expect(await verifyVerificationToken(token, phone, "another-secret", now)).toBe(false);
  });
  it("rejects anything that is not a token", async () => {
    for (const junk of ["", "abc", "a.b.c", ".", undefined, null, 42]) {
      expect(await verifyVerificationToken(junk, phone, secret, now)).toBe(false);
    }
  });
});

describe("phone verification switches", () => {
  it("is off while the Twilio secrets do not exist", () => {
    expect(twilioConfigured()).toBe(false);
  });
  it("allows only the two landing page origins", () => {
    for (const origin of ["https://acquire.margin.com.au", "https://margin-acquire-landing-page.webflow.io"]) {
      const { allowed, headers } = phoneVerifyCors(origin);
      expect(allowed).toBe(true);
      expect(headers["Access-Control-Allow-Origin"]).toBe(origin);
      expect(headers.Vary).toBe("Origin");
    }
    for (const origin of [null, "", "https://evil.example", "http://acquire.margin.com.au", "https://acquire.margin.com.au.evil.example"]) {
      const { allowed, headers } = phoneVerifyCors(origin);
      expect(allowed).toBe(false);
      expect(headers).not.toHaveProperty("Access-Control-Allow-Origin");
    }
  });
});

describe("Webflow intake and the phone verification token", () => {
  const submission = (extra: Record<string, string> = {}): WebflowSubmission => ({
    triggerType: "form_submission",
    payload: { id: "webflow-test-submission", name: "Acquire Application", submittedAt: "2026-12-08T06:09:00Z", data: {
      "First Name": "Jane", "Last Name": "Sample", Email: "jane@example.com", Phone: "0412 345 679", Timeframe: "3 months", ...extra,
    } },
  });

  it("reads the token whatever the field label and keeps it out of the form answers", () => {
    for (const label of ["phone_verification_token", "Phone Verification Token", "phone-verification-token"]) {
      const { payload } = submission({ [label]: " token-value " });
      expect(phoneVerificationToken(payload.data)).toBe("token-value");
      const lead = mapWebflowLead({ triggerType: "form_submission", payload }, "broker-fixture");
      expect(lead.custom_fields.form_answers).toEqual([{ question: "Timeframe", answer: "3 months" }]);
      expect(lead.metadata.form_answers).toEqual([{ question: "Timeframe", answer: "3 months" }]);
      expect(JSON.stringify(lead)).not.toContain("token-value");
    }
    expect(phoneVerificationToken(submission().payload.data)).toBe("");
  });
  it("leaves a lead exactly as before when there is no verification", () => {
    expect(mapWebflowLead(submission(), "broker-fixture").metadata).not.toHaveProperty("phone_verification");
    expect(mapWebflowLead(submission(), "broker-fixture")).toEqual(mapWebflowLead(submission(), "broker-fixture", false));
  });
  it("marks a verified number on the lead", () => {
    expect(mapWebflowLead(submission(), "broker-fixture", true).metadata.phone_verification).toEqual({ verified: true, method: "sms_otp" });
  });
  it("keeps or replaces the verified flag when a repeat submission is merged", () => {
    const existing = (metadata: Record<string, unknown>): ExistingLead => ({
      id: "lead-1", email: "jane@example.com", source: "Margin Acquire landing page", created_at: "2026-12-01T00:00:00Z", wip_status: null, metadata,
    });
    const verified = { phone_verification: { verified: true, method: "sms_otp" } };
    const noPhone = submission(); delete noPhone.payload.data.Phone;
    expect(mergeRepeatSubmission(existing({}), mapWebflowLead(submission(), "b", true)).metadata.phone_verification).toEqual(verified.phone_verification);
    expect(mergeRepeatSubmission(existing(verified), mapWebflowLead(noPhone, "b")).metadata.phone_verification).toEqual(verified.phone_verification);
    expect(mergeRepeatSubmission(existing(verified), mapWebflowLead(submission(), "b")).metadata).not.toHaveProperty("phone_verification");
  });
});
