// Emails a broker writes and sends to a client from Connect. Dependency-free: the composer's preview and the
// send function render from this one module, so what the broker reviews is what the client receives.
export type ConnectEmailKind = 'document_request' | 'general';
export const SECURE_LINK = '{{secure_link}}';
export const LINK_TEXT: Record<ConnectEmailKind, string> = { document_request: 'Upload your documents securely', general: 'Open your secure Margin Connect link' };
/** On a joint deal one message is written for everyone; these become each applicant's own first name and documents. */
export const FIRST_NAME = '{{first_name}}';
export const DOCUMENTS = '{{documents}}';
export const SUBJECT_MAX = 200;
export const BODY_MAX = 10_000;
export const DOCUMENT_REQUEST_SUBJECT = 'Documents needed for your application — Margin Connect';
export const NOTIFICATIONS_ADDRESS = 'notifications@margin.com.au';
const VERIFIED_DOMAIN = '@margin.com.au';
const EMAIL = /^[^\s@,;<>()"']+@[^\s@,;<>()"']+\.[A-Za-z]{2,}$/;

export const isKind = (value: unknown): value is ConnectEmailKind => value === 'document_request' || value === 'general';
/** Exactly one address: no lists, no display names. */
export const isSingleEmail = (value: unknown): value is string => typeof value === 'string' && value.length <= 254 && EMAIL.test(value);
export const hasLinkToken = (body: string) => body.includes(SECURE_LINK);
export const sameEmail = (a?: string | null, b?: string | null) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();
/** A subject is one line: line breaks and runs of spaces collapse, so nothing can be smuggled into the headers. */
export const cleanSubject = (value: string) => value.replace(/\s+/g, ' ').trim();

/**
 * The sender, exactly as the milestone emails build it: the broker's own name, from their own address when it is on
 * the verified margin.com.au domain and otherwise from notifications@margin.com.au, with replies to the broker.
 */
export function senderFor(name?: string | null, email?: string | null) {
  const display = (name ?? '').replace(/[<>"\r\n]/g, '').trim() || 'Margin Finance';
  const account = (email ?? '').trim();
  const replyTo = isSingleEmail(account) ? account : null;
  const address = replyTo && replyTo.toLowerCase().endsWith(VERIFIED_DOMAIN) ? replyTo : NOTIFICATIONS_ADDRESS;
  return { from: `${display} <${address}>`, replyTo };
}

export type FieldProblems = Partial<Record<'to' | 'subject' | 'body', string>>;
/** What stops this email being sent, by field. `linkAvailable` is whether the client holds an active personal link. */
export function emailProblems(input: { to: unknown; subject: unknown; body: unknown; linkAvailable: boolean }): FieldProblems {
  const problems: FieldProblems = {};
  const to = typeof input.to === 'string' ? input.to.trim() : '';
  const subject = typeof input.subject === 'string' ? cleanSubject(input.subject) : '';
  const body = typeof input.body === 'string' ? input.body : '';
  if (!to) problems.to = 'Enter the recipient’s email address.';
  else if (!isSingleEmail(to)) problems.to = 'Enter one valid email address — this version sends to a single recipient.';
  if (!subject) problems.subject = 'Enter a subject.';
  else if (subject.length > SUBJECT_MAX) problems.subject = `Keep the subject to ${SUBJECT_MAX} characters.`;
  if (!body.trim()) problems.body = 'Write a message.';
  else if (body.length > BODY_MAX) problems.body = `Keep the message to ${BODY_MAX.toLocaleString('en-AU')} characters.`;
  else if (hasLinkToken(body) && !input.linkAvailable) problems.body = 'This client has no active personal link, so the link can’t be included. Remove it, or issue a link first.';
  return problems;
}
/** Things the broker should see before confirming; none of them blocks the send. */
export function sendWarnings(input: { to: string; onFile?: string | null; kind: ConnectEmailKind; body: string }) {
  const warnings: string[] = [];
  if (input.onFile?.trim() && !sameEmail(input.to, input.onFile)) warnings.push(`This is going to ${input.to.trim()}, not the email on file (${input.onFile.trim()}).`);
  if (input.kind === 'document_request' && !hasLinkToken(input.body)) warnings.push('The message no longer includes the client’s secure link, so they won’t have a button to upload their documents.');
  return warnings;
}

export const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const RED = '#d72d27';
const BULLET = /^\s*[•\-*–]\s+(.*)$/;
const anchor = (label: string, url: string, button: boolean) => `<a href="${escapeHtml(url)}" style="${button ? `display:inline-block;background:${RED};color:#ffffff;padding:12px 22px;border-radius:6px;text-decoration:none;font-weight:600` : `color:${RED};font-weight:600`}">${escapeHtml(label)}</a>`;
/** Everything the broker typed is escaped first; only then does the link token become a hyperlink with readable text. */
const inline = (text: string, kind: ConnectEmailKind, url: string | null, button = false) => escapeHtml(text).split(SECURE_LINK).join(url ? anchor(LINK_TEXT[kind], url, button) : '');
/**
 * The HTML email: blank lines separate paragraphs, single line breaks are kept, and lines starting with •, - or *
 * become a bullet list. The link token shows as readable link text (a button when on a line of its own), never the raw address.
 */
export function renderEmailHtml(body: string, kind: ConnectEmailKind, linkUrl: string | null) {
  const blocks: string[] = []; let lines: string[] = []; let bullets: string[] = [];
  const flush = () => {
    if (lines.length) blocks.push(`<p style="margin:0 0 14px">${lines.join('<br>')}</p>`);
    if (bullets.length) blocks.push(`<ul style="margin:0 0 14px;padding-left:22px;list-style-type:disc">${bullets.map(item => `<li style="margin:0 0 4px">${item}</li>`).join('')}</ul>`);
    lines = []; bullets = [];
  };
  for (const raw of body.replace(/\r\n?/g, '\n').split('\n')) {
    const bullet = raw.match(BULLET);
    if (!raw.trim()) flush();
    else if (bullet) { if (lines.length) flush(); bullets.push(inline(bullet[1], kind, linkUrl)); }
    else { if (bullets.length) flush(); lines.push(inline(raw, kind, linkUrl, raw.trim() === SECURE_LINK)); }
  }
  flush();
  return `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6;color:#111111">${blocks.join('')}</div>`;
}
/** The plain-text alternative: the same words, with the address written out after the link text. */
export function renderEmailText(body: string, kind: ConnectEmailKind, linkUrl: string | null) {
  return body.replace(/\r\n?/g, '\n').split(SECURE_LINK).join(linkUrl ? `${LINK_TEXT[kind]}: ${linkUrl}` : '').trim();
}

const first = (name?: string | null) => (name ?? '').trim().split(/\s+/)[0] || 'there';
const signOff = (brokerName?: string | null) => ['Kind regards,', (brokerName ?? '').trim(), 'Margin'].filter(Boolean).join('\n');
/** Document request: exactly the items given, one bullet each, and the secure link on its own line. That link opens everything asked of them, whichever list it is on. */
export function documentRequestBody(input: { firstName?: string | null; items: string[]; brokerName?: string | null }) {
  return [`Hi ${first(input.firstName)},`, '', 'To keep your application moving, could you please upload the following documents:', '',
    ...input.items.map(item => `• ${item}`), '', SECURE_LINK, '', 'If you have any questions, just reply to this email.', '', signOff(input.brokerName)].join('\n');
}
/** Staff pressed one of these on a person: send their link again, or tell them everything they still owe. */
export const OUTSTANDING_PURPOSES = ['link', 'outstanding'] as const;
export type OutstandingPurpose = typeof OUTSTANDING_PURPOSES[number];
export const OUTSTANDING_SUBJECT: Record<OutstandingPurpose, string> = { link: 'Your secure upload link — Margin Connect', outstanding: 'What we still need from you — Margin Connect' };
/** One person's whole outstanding list and their own link: what needs a better copy (with what to fix), then what is still to come. */
export function outstandingBody(input: { purpose: OutstandingPurpose; firstName?: string | null; fix: string[]; waiting: string[]; brokerName?: string | null }) {
  const group = (title: string, items: string[]) => items.length ? [title, ...items.map(item => `• ${item}`), ''] : [];
  const list = [...group(input.fix.length === 1 ? 'This one needs a better copy:' : 'These need a better copy:', input.fix), ...group('Still to upload:', input.waiting)];
  const opening = input.purpose === 'link' ? ['Here is your secure upload link again. It is just for you, and it opens your own document list.', '', SECURE_LINK, '', 'When you have a moment, this is everything we still need from you.', '', ...list]
    : ['Here is a quick update on your documents. This is everything we still need from you.', '', ...list, 'You can add them all in one place, using your own secure link:', '', SECURE_LINK, ''];
  return [`Hi ${first(input.firstName)},`, '', ...opening, 'If anything is unclear, or you have already sent something another way, just reply to this email and we will help.', '', signOff(input.brokerName)].join('\n');
}
/** The shared message for a joint deal: the usual wording with each applicant's name and documents left to fill in. */
export const jointRequestBody = (brokerName?: string | null) => documentRequestBody({ firstName: FIRST_NAME, items: [DOCUMENTS], brokerName });
/** One applicant's own message. A bullet holding the documents token becomes one bullet per document. */
export function personalise(body: string, person: { firstName: string; items: string[] }) {
  return body.replace(/\r\n?/g, '\n').split('\n').flatMap(line => line.replace(BULLET, '$1').trim() === DOCUMENTS ? person.items.map(item => `• ${item}`) : [line.split(DOCUMENTS).join(person.items.join(', '))])
    .join('\n').split(FIRST_NAME).join(person.firstName.trim() || 'there');
}
/** What stops a joint request being sent. Every copy must carry that applicant's own link and documents. */
export function jointProblems(input: { subject: string; body: string; people: { firstName: string; items: string[] }[] }): FieldProblems {
  const problems = emailProblems({ to: 'each@applicant.example', subject: input.subject, body: input.body, linkAvailable: true });
  if (!input.people.length) problems.to = 'There is nobody to send this to. Add a valid email address for at least one applicant.';
  if (!problems.body && !hasLinkToken(input.body)) problems.body = `Keep ${SECURE_LINK} in the message: it becomes each applicant’s own upload link.`;
  if (!problems.body && !input.body.includes(DOCUMENTS)) problems.body = `Keep ${DOCUMENTS} in the message: it becomes each applicant’s own list of documents.`;
  if (!problems.body && input.people.some(person => personalise(input.body, person).length > BODY_MAX)) problems.body = `Keep the message to ${BODY_MAX.toLocaleString('en-AU')} characters once the documents are filled in.`;
  return problems;
}
/** General email: a greeting and the broker's sign-off, nothing else. */
export const generalBody = (input: { firstName?: string | null; brokerName?: string | null }) => [`Hi ${first(input.firstName)},`, '', '', '', signOff(input.brokerName)].join('\n');
/** Puts the link token where the cursor is (replacing any selection) and says where the cursor goes next. */
/** Puts the link token on a line of its own: text on either side of the cursor is pushed away by a blank line. */
export function insertLinkToken(body: string, start: number, end: number) {
  const from = Math.max(0, Math.min(start, body.length)); const to = Math.max(from, Math.min(end, body.length));
  const before = body.slice(0, from).replace(/[ \t]+$/, ''); const after = body.slice(to).replace(/^[ \t]+/, '');
  const lead = before && !before.endsWith('\n') ? '\n\n' : ''; const trail = after && !after.startsWith('\n') ? '\n\n' : '';
  return { body: before + lead + SECURE_LINK + trail + after, cursor: before.length + lead.length + SECURE_LINK.length };
}
