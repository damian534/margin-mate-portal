// The manual "Send close-off email and close file" action for one deal. Dependency-free: the function supplies the
// real reads, email send and close; tests supply fixtures. The order is fixed here — check the file can be closed,
// send the email, and close only once the email was accepted. Nothing in this module runs on a schedule and it does
// not look at whether the Close-off final reminder is On or Off: a person confirming the dialog is the safeguard.
import { DEFAULT_REMINDERS, FINAL_KEY, fill, subjectLine, unfilled, type Values } from './factFindReminders.ts';

export const CLOSE_OFF_REASON = 'Closed off, no response';
export const CLOSE_OFF_SAFEGUARD = 'This is a manual action for this deal only. It works whether the “Close-off final” reminder in Settings is On or Off — this confirmation is the safeguard.';
export interface CloseOffDeal { id: string; name: string; firstName: string; email: string | null; brokerId: string | null; /** How many times this file has been closed before. */ closedBefore: number }
export interface CloseOffCheck { stage_label: string | null; links_active: number; portal_links_active: number; /** False when the file is open but not on the Onboarding board. */ onboarding?: boolean }
export interface CloseOffWording { subject: string; body: string }
export interface CloseOffEmail { to: string; subject: string; body: string }
export interface CloseOffPreview extends CloseOffEmail { name: string; stageLabel: string | null; links: number; portalLinks: number; /** False when the file is not on the Onboarding board: reopening then returns it to Onboarding, not this stage. */ onboarding?: boolean; /** Exactly what the client will see as the sender. */ from: string; /** Where the client's reply goes. */ replyTo: string | null }
export interface CloseOffDeps {
  /** The deal as the signed-in person may read it; null when they have no access. */
  deal: (leadId: string) => Promise<CloseOffDeal | null>;
  /** Throws, changing nothing, when the file cannot be closed now. */
  check: (leadId: string) => Promise<CloseOffCheck>;
  /** The brokerage's saved Close-off final wording; null when nothing is saved. */
  wording: (brokerId: string) => Promise<CloseOffWording | null>;
  brokerName: (brokerId: string) => Promise<string>;
  /** Who the email comes from and where replies go, from the brokerage's saved “Send as” choice. */
  sender: (brokerId: string | null) => Promise<{ from: string; replyTo: string | null }>;
  /** Hands the email to the sender. sent: false means it was refused for this address. Throws when sending fails. */
  send: (email: CloseOffEmail, deal: CloseOffDeal, key: string) => Promise<{ sent: boolean }>;
  /** The existing Close file step with the close-off reason. Changes everything or nothing. */
  close: (leadId: string, email: CloseOffEmail) => Promise<Record<string, unknown>>;
}
export type PreviewResult = { ok: true; preview: CloseOffPreview } | { ok: false; error: string };
export type CloseOffResult = { ok: true; entry: Record<string, unknown>; sent_to: string } | { ok: false; error: string; /** True only when the email went but the close then failed. */ emailed: boolean };

const reason = (error: unknown, fallback: string) => (error instanceof Error && error.message) || fallback;
const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
export const defaultWording = (): CloseOffWording => { const d = DEFAULT_REMINDERS.find(r => r.key === FINAL_KEY)!; return { subject: d.subject, body: d.body }; };
/** One send per closing of a file: a double press cannot email twice, a file reopened and closed off again can. */
export const closeOffKey = (deal: Pick<CloseOffDeal, 'id' | 'closedBefore'>) => `close-off-${deal.id}-${deal.closedBefore}`;

/** The email with the client's details filled in, or why it cannot be sent as saved. */
export function renderCloseOff(wording: CloseOffWording, values: Values): { ok: true; subject: string; body: string } | { ok: false; error: string } {
  const left = [...new Set([...unfilled(wording.subject, values, false), ...unfilled(wording.body, values, false)])];
  if (left.length) return { ok: false, error: `The saved “Close-off final” wording uses ${left.join(', ')}, which cannot be filled in for a close-off email. Remove it in Settings › Reminders › Close Off, then try again.` };
  const subject = subjectLine(wording.subject, values); const body = fill(wording.body, values).trim();
  if (!subject || !body) return { ok: false, error: 'The saved “Close-off final” wording has no subject or no message. Fix it in Settings › Reminders › Close Off.' };
  return { ok: true, subject, body };
}

/** What confirming would send and do. Reads only: nothing is sent, closed or changed. */
export async function previewCloseOff(deps: Pick<CloseOffDeps, 'deal' | 'check' | 'wording' | 'brokerName' | 'sender'>, leadId: string): Promise<PreviewResult> {
  try {
    const deal = await deps.deal(leadId);
    if (!deal) return { ok: false, error: 'You don’t have access to this deal.' };
    const to = (deal.email ?? '').trim();
    if (!to) return { ok: false, error: `${deal.name} has no client email on the deal, so a close-off email cannot be sent. Add an email, or use “Close file” to close without emailing.` };
    if (!EMAIL.test(to)) return { ok: false, error: `The client email on this deal (${to}) is not a valid address. Correct it on the deal, then try again.` };
    const check = await deps.check(leadId);
    const wording = (deal.brokerId && await deps.wording(deal.brokerId)) || defaultWording();
    const values: Values = { first_name: deal.firstName.trim() || 'there', broker_name: (deal.brokerId && (await deps.brokerName(deal.brokerId)).trim()) || 'Margin Finance' };
    const email = renderCloseOff(wording, values);
    if (email.ok === false) return { ok: false, error: email.error };
    const sender = await deps.sender(deal.brokerId);
    return { ok: true, preview: { name: deal.name, to, from: sender.from, replyTo: sender.replyTo, subject: email.subject, body: email.body, stageLabel: check.stage_label ?? null, onboarding: check.onboarding !== false, links: check.links_active ?? 0, portalLinks: check.portal_links_active ?? 0 } };
  } catch (error) { return { ok: false, error: reason(error, 'The close-off email could not be prepared. Please try again.') }; }
}

/**
 * Sends the email the person confirmed and then closes the file. If the deal's email or the saved wording changed
 * since they saw the preview, or the email is not accepted, nothing is closed and nothing changes.
 */
export async function runCloseOff(deps: CloseOffDeps, leadId: string, confirmed: CloseOffEmail): Promise<CloseOffResult> {
  const prepared = await previewCloseOff(deps, leadId);
  if (prepared.ok === false) return { ok: false, error: prepared.error, emailed: false };
  const { to, subject, body } = prepared.preview;
  if (to.toLowerCase() !== confirmed.to.trim().toLowerCase() || subject !== confirmed.subject || body !== confirmed.body)
    return { ok: false, error: 'The client’s email address or the saved wording changed after this preview was opened. Nothing was sent and the file is still open — close this box and open it again to review the current email.', emailed: false };
  const deal = (await deps.deal(leadId))!;
  const email = { to, subject, body };
  try {
    const result = await deps.send(email, deal, closeOffKey(deal));
    if (!result.sent) return { ok: false, error: `${to} is on your do-not-email list (unsubscribed or bounced), so the close-off email was not sent. The file is still open and nothing was changed.`, emailed: false };
  } catch (error) {
    return { ok: false, error: `The close-off email could not be sent, so the file is still open and nothing was changed. ${reason(error, '')}`.trim(), emailed: false };
  }
  try {
    const entry = await deps.close(leadId, email);
    if (entry?.kind !== 'closed') throw new Error('The file was not closed.');
    return { ok: true, entry, sent_to: to };
  } catch (error) {
    return { ok: false, emailed: true, error: `The close-off email was sent to ${to}, but the file could not be closed: ${reason(error, 'please try again')}. Close it with “Close file” — do not send the email again.` };
  }
}
