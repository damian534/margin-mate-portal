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

export function mapWebflowLead(submission: WebflowSubmission, brokerId: string) {
  const { payload } = submission;
  const field = (name: string) => payload.data[name]?.trim() || "";
  const answers = Object.entries(payload.data)
    .filter(([name]) => !["First Name", "Last Name", "Email", "Phone"].includes(name))
    .map(([question, answer]) => ({ question, answer: answer.trim() }));
  return {
    first_name: field("First Name") || "Unknown",
    last_name: field("Last Name"),
    email: field("Email").toLowerCase() || null,
    phone: field("Phone") || null,
    loan_purpose: field("What They Need") || null,
    source: "Margin Acquire landing page",
    status: "New application",
    // The existing CRM stage lives in wip_status, not the lead-status menu.
    wip_status: "new_application",
    broker_id: brokerId,
    referral_partner_id: null,
    webflow_submission_id: payload.id,
    created_at: new Date(payload.submittedAt).toISOString(),
    custom_fields: { form_answers: answers },
    metadata: {
      webflow: { form_name: payload.name, submission_id: payload.id, submitted_at: payload.submittedAt },
      form_answers: answers,
    },
  };
}

export function isSubmissionDuplicate(error: { code?: string } | null): boolean {
  return error?.code === "23505";
}