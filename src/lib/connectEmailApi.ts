import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import type { ConnectEmailKind, OutstandingPurpose } from '../../supabase/functions/_shared/connectEmail';

export type ConnectEmailTarget = { leadId?: string; factFindId?: string };
/** What the server knows about this client and sender; the browser never supplies any of it. */
export type ConnectEmailContext = { from: string; replyTo: string | null; clientEmail: string | null; clientFirstName: string | null; brokerName: string | null; linkAvailable: boolean; /** Every applicant on the fact find, main applicant first. */ recipients?: EmailRecipient[]; /** On the deal but not on the fact find, so never emailed from it. */ notOnFactFind?: string[] };
export type EmailRecipient = { applicantId: string; name: string; firstName: string; email: string | null; badEmail: string | null; linkActive: boolean; lastEmailedAt: string | null };
export type EmailResult = { applicantId: string; status: 'sent' | 'failed' | 'unknown'; error?: string; logged?: boolean };
/** `sent` is false when the email definitely did not go, null when that could not be confirmed. */
export class ConnectEmailError extends Error { constructor(message: string, public sent: boolean | null = false) { super(message); } }

async function call(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('send-connect-email', { body });
  if (!error) return data as Record<string, unknown>;
  if (!(error instanceof FunctionsHttpError)) throw new ConnectEmailError('We could not confirm whether the email was sent. Press Confirm send again — the same email cannot go twice.', null);
  const details = await error.context.json().catch(() => null);
  throw new ConnectEmailError(details?.error ?? 'The email was not sent. Please try again.', details?.sent === null ? null : false);
}
const target = (to: ConnectEmailTarget) => to.factFindId ? { fact_find_id: to.factFindId } : { lead_id: to.leadId };

/** Reads the sender, the client's email on file and whether they hold an active link. Creates and changes nothing. */
export async function prepareConnectEmail(to: ConnectEmailTarget): Promise<ConnectEmailContext> {
  const data = await call({ action: 'prepare', ...target(to) });
  return { from: String(data.from ?? ''), replyTo: (data.reply_to as string | null) ?? null, clientEmail: (data.client_email as string | null) ?? null, clientFirstName: (data.client_first_name as string | null) ?? null, brokerName: (data.broker_name as string | null) ?? null, linkAvailable: !!data.link_available, notOnFactFind: (data.not_on_fact_find as string[] | undefined) ?? [],
    recipients: ((data.recipients as Record<string, unknown>[] | undefined) ?? []).map(row => ({ applicantId: String(row.applicant_id), name: String(row.name), firstName: String(row.first_name), email: (row.email as string | null) ?? null, badEmail: (row.bad_email as string | null) ?? null, linkActive: !!row.link_active, lastEmailedAt: (row.last_emailed_at as string | null) ?? null })) };
}
/** Sends one email. `attemptId` stays the same for a retry of the same reviewed email, so it can never go twice. */
export async function sendConnectEmail(to: ConnectEmailTarget, email: { kind: ConnectEmailKind; to: string; subject: string; body: string; attemptId: string }) {
  const data = await call({ action: 'send', ...target(to), kind: email.kind, to: email.to, subject: email.subject, body: email.body, attempt_id: email.attemptId });
  return { logged: !!data.logged, linkIncluded: !!data.link_included };
}
/**
 * A joint deal's document request: one email per applicant, each answered separately. `notEmailing` names everyone left out, so
 * the server can refuse if somebody was missed. A retry sends the same `attemptId` and only the applicants still waiting.
 */
export async function sendJointRequest(to: ConnectEmailTarget, email: { subject: string; attemptId: string; messages: { applicantId: string; to: string; body: string }[]; notEmailing: string[] }): Promise<EmailResult[]> {
  const data = await call({ action: 'send', ...target(to), kind: 'document_request', subject: email.subject, attempt_id: email.attemptId, recipients: email.messages.map(row => ({ applicant_id: row.applicantId, to: row.to, body: row.body })), not_emailing: email.notEmailing });
  return ((data.results as Record<string, unknown>[] | undefined) ?? []).map(row => ({ applicantId: String(row.applicant_id), status: row.status as EmailResult['status'], error: row.error as string | undefined, logged: row.logged as boolean | undefined }));
}

/** One applicant's update email exactly as the server would send it now. */
export type UpdatePreview = { from: string; replyTo: string | null; to: string | null; badEmail: string | null; subject: string; body: string; /** Rejected documents left out because nobody has chosen to ask for them again. */ held: string[] };
/** The documents ticked for one applicant: fact find items, and the deal's own documents by id. */
export type UpdateSelection = { items: string[]; dealDocuments: string[]; /** Resend link, or Send what’s outstanding. Left out for an ordinary request. */ purpose?: OutstandingPurpose };
const selection = (only?: UpdateSelection) => only ? { items: only.items, deal_documents: only.dealDocuments, ...(only.purpose ? { purpose: only.purpose } : {}) } : {};
export async function previewUpdates(factFindId: string, applicantId: string, only?: UpdateSelection): Promise<UpdatePreview> {
  const data = await call({ action: 'update_preview', fact_find_id: factFindId, applicant_id: applicantId, ...selection(only) });
  return { from: String(data.from ?? ''), replyTo: (data.reply_to as string | null) ?? null, to: (data.to as string | null) ?? null, badEmail: (data.bad_email as string | null) ?? null, subject: String(data.subject ?? ''), body: String(data.body ?? ''), held: (data.held as string[] | undefined) ?? [] };
}
/** Sends that one email to that one applicant; refused if it is no longer what was previewed. */
export async function sendUpdates(factFindId: string, applicantId: string, shown: { to: string; body: string }, only?: UpdateSelection & { /** The same for every retry of one review. */ attemptId: string }) {
  const data = await call({ action: 'update_send', fact_find_id: factFindId, applicant_id: applicantId, to: shown.to, body: shown.body, ...selection(only), ...(only ? { attempt_id: only.attemptId } : {}) });
  return { logged: !!data.logged };
}
