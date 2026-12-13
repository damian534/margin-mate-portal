// Sending and opt-out checks shared by the workflow worker and the builder function.
// deno-lint-ignore-file no-explicit-any
import { cleanAttachments, MAX_ATTACHMENT_BYTES, type EmailAttachment } from "./workflowRules.ts";

export const WORKFLOW_FROM = "Margin Finance <notifications@margin.com.au>";
export interface EmailFile { filename: string; content: string; content_type: string }

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** Reads each attached PDF from the private store. Any file that cannot be read fails the whole set, so an email never goes without it. */
export async function loadAttachments(db: any, attachments: unknown): Promise<{ ok: true; files: EmailFile[] } | { ok: false; detail: string }> {
  const wanted: EmailAttachment[] = cleanAttachments(attachments);
  if (Array.isArray(attachments) && wanted.length !== attachments.length) return { ok: false, detail: "An attachment on this step is not a valid PDF attachment" };
  const files: EmailFile[] = [];
  for (const attachment of wanted) {
    try {
      const { data, error } = await db.storage.from(attachment.bucket).download(attachment.path);
      if (error || !data) return { ok: false, detail: `The attachment "${attachment.name}" could not be found` };
      const bytes = new Uint8Array(await data.arrayBuffer());
      if (!bytes.length || bytes.length > MAX_ATTACHMENT_BYTES) return { ok: false, detail: `The attachment "${attachment.name}" is empty or larger than 10 MB` };
      if (String.fromCharCode(...bytes.subarray(0, 4)) !== "%PDF") return { ok: false, detail: `The attachment "${attachment.name}" is not a PDF` };
      files.push({ filename: attachment.name, content: toBase64(bytes), content_type: "application/pdf" });
    } catch {
      return { ok: false, detail: `The attachment "${attachment.name}" could not be loaded` };
    }
  }
  return { ok: true, files };
}

export type SendResult = { ok: true; id: string } | { ok: false; status: number; retry: boolean; detail: string };

/** Sends through Resend the same way send-email does. Never throws and never logs the recipient. */
export async function sendWorkflowEmail(input: {
  to: string; subject: string; html: string; text: string; replyTo?: string | null; idempotencyKey?: string; unsubscribeUrl?: string;
  from?: string; attachments?: EmailFile[];
}): Promise<SendResult> {
  const key = Deno.env.get("RESEND_API_KEY");
  if (!key) return { ok: false, status: 0, retry: false, detail: "Email sending is not configured" };
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json", Authorization: `Bearer ${key}`,
        ...(input.idempotencyKey ? { "Idempotency-Key": input.idempotencyKey } : {}),
      },
      body: JSON.stringify({
        from: input.from || WORKFLOW_FROM, to: [input.to], subject: input.subject, html: input.html, text: input.text,
        ...(input.replyTo ? { reply_to: [input.replyTo] } : {}),
        ...(input.attachments?.length ? { attachments: input.attachments } : {}),
        ...(input.unsubscribeUrl ? { headers: { "List-Unsubscribe": `<${input.unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } } : {}),
      }),
      signal: AbortSignal.timeout(input.attachments?.length ? 30_000 : 15_000),
    });
    const data = await response.json().catch(() => null);
    if (response.ok && data?.id) return { ok: true, id: String(data.id) };
    const detail = String(data?.message ?? data?.name ?? "Email provider error").slice(0, 300);
    return { ok: false, status: response.status, retry: response.status === 429 || response.status >= 500, detail: `[${response.status}] ${detail}` };
  } catch (error) {
    return { ok: false, status: 0, retry: true, detail: error instanceof Error ? error.name : "Network error" };
  }
}

const likeEscape = (value: string) => value.replace(/[\\%_]/g, character => `\\${character}`);

/** True when this address has opted out of the brokerage's emails. Throws if it cannot be checked. */
export async function emailOptedOut(db: any, brokerId: string, email: string): Promise<boolean> {
  const address = email.trim().toLowerCase();
  if (!address) return false;
  const [optouts, suppressions] = await Promise.all([
    db.from("client_workflow_optouts").select("id").eq("broker_id", brokerId).eq("channel", "email").eq("recipient", address).limit(1),
    db.from("email_suppressions").select("id").eq("broker_id", brokerId).ilike("email", likeEscape(address)).limit(1),
  ]);
  if (optouts.error || suppressions.error) throw new Error("Could not check opt-outs");
  return !!optouts.data?.length || !!suppressions.data?.length;
}

/** Why this lead must not be emailed, or null. Throws if it cannot be checked, so nothing is sent on a guess. */
export async function leadEmailBlock(
  db: any, lead: { id: string; broker_id: string; email: string | null; source_contact_id?: string | null },
): Promise<string | null> {
  if (lead.email && await emailOptedOut(db, lead.broker_id, lead.email)) return "The client unsubscribed or is on the do-not-email list";
  if (lead.source_contact_id) {
    const { data, error } = await db.from("contacts").select("email_opt_out").eq("id", lead.source_contact_id).maybeSingle();
    if (error) throw new Error("Could not check opt-outs");
    if (data?.email_opt_out) return "The contact is marked as opted out of email";
  }
  const { data, error } = await db.from("lead_consents").select("granted").eq("lead_id", lead.id).eq("consent_type", "email_follow_up")
    .is("applicant_id", null).order("updated_at", { ascending: false }).limit(1);
  if (error) throw new Error("Could not check opt-outs");
  if (data?.length && data[0].granted === false) return "Email follow-up consent is recorded as not given";
  return null;
}
