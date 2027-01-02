// The whole decision path for a broker-sent email, with the outside world (sign-in, database, Resend) passed in,
// so it can be tested without sending anything. Order matters: check the caller, check the deal, validate, send,
// and only after Resend accepts the message record it.
import { ASSISTANT_REFUSED, isAssistantEmail } from '../_shared/assistantAccount.ts';
import { type DealDocument, type Recipient, sameAddress } from '../_shared/documentRecipients.ts';
import { carriedEntries, fixLabel, hasUpdates, selectUpdates, plainLine, sentBackLabel, updatesSummary, type DocumentUpdates } from '../_shared/documentUpdates.ts';
import { DOCUMENTS, DOCUMENT_REQUEST_SUBJECT, FIRST_NAME, OUTSTANDING_PURPOSES, OUTSTANDING_SUBJECT, outstandingBody, cleanSubject, documentRequestBody, emailProblems, hasLinkToken, isKind, renderEmailHtml, renderEmailText, sameEmail, senderFor, type ConnectEmailKind } from '../_shared/connectEmail.ts';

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
  link: PersonalLink | null;
  /** Every applicant on the deal's fact find, with the address and link saved for each. Absent when there is no fact find. */
  recipients?: DealApplicant[];
  /** People on the deal who are not on the fact find, so they have no personal link and are never emailed from it. */
  notOnFactFind?: string[];
};
/** `expiresAt` is null when the applicant holds no active link: one is then created with the usual expiry. */
export type PersonalLink = { factFindId: string; applicantId: string; expiresAt: string | null };
export type DealApplicant = Recipient & { link: PersonalLink; /** When a document request last went to them. */ lastEmailedAt: string | null; /** What they still owe, and what they have not been told yet. */ updates?: DocumentUpdates; /** The same, as it will read once every rejected document is asked for again. Previews of a selection only. */ updatesAskingDeclined?: DocumentUpdates; /** The deal's own documents this applicant is emailed about, and their record on that list. */ dealDocuments?: DealDocument[]; dealApplicantId?: string | null };
/** What happened to one applicant's email. `unknown` means no answer came back: confirming the same attempt again is safe. */
export type RecipientResult = { applicant_id: string; name: string; to: string; status: 'sent' | 'failed' | 'unknown'; logged?: boolean; error?: string };
export type Outgoing = { from: string; replyTo: string | null; to: string; subject: string; html: string; text: string; idempotencyKey: string };
export type SendOutcome = { ok: true; id: string } | { ok: false; status: number; detail: string };
export type EmailRecord = { leadId: string; factFindId: string | null; actor: string; kind: ConnectEmailKind; to: string; subject: string; resendId: string; linkId: string | null; offFile: boolean; /** Set when the email went to one applicant of a joint deal. */ recipientName?: string | null };
export interface Deps {
  caller(): Promise<Caller | null>;
  /** Null when the caller cannot manage this deal or fact find. */
  context(target: { leadId?: string; factFindId?: string }): Promise<EmailContext | null>;
  /** Adds a working link beside the client's active one for this send attempt; the same attempt always gives the same link. */
  mintLink(link: PersonalLink, attemptId: string): Promise<{ id: string; url: string; created: boolean }>;
  dropLink(id: string): Promise<void>;
  send(email: Outgoing): Promise<SendOutcome>;
  /** Marks the updates an email carried as sent, by item and the time each was added. */
  markSent?(applicantId: string, entries: Record<string, string>): Promise<void>;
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
  const update = input.action === 'update_preview' || input.action === 'update_send';
  if (input.action !== 'prepare' && input.action !== 'send' && !update) return reply(400, { error: 'Unknown request.' });
  if (factFindId ? !UUID.test(factFindId) : !UUID.test(leadId)) return reply(400, { error: 'Choose a client first.' });
  const context = await deps.context(factFindId ? { factFindId } : { leadId });
  if (!context) return reply(403, { error: 'You cannot access this client.' });
  const sender = senderFor(caller.name, caller.email);
  if (update) return updateOne(input, { context, caller, sender, deps });
  if (input.action === 'prepare') {
    return reply(200, { ok: true, from: sender.from, reply_to: sender.replyTo, client_email: context.clientEmail, client_first_name: context.clientFirstName, broker_name: caller.name, link_available: !!context.link, not_on_fact_find: context.notOnFactFind ?? [],
      recipients: (context.recipients ?? []).map(person => ({ applicant_id: person.applicantId, name: person.name, first_name: person.firstName, primary: person.primary, email: person.email, bad_email: person.badEmail, link_active: !!person.link.expiresAt, last_emailed_at: person.lastEmailedAt })) });
  }

  const kind = input.kind; const attemptId = text(input.attempt_id);
  if (!isKind(kind) || !UUID.test(attemptId)) return reply(400, { error: 'Unknown request.' });
  const everyone = context.recipients ?? [];
  if (kind === 'document_request' && input.recipients !== undefined) return sendToEach(input, { attemptId, everyone, context, caller, sender, deps });
  // A single address can only ever carry one link, so on a joint deal a request must name each applicant.
  if (kind === 'document_request' && everyone.length > 1) return reply(409, { error: 'This deal has more than one applicant, and each needs their own email and link. Refresh the page and open the request again. Nothing was sent.', sent: false });
  const problems = emailProblems({ to: input.to, subject: input.subject, body: input.body, linkAvailable: !!context.link });
  if (Object.keys(problems).length) return reply(400, { error: Object.values(problems)[0], fields: problems });
  const to = text(input.to).trim(); const subject = cleanSubject(text(input.subject)); const body = text(input.body);
  // An email typed to a co-applicant's own address carries their link, never the main applicant's.
  const other = sameEmail(to, context.clientEmail) ? undefined : everyone.find(person => !person.primary && sameAddress(person.email, to));
  const result = await deliver({ link: other?.link ?? context.link, attemptId, key: `connect-email-${attemptId}`, kind, to, subject, body, offFile: !!context.clientEmail && !other && !sameEmail(to, context.clientEmail), recipientName: other?.name ?? null }, { context, caller, sender, deps });
  if (result.status === 'sent') return reply(200, { ok: true, sent: true, logged: result.logged, id: result.id, to, link_included: result.linkIncluded });
  return reply(result.code, { error: result.error, sent: result.status === 'unknown' ? null : false });
}

type World = { context: EmailContext; caller: Caller; sender: ReturnType<typeof senderFor>; deps: Deps };
type Delivery = { status: 'sent'; id: string; logged: boolean; linkIncluded: boolean } | { status: 'failed' | 'unknown'; code: number; error: string };
/** One email to one person: their link, the send, and the record. Each call succeeds or fails on its own. */
async function deliver(email: { link: PersonalLink | null; attemptId: string; key: string; kind: ConnectEmailKind; to: string; subject: string; body: string; offFile: boolean; recipientName: string | null; /** What a selection carried, when it is less than everything they owe. */ updates?: DocumentUpdates }, { context, caller, sender, deps }: World): Promise<Delivery> {
  const { kind, to, subject, body } = email;
  let link: { id: string; url: string; created: boolean } | null = null;
  if (hasLinkToken(body) && email.link) {
    try { link = await deps.mintLink(email.link, email.attemptId); }
    catch { return { status: 'failed', code: 500, error: 'The client’s secure link could not be prepared, so the email was not sent. Please try again.' }; }
  }
  // A document request opens the client's page on their documents, even when their fact find is not finished yet.
  const url = link ? (kind === 'document_request' ? `${link.url}#documents` : link.url) : null;
  const result = await deps.send({ from: sender.from, replyTo: sender.replyTo, to, subject, html: renderEmailHtml(body, kind, url), text: renderEmailText(body, kind, url), idempotencyKey: email.key });
  if (result.ok === false) {
    // Another copy of this same attempt is in flight or already went: say so rather than invite a duplicate.
    if (result.status === 409) return { status: 'failed', code: 409, error: 'This email is already being sent, or has just been sent. Check the audit trail before trying again.' };
    // The email service refused the message, so nobody received the link made for it: remove it and leave no orphan.
    // Status 0 means no answer came back (the email may have gone), so that link is kept and the same attempt can safely be confirmed again.
    if (result.status === 0) return { status: 'unknown', code: 504, error: 'We could not confirm whether the email was sent. Press Confirm send again — the same email cannot go twice.' };
    if (link?.created) await deps.dropLink(link.id).catch(() => undefined);
    return { status: 'failed', code: 502, error: `The email was not sent. ${result.detail}`.trim() };
  }
  // Whatever this email told them is no longer waiting to be sent, whichever screen it went from.
  const updates = email.updates ? email.updates : kind === 'document_request' && link ? context.recipients?.find(person => person.applicantId === email.link!.applicantId)?.updates : undefined;
  const carried = updates ? carriedEntries(updates, body) : {}; let marked = true;
  if (Object.keys(carried).length) try { await deps.markSent?.(email.link!.applicantId, carried); } catch { marked = false; }
  let logged = false;
  try {
    logged = await deps.record({
      leadId: context.leadId, factFindId: context.factFindId ?? (link ? email.link!.factFindId : null), actor: caller.id, kind, to, subject,
      resendId: result.id, linkId: link?.id ?? null, offFile: email.offFile, ...(email.recipientName ? { recipientName: email.recipientName } : {}),
    });
  } catch { logged = false; }
  return { status: 'sent', id: result.id, logged: logged && marked, linkIncluded: !!link };
}

/**
 * A document request on a joint deal: one separate email per applicant. The address and link come from the database; the page
 * says only which applicant each message is for, and must account for every applicant so nobody is left out unnoticed.
 */
async function sendToEach(input: Record<string, unknown>, { attemptId, everyone, ...world }: World & { attemptId: string; everyone: DealApplicant[] }): Promise<Reply> {
  const refuse = (error: string) => reply(400, { error: `${error} Nothing was sent.`, sent: false });
  const messages = (Array.isArray(input.recipients) ? input.recipients : []).map(row => (row ?? {}) as Record<string, unknown>);
  const left = new Set(Array.isArray(input.not_emailing) ? input.not_emailing.map(text) : []);
  const subject = cleanSubject(text(input.subject));
  if (!messages.length) return refuse('Choose at least one applicant.');
  const ids = messages.map(row => text(row.applicant_id));
  if (new Set(ids).size !== ids.length) return refuse('An applicant is listed twice.');
  const ready: { person: DealApplicant; body: string }[] = [];
  for (const row of messages) {
    const person = everyone.find(one => one.applicantId === row.applicant_id); const body = text(row.body);
    if (!person) return refuse('One of these people is no longer on this deal’s fact find. Close this window and open it again.');
    if (!person.email) return refuse(`${person.name} has no valid email address.`);
    if (!sameEmail(text(row.to), person.email)) return refuse(`The email address saved for ${person.name} has changed. Close this window and open it again to check it.`);
    const problems = emailProblems({ to: person.email, subject, body, linkAvailable: true });
    if (Object.keys(problems).length) return reply(400, { error: Object.values(problems)[0], fields: problems, sent: false });
    if (!hasLinkToken(body)) return refuse(`The message for ${person.name} does not include their own link.`);
    if (body.includes(DOCUMENTS) || body.includes(FIRST_NAME)) return refuse(`The message for ${person.name} is not filled in.`);
    ready.push({ person, body });
  }
  const forgotten = everyone.filter(person => !ids.includes(person.applicantId) && !left.has(person.applicantId));
  if (forgotten.length) return refuse(`${forgotten.map(person => person.name).join(' and ')} would be left out. Close this window and open it again.`);
  const results: RecipientResult[] = [];
  // One at a time, so a problem with one applicant's email never touches another's, and each is recorded as it goes.
  for (const { person, body } of ready) {
    const base = { applicant_id: person.applicantId, name: person.name, to: person.email! };
    let outcome: Delivery;
    try { outcome = await deliver({ link: person.link, attemptId, key: `connect-email-${attemptId}-${person.applicantId}`, kind: 'document_request', to: person.email!, subject, body, offFile: false, recipientName: person.name }, world); }
    catch { outcome = { status: 'unknown', code: 504, error: 'We could not confirm whether the email was sent. Press Retry — the same email cannot go twice.' }; }
    results.push(outcome.status === 'sent' ? { ...base, status: 'sent', logged: outcome.logged } : { ...base, status: outcome.status, error: outcome.error });
  }
  return reply(200, { ok: results.every(row => row.status === 'sent'), results });
}

/**
 * "Send updates to [Name]": one email to one applicant with everything they still owe. With `items`, it is “Request selected”:
 * only the documents staff ticked, the deal's own (`deal_documents`) included, still as one email. The address, wording and list
 * are built here from saved records. With `purpose` as well (Resend link, Send what’s outstanding) it must be everything they owe on their fact find list. The page sends back what it showed only so a send is refused when that is no longer what would go.
 */
async function updateOne(input: Record<string, unknown>, world: World): Promise<Reply> {
  const { context, caller, sender } = world; const preview = input.action === 'update_preview'; const selecting = Array.isArray(input.items);
  const person = (context.recipients ?? []).find(one => one.applicantId === input.applicant_id); const all = preview && selecting ? person?.updatesAskingDeclined : person?.updates;
  if (!person || !all) return reply(400, { error: 'This applicant is no longer on the deal’s fact find. Refresh the page. Nothing was sent.', sent: false });
  const ids = new Set(selecting && Array.isArray(input.deal_documents) ? input.deal_documents.map(text) : []); const dealDocs = (person.dealDocuments ?? []).filter(doc => ids.has(doc.id));
  const updates = selecting ? selectUpdates(all, (input.items as unknown[]).map(text)) : all;
  if (!updates || dealDocs.length !== ids.size) return reply(409, { error: `One of these documents is no longer waiting on ${person.name}. Close this window and check the list again. Nothing was sent.`, sent: false, changed: true });
  if (selecting && !updates.lines.length && !dealDocs.length) return reply(400, { error: 'Choose at least one document. Nothing was sent.', sent: false });
  const purpose = selecting ? OUTSTANDING_PURPOSES.find(one => one === input.purpose) : undefined; const owed = (person.updatesAskingDeclined ?? all).lines.length;
  if (purpose && updates.lines.length !== owed) return reply(409, { error: `${person.name}’s list has just changed. Close this window and open it again. Nothing was sent.`, sent: false, changed: true });
  const back = dealDocs.filter(doc => doc.status === 'rejected').map(doc => sentBackLabel(doc.name, doc.rejection_reason)); const fresh = dealDocs.filter(doc => doc.status !== 'rejected').map(doc => plainLine(doc.name)); const lines = (kind: string) => updates.lines.filter(line => line.kind === kind).map(line => line.label);
  const subject = purpose ? OUTSTANDING_SUBJECT[purpose] : DOCUMENT_REQUEST_SUBJECT;
  const body = purpose ? outstandingBody({ purpose, firstName: person.firstName, fix: [...lines('reupload'), ...back].map(fixLabel), waiting: [...lines('outstanding'), ...fresh], brokerName: caller.name })
    : documentRequestBody({ firstName: person.firstName, items: [...updates.lines.map(line => line.label), ...dealDocs.map(doc => doc.status === 'rejected' ? sentBackLabel(doc.name, doc.rejection_reason) : plainLine(doc.name))], brokerName: caller.name });
  if (preview) return reply(200, { ok: true, from: sender.from, reply_to: sender.replyTo, applicant_id: person.applicantId, name: person.name, to: person.email, bad_email: person.badEmail, subject, body, summary: updatesSummary(updates), held: updates.held.map(item => item.name), link_active: !!person.link.expiresAt, last_emailed_at: person.lastEmailedAt });
  if (!selecting && !hasUpdates(updates)) return reply(409, { error: `There is nothing new to send to ${person.name}. It may have just been sent — check the history.`, sent: false });
  if (!person.email) return reply(400, { error: `${person.name} has no valid email address. Nothing was sent.`, sent: false });
  if (!sameEmail(text(input.to), person.email) || text(input.body) !== body) return reply(409, { error: `Something changed for ${person.name} since this preview. Close it and open it again to check the latest version. Nothing was sent.`, sent: false, changed: true });
  const problems = emailProblems({ to: person.email, subject, body, linkAvailable: true });
  if (Object.keys(problems).length) return reply(400, { error: Object.values(problems)[0], sent: false });
  const confirmed = text(input.attempt_id); if (selecting && !UUID.test(confirmed)) return reply(400, { error: 'Unknown request.', sent: false });
  // The attempt is named after the updates themselves, so two presses, two tabs or two people still make one email. A selection may
  // repeat something already asked for, so it is named after the review it was confirmed in: a retry of that is still one email.
  const batch = selecting ? confirmed : updates.lines.filter(line => line.pending).map(line => `${line.entry}@${updates.entries[line.entry!].at}`).sort().join('|');
  const attemptId = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${person.applicantId}|${batch}`)))).map(byte => byte.toString(16).padStart(2, '0')).join('');
  const result = await deliver({ link: person.link, attemptId, key: `connect-${selecting ? 'selection' : 'update'}-${attemptId}`, kind: 'document_request', to: person.email, subject, body, offFile: false, recipientName: person.name, updates }, world);
  if (result.status === 'sent') return reply(200, { ok: true, sent: true, logged: result.logged, name: person.name, to: person.email });
  return reply(result.code, { error: result.error, sent: result.status === 'unknown' ? null : false });
}
