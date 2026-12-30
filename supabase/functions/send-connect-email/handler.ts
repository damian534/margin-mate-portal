// The whole decision path for a broker-sent email, with the outside world (sign-in, database, Resend) passed in,
// so it can be tested without sending anything. Order matters: check the caller, check the deal, validate, send,
// and only after Resend accepts the message record it.
import { ASSISTANT_REFUSED, isAssistantEmail } from '../_shared/assistantAccount.ts';
import { cleanSubject, emailProblems, hasLinkToken, isKind, renderEmailHtml, renderEmailText, sameEmail, senderFor, type ConnectEmailKind } from '../_shared/connectEmail.ts';

export const ALLOWED_ROLES = ['broker', 'broker_staff', 'super_admin'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type Caller = { id: string; /** The verified sign-in email, never the editable profile one. */ signInEmail?: string | null; email: string | null; name: string | null; roles: string[] };
/** Everything about the deal that the send relies on, read from the database and never from the browser. */
export type EmailContext = {
  leadId: string;
  /** The fact find this email belongs in: the one it was sent from, otherwise the deal's own fact find (see auditFactFind). Null only when the deal has none. */
  factFindId: string | null;
  clientEmail: string | null; clientFirstName: string | null;
  /** The primary applicant's active personal link, if they hold one. */
  link: { factFindId: string; applicantId: string; expiresAt: string } | null;
};
export type Outgoing = { from: string; replyTo: string | null; to: string; subject: string; html: string; text: string; idempotencyKey: string };
export type SendOutcome = { ok: true; id: string } | { ok: false; status: number; detail: string };
export type EmailRecord = { leadId: string; factFindId: string | null; actor: string; kind: ConnectEmailKind; to: string; subject: string; resendId: string; linkId: string | null; offFile: boolean };
export interface Deps {
  caller(): Promise<Caller | null>;
  /** Null when the caller cannot manage this deal or fact find. */
  context(target: { leadId?: string; factFindId?: string }): Promise<EmailContext | null>;
  /** Adds a working link beside the client's active one for this send attempt; the same attempt always gives the same link. */
  mintLink(link: NonNullable<EmailContext['link']>, attemptId: string): Promise<{ id: string; url: string; created: boolean }>;
  dropLink(id: string): Promise<void>;
  send(email: Outgoing): Promise<SendOutcome>;
  /** True when the audit trail and timeline entries were written. */
  record(entry: EmailRecord): Promise<boolean>;
}
/** Every client email shows in the fact find audit trail: a deal-view email is filed under the deal's fact find, with or without a link. */
export const auditFactFind = (sentFrom: string | null, onDeal: string | null | undefined): string | null => sentFrom ?? onDeal ?? null;
export type Reply = { status: number; body: Record<string, unknown> };
const reply = (status: number, body: Record<string, unknown>): Reply => ({ status, body });
const text = (value: unknown) => typeof value === 'string' ? value : '';

export async function handleConnectEmail(raw: unknown, deps: Deps): Promise<Reply> {
  const caller = await deps.caller();
  if (!caller) return reply(401, { error: 'Please sign in.' });
  if (!caller.roles.some(role => ALLOWED_ROLES.includes(role))) return reply(403, { error: 'Only brokers and their team can send client emails.' });
  if (isAssistantEmail(caller.signInEmail)) return reply(403, { error: ASSISTANT_REFUSED });
  const input = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const leadId = text(input.lead_id); const factFindId = text(input.fact_find_id);
  if (input.action !== 'prepare' && input.action !== 'send') return reply(400, { error: 'Unknown request.' });
  if (factFindId ? !UUID.test(factFindId) : !UUID.test(leadId)) return reply(400, { error: 'Choose a client first.' });
  const context = await deps.context(factFindId ? { factFindId } : { leadId });
  if (!context) return reply(403, { error: 'You cannot access this client.' });
  const sender = senderFor(caller.name, caller.email);
  if (input.action === 'prepare') {
    return reply(200, { ok: true, from: sender.from, reply_to: sender.replyTo, client_email: context.clientEmail, client_first_name: context.clientFirstName, broker_name: caller.name, link_available: !!context.link });
  }

  const kind = input.kind; const attemptId = text(input.attempt_id);
  if (!isKind(kind) || !UUID.test(attemptId)) return reply(400, { error: 'Unknown request.' });
  const problems = emailProblems({ to: input.to, subject: input.subject, body: input.body, linkAvailable: !!context.link });
  if (Object.keys(problems).length) return reply(400, { error: Object.values(problems)[0], fields: problems });
  const to = text(input.to).trim(); const subject = cleanSubject(text(input.subject)); const body = text(input.body);

  let link: { id: string; url: string; created: boolean } | null = null;
  if (hasLinkToken(body) && context.link) {
    try { link = await deps.mintLink(context.link, attemptId); }
    catch { return reply(500, { error: 'The client’s secure link could not be prepared, so the email was not sent. Please try again.', sent: false }); }
  }
  // A document request opens the client's page on their documents, even when their fact find is not finished yet.
  const url = link ? (kind === 'document_request' ? `${link.url}#documents` : link.url) : null;
  const result = await deps.send({
    from: sender.from, replyTo: sender.replyTo, to, subject,
    html: renderEmailHtml(body, kind, url), text: renderEmailText(body, kind, url),
    idempotencyKey: `connect-email-${attemptId}`,
  });
  if (result.ok === false) {
    // Another copy of this same attempt is in flight or already went: say so rather than invite a duplicate.
    if (result.status === 409) return reply(409, { error: 'This email is already being sent, or has just been sent. Check the audit trail before trying again.', sent: false });
    // The email service refused the message, so nobody received the link made for it: remove it and leave no orphan.
    // Status 0 means no answer came back (the email may have gone), so that link is kept and the same attempt can safely be confirmed again.
    if (result.status === 0) return reply(504, { error: 'We could not confirm whether the email was sent. Press Confirm send again — the same email cannot go twice.', sent: null });
    if (link?.created) await deps.dropLink(link.id).catch(() => undefined);
    return reply(502, { error: `The email was not sent. ${result.detail}`.trim(), sent: false });
  }
  let logged = false;
  try {
    logged = await deps.record({
      leadId: context.leadId, factFindId: context.factFindId ?? (link ? context.link!.factFindId : null), actor: caller.id, kind, to, subject,
      resendId: result.id, linkId: link?.id ?? null, offFile: !!context.clientEmail && !sameEmail(to, context.clientEmail),
    });
  } catch { logged = false; }
  return reply(200, { ok: true, sent: true, logged, id: result.id, to, link_included: !!link });
}
