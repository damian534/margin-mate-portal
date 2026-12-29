// Reminder wording (Fact Find, Documents and Close Off): the defaults, the placeholders and how a message is laid out.
// Dependency-free, so the Settings preview and the email template render from this one module and what staff review is
// what gets sent. Nothing in this module sends. The sends are: a test to the signed-in staff member's own address, the
// manual per-deal close-off (closeOff.ts), and — only for a brokerage that has switched automatic sending on — the
// Fact Find and Close Off timeline in reminderSchedule.ts. Documents reminders are never sent automatically.
import { NOTIFICATIONS_ADDRESS, senderFor } from './connectEmail.ts';
import { deadlineAt, formatDeadline } from './melbourneTime.ts';
export type ReminderGroup = 'fact_find' | 'documents' | 'close_off';
export const LINK_TOKEN = '{{fact_find_link}}';
export const DOCS_TOKEN = '{{documents_outstanding}}';
export const CLOSE_DATE_TOKEN = '{{close_date}}';
export const LINK_LABEL = 'Continue your fact find';
export const DOCS_LINK_LABEL = 'Upload your documents';
export const GROUPS: { key: ReminderGroup; label: string; linkLabel: string | null }[] = [
  { key: 'fact_find', label: 'Fact Find', linkLabel: LINK_LABEL },
  { key: 'documents', label: 'Documents', linkLabel: DOCS_LINK_LABEL },
  { key: 'close_off', label: 'Close Off', linkLabel: null },
];
export const linkLabelFor = (group: ReminderGroup) => GROUPS.find(g => g.key === group)?.linkLabel ?? LINK_LABEL;

export type ReminderTrigger = 'not_started' | 'started_not_signed' | 'documents_none_uploaded' | 'documents_outstanding' | 'documents_partial' | 'close_off_warning' | 'close_off_final';
export const TRIGGERS: { key: ReminderTrigger; group: ReminderGroup; label: string; after: string; countsFrom: string }[] = [
  { key: 'not_started', group: 'fact_find', label: 'Fact find not started', after: 'after invitation', countsFrom: 'Days are Melbourne calendar days, counted from the day the fact find invitation was sent. It goes at 9:00 am.' },
  { key: 'started_not_signed', group: 'fact_find', label: 'Started but not finished', after: 'after last activity', countsFrom: 'Days are Melbourne calendar days, counted from the client’s last activity on their fact find.' },
  { key: 'documents_none_uploaded', group: 'documents', label: 'Documents requested, none uploaded', after: 'after documents requested', countsFrom: 'Days are counted from when documents were requested.' },
  { key: 'documents_outstanding', group: 'documents', label: 'Documents outstanding', after: 'after documents requested / last activity', countsFrom: 'Days are counted from when documents were requested, or the client’s last activity if that is later.' },
  { key: 'documents_partial', group: 'documents', label: 'Documents partially uploaded, still outstanding', after: 'after documents requested / last activity', countsFrom: 'Days are counted from when documents were requested, or the client’s last activity if that is later.' },
  { key: 'close_off_warning', group: 'close_off', label: 'Fact find not finished — warning', after: 'after invitation', countsFrom: 'Days are Melbourne calendar days, counted from the day the fact find invitation was sent, whether the client has started or not. It goes at 9:00 am.' },
  { key: 'close_off_final', group: 'close_off', label: 'Still not finished at the deadline', after: 'after the warning', countsFrom: 'The file closes at the deadline the warning names — its grace days — so this number always follows the warning’s grace days.' },
];
export const triggerOf = (key: string) => TRIGGERS.find(t => t.key === key) ?? TRIGGERS[0];
export const triggersFor = (group: ReminderGroup) => TRIGGERS.filter(t => t.group === group);
export const timingLabel = (trigger: string, days: number) => `${days} day${days === 1 ? '' : 's'} ${triggerOf(trigger).after}`;

export const SAMPLE = { first_name: 'Damian', broker_name: 'Damian Medici' };
export const SAMPLE_DOCUMENTS = ['Photo ID', 'Most recent payslip', 'Three months of bank statements'];
/** Where a test email's button goes: the fact find test preview, which belongs to no client and saves nothing. */
export const TEST_LINK = 'https://connect.margin.com.au/fact-find/preview';
export const TEST_PREFIX = '[TEST] ';
export const TEST_LINE = 'This is a test — it was sent only to you, with sample details. No client received it.';
export const SUBJECT_MAX = 200; export const BODY_MAX = 5000; export const NAME_MAX = 80; export const DAYS_MAX = 365;
export const WARNING_KEY = 'close_off_warning'; export const FINAL_KEY = 'close_off_final';

export interface ReminderDefault { key: string; group: ReminderGroup; /** Position inside its group. */ sort: number; name: string; trigger: ReminderTrigger; days: number; /** Only the close-off warning: days from sending to the close date it names. */ graceDays?: number; subject: string; body: string }
const body = (...paragraphs: string[]) => ['Hi {{first_name}},', ...paragraphs, 'Kind regards,\n{{broker_name}}\nMargin Finance'].join('\n\n');
const CORINA = 'Kind regards,\nCorina Spiteri\nExecutive Assistant\nEmail sent on behalf of {{broker_name}}\nMargin Finance';
/** The Day 12 “file closed” email only: it goes out as the broker, so it is signed by the team. */
const MARGIN_TEAM = 'Kind regards,\nThe Margin Finance team';
const REACHED_OUT = "I've reached out via phone and email a few times to check in on your progress with providing us with the information required to assist you with your finance application.";
/** The warning's first paragraph before 18 Dec 2026, kept so a saved row with the old wording can be recognised. */
export const OLD_REACHED_OUT = "I've reached out via phone and email a few times to check in on your progress with providing us with the documentation required to assist you with your finance application.";
const REOPEN = "If you'd like to continue, please let me know, and I'll gladly reopen it and assist with the next steps.";
/** The seeded wording. "Reset to default wording" returns a reminder's subject and body to these. New entries go at the end. */
export const DEFAULT_REMINDERS: ReminderDefault[] = [
  { key: 'day2_not_started', group: 'fact_find', sort: 1, name: 'Day 2 — not started', trigger: 'not_started', days: 2, subject: 'A quick nudge to get started, {{first_name}}',
    body: body('Just a friendly nudge — your fact find is ready and waiting whenever you are. It only takes a few minutes, and you can save and come back to it at any time.', LINK_TOKEN, 'If you have any questions, just reply to this email or give us a call.') },
  { key: 'day5_not_started', group: 'fact_find', sort: 2, name: 'Day 5 — not started', trigger: 'not_started', days: 5, subject: 'Your fact find is still waiting, {{first_name}}',
    body: body("We noticed you haven't had a chance to start your fact find yet. Completing it helps us understand your situation properly so we can look at the right options for you.", LINK_TOKEN, 'It only takes a few minutes, and your progress saves as you go.') },
  { key: 'day10_not_started', group: 'fact_find', sort: 3, name: 'Day 7 — not started', trigger: 'not_started', days: 7, subject: 'Shall we keep your file open, {{first_name}}?',
    body: body("It's been a little while since we sent your fact find, and we don't want your file to go stale. If you'd still like us to help, completing it is the best next step.", LINK_TOKEN, 'If your plans have changed, just let us know — no problem at all.') },
  { key: 'started_not_signed', group: 'fact_find', sort: 4, name: 'Started but not finished', trigger: 'started_not_signed', days: 3, subject: "You're nearly there, {{first_name}} — just a few details to go",
    body: body('Thanks for making a start on your fact find. It looks like there are just a few details left before you can submit it.', LINK_TOKEN, "Once it's submitted, we can get moving on the next steps for you.") },
  { key: 'documents_outstanding', group: 'documents', sort: 2, name: 'Documents outstanding', trigger: 'documents_outstanding', days: 5, subject: 'A few documents still outstanding, {{first_name}}',
    body: body("We're still waiting on a few documents to keep your application moving. You can upload them securely here:", LINK_TOKEN, "If you're having trouble finding anything, let us know and we'll help you work through it.") },
  { key: 'documents_none_uploaded', group: 'documents', sort: 1, name: 'Documents requested — none uploaded yet', trigger: 'documents_none_uploaded', days: 3, subject: 'A quick reminder about your documents, {{first_name}}',
    body: body("Just a friendly reminder about the documents we requested for your finance application — we haven't received any just yet.", `We still need:\n${DOCS_TOKEN}`, 'You can upload them securely here:', LINK_TOKEN, "If you're having trouble finding anything, just reply to this email or give us a call and we'll help you work through it.") },
  { key: 'documents_partial', group: 'documents', sort: 3, name: 'Documents partially uploaded', trigger: 'documents_partial', days: 7, subject: 'Thanks for uploading — a few documents still to go, {{first_name}}',
    body: body("Thanks for the documents you've uploaded so far. There are still a few outstanding before we can keep your application moving:", DOCS_TOKEN, 'You can upload the rest securely here:', LINK_TOKEN, "If anything on the list is tricky to get hold of, let us know and we'll help you work through it.") },
  { key: WARNING_KEY, group: 'close_off', sort: 1, name: 'Day 10 — close-off warning', trigger: 'close_off_warning', days: 10, graceDays: 2, subject: "We Haven't Heard From You",
    body: ['Hi {{first_name}},', REACHED_OUT, `Your fact find has not been finished yet. Please complete and submit it by ${CLOSE_DATE_TOKEN}. If it is not finished by then, I will be closing off your file.`, LINK_TOKEN, 'If you need more time or would like a hand with it, please let me know before then.', 'Thank you', CORINA].join('\n\n') },
  { key: FINAL_KEY, group: 'close_off', sort: 2, name: 'Day 12 — file closed', trigger: 'close_off_final', days: 2, subject: 'Your File Has Been Closed',
    body: ['Hi {{first_name}},', REACHED_OUT, "As I haven't heard back and the deadline has now passed, your file has been closed.", REOPEN, 'Thank you', MARGIN_TEAM].join('\n\n') },
];
export const defaultFor = (key: string) => DEFAULT_REMINDERS.find(d => d.key === key) ?? null;
export const groupOf = (key: string): ReminderGroup => defaultFor(key)?.group ?? 'fact_find';

/** The link button belongs to Fact Find and Documents reminders, and to the close-off warning (the client can still finish). The final close-off email has none: the links are cancelled. */
export const linkAllowed = (key: string) => groupOf(key) !== 'close_off' || key === WARNING_KEY;
export interface Placeholder { token: string; meaning: string; subject: boolean }
/** The placeholders a reminder can use, by its group. The close date belongs to the close-off warning only. */
export function placeholdersFor(key: string): Placeholder[] {
  const group = groupOf(key);
  const list: Placeholder[] = [{ token: '{{first_name}}', meaning: 'The client’s first name', subject: true }, { token: '{{broker_name}}', meaning: 'The broker’s name', subject: true }];
  if (group === 'documents') list.push({ token: DOCS_TOKEN, meaning: 'A bulleted list of the documents the client still has to provide', subject: false });
  if (linkAllowed(key)) list.push({ token: LINK_TOKEN, meaning: `A “${linkLabelFor(group)}” button — the link itself is never shown as text`, subject: false });
  if (key === WARNING_KEY) list.push({ token: CLOSE_DATE_TOKEN, meaning: 'The exact deadline — date and time, Melbourne time — after which the file is closed: the grace days after the email is sent', subject: true });
  return list;
}

/**
 * The deadline a close-off warning names, as the client reads it: "5:00 pm on Friday, 25 December 2026 (Melbourne time)".
 * It is 5:00 pm Melbourne time, the grace days (calendar days, not business days) after the day the warning is sent.
 */
export function closeDate(graceDays: number, from: Date = new Date()): string { return formatDeadline(deadlineAt(from, graceDays)); }

export type Values = { first_name: string; broker_name: string; /** Documents still to provide; shown as a bulleted list. */ documents_outstanding?: string[]; /** Already formatted, see closeDate. */ close_date?: string };
/** The sample details a preview or a test uses for a reminder. */
export const sampleValues = (key: string, graceDays?: number | null, now: Date = new Date()): Values => ({
  ...SAMPLE,
  ...(groupOf(key) === 'documents' ? { documents_outstanding: SAMPLE_DOCUMENTS } : {}),
  ...(key === WARNING_KEY ? { close_date: closeDate(Number.isInteger(graceDays) && (graceDays as number) >= 1 ? (graceDays as number) : defaultFor(WARNING_KEY)!.graceDays!, now) } : {}),
});
/** Swaps the text placeholders. The link placeholder is left alone: only `bodyBlocks` turns it into a button. */
export function fill(text: string, values: Values): string {
  let out = text.split('{{first_name}}').join(values.first_name).split('{{broker_name}}').join(values.broker_name);
  if (values.close_date !== undefined) out = out.split(CLOSE_DATE_TOKEN).join(values.close_date);
  if (values.documents_outstanding !== undefined) out = out.split(DOCS_TOKEN).join(values.documents_outstanding.join(', '));
  return out;
}
/** A subject is one line and never carries the link. */
export const subjectLine = (subject: string, values: Values) => fill(subject, values).split(LINK_TOKEN).join('').replace(/\s+/g, ' ').trim();
export const testSubject = (subject: string, values: Values = SAMPLE) => `${TEST_PREFIX}${subjectLine(subject, values)}`;
/** Placeholders that would reach the client exactly as typed, because nothing fills them in. */
export function unfilled(text: string, values: Values, linkAllowed: boolean): string[] {
  const left = fill(text, values).match(/\{\{[^{}\n]*\}\}/g) ?? [];
  return [...new Set(left.filter(token => !(linkAllowed && token === LINK_TOKEN)))];
}

export type Part = { text: string } | { link: 'button' | 'inline' } | { bullet: string };
/**
 * The body as paragraphs of lines of parts. Blank lines separate paragraphs. The link placeholder becomes a button
 * when it is on a line of its own and a text link when it sits inside a sentence; the address is never a visible part.
 * The documents placeholder on a line of its own becomes a bulleted list.
 */
export function bodyBlocks(text: string, values: Values): Part[][][] {
  const blocks: Part[][][] = []; let lines: Part[][] = [];
  const flush = () => { if (lines.length) blocks.push(lines); lines = []; };
  for (const source of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (source.trim() === DOCS_TOKEN && values.documents_outstanding !== undefined) { flush(); if (values.documents_outstanding.length) blocks.push(values.documents_outstanding.map(item => [{ bullet: item }])); continue; }
    const raw = fill(source, values);
    if (!raw.trim()) { flush(); continue; }
    if (raw.trim() === LINK_TOKEN) { flush(); blocks.push([[{ link: 'button' }]]); continue; }
    const parts: Part[] = [];
    raw.split(LINK_TOKEN).forEach((piece, i) => { if (i) parts.push({ link: 'inline' }); if (piece) parts.push({ text: piece }); });
    lines.push(parts);
  }
  flush();
  return blocks;
}

export type ReminderProblems = Partial<Record<'name' | 'days' | 'graceDays' | 'subject' | 'body', string>>;
const wholeDays = (value: unknown) => typeof value === 'number' && Number.isInteger(value) && value >= 1;
/** What stops a reminder being saved, by field. Grace days are checked only when the reminder has them. */
export function reminderProblems(input: { name: unknown; days: unknown; subject: unknown; body: unknown; graceDays?: unknown }): ReminderProblems {
  const problems: ReminderProblems = {};
  const name = typeof input.name === 'string' ? input.name.trim() : ''; const subject = typeof input.subject === 'string' ? input.subject.trim() : ''; const text = typeof input.body === 'string' ? input.body : '';
  if (!name) problems.name = 'Give the reminder a name.'; else if (name.length > NAME_MAX) problems.name = `Keep the name to ${NAME_MAX} characters.`;
  if (!wholeDays(input.days)) problems.days = 'Enter a whole number of days, at least 1.';
  else if ((input.days as number) > DAYS_MAX) problems.days = `Keep it to ${DAYS_MAX} days or fewer.`;
  if (input.graceDays !== undefined && input.graceDays !== null) {
    if (!wholeDays(input.graceDays)) problems.graceDays = 'Enter a whole number of grace days, at least 1.';
    else if ((input.graceDays as number) > DAYS_MAX) problems.graceDays = `Keep it to ${DAYS_MAX} days or fewer.`;
  }
  if (!subject) problems.subject = 'Enter a subject.'; else if (subject.length > SUBJECT_MAX) problems.subject = `Keep the subject to ${SUBJECT_MAX} characters.`;
  else if (subject.includes(LINK_TOKEN)) problems.subject = 'The link can only go in the message, where it shows as a button.';
  else if (subject.includes(DOCS_TOKEN)) problems.subject = 'The documents list can only go in the message.';
  if (!text.trim()) problems.body = 'Write a message.'; else if (text.length > BODY_MAX) problems.body = `Keep the message to ${BODY_MAX.toLocaleString('en-AU')} characters.`;
  return problems;
}
/** Shown beside the editor; never blocks a save. */
export function bodyWarnings(text: string, key: string = DEFAULT_REMINDERS[0].key): string[] {
  const group = groupOf(key); const known = new Set(placeholdersFor(key).map(p => p.token)); const warnings: string[] = [];
  if (group === 'fact_find' && !text.includes(LINK_TOKEN)) warnings.push(`This message has no ${LINK_TOKEN}, so the client won’t get a button to open their fact find.`);
  if (key === WARNING_KEY && !text.includes(CLOSE_DATE_TOKEN)) warnings.push(`This message has no ${CLOSE_DATE_TOKEN}, so the client is not told the exact deadline.`);
  if (key === WARNING_KEY && !text.includes(LINK_TOKEN)) warnings.push(`This message has no ${LINK_TOKEN}, so the client won’t get a button to finish their fact find.`);
  if (group === 'documents' && !text.includes(LINK_TOKEN)) warnings.push(`This message has no ${LINK_TOKEN}, so the client won’t get a button to upload their documents.`);
  for (const token of new Set(text.match(/\{\{[^{}\n]*\}\}/g) ?? [])) if (!known.has(token)) warnings.push(`${token} can’t be filled in for this reminder, so it would appear exactly as typed.`);
  return warnings;
}

// ── Who these emails come from ───────────────────────────────────────────────────────────────────────────────────
// One rule for the Settings preview, the test send, the manual close-off, fact-find invitations and any future
// scheduler. Only addresses on margin.com.au are authorised for sending, so a broker on another domain shows their
// own name with the shared address. Replies always go to the broker.
export type SendAs = 'broker' | 'margin_finance';
export const SEND_AS_OPTIONS: { key: SendAs; label: string; hint: string }[] = [
  { key: 'broker', label: 'Broker', hint: 'From the deal’s broker personally' },
  { key: 'margin_finance', label: 'Margin Finance', hint: 'From the business, replies still to the broker' },
];
/** Anything not saved as Margin Finance is Broker — the default, and what a brokerage with no saved choice gets. */
export const asSendAs = (value: unknown): SendAs => (value === 'margin_finance' ? 'margin_finance' : 'broker');
export interface ReminderSender { from: string; replyTo: string | null }
export function reminderSender(sendAs: SendAs, broker: { name?: string | null; email?: string | null }): ReminderSender {
  const personal = senderFor(broker.name, broker.email);
  return sendAs === 'margin_finance' ? { from: `Margin Finance <${NOTIFICATIONS_ADDRESS}>`, replyTo: personal.replyTo } : personal;
}
/** Plain words for what the client sees and where their reply goes. */
export function senderNote(sendAs: SendAs, broker: { name?: string | null; email?: string | null }): string {
  const sender = reminderSender(sendAs, broker); const name = (broker.name ?? '').trim() || 'the broker';
  const replies = sender.replyTo ? `When the client presses Reply, their answer goes to ${sender.replyTo}.` : 'No email address is saved for the broker, so replies would go to the From address — add the broker’s email to their profile.';
  if (sendAs === 'margin_finance') return `The client sees this as coming from ${sender.from}. ${replies}`;
  if (sender.from.includes(`<${NOTIFICATIONS_ADDRESS}>`)) return `The client sees ${name}’s name on this email, but from ${NOTIFICATIONS_ADDRESS}: only margin.com.au addresses are authorised for sending, and ${name}’s own address is not one. ${replies}`;
  return `The client sees this as coming from ${sender.from} personally. ${replies}`;
}
/** These leave as ordinary emails from the broker or the business, not through the Connect notification service. */
export const NO_FOOTER_NOTE = 'These emails carry no unsubscribe footer. Automatic reminders and close-off emails are never sent to anyone on your do-not-email list.';
