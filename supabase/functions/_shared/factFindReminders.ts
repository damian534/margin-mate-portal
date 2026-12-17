// Fact find reminder wording: the defaults, the placeholders and how a message is laid out. Dependency-free, so the
// Settings preview and the email template render from this one module and what staff review is what gets sent.
// Nothing here (or anywhere else) sends reminders to clients: there is no scheduler. The only send is a test to the
// signed-in staff member's own address.
export type ReminderTrigger = 'not_started' | 'started_not_signed' | 'documents_outstanding';
export const TRIGGERS: { key: ReminderTrigger; label: string; after: string; countsFrom: string }[] = [
  { key: 'not_started', label: 'Fact find not started', after: 'after invitation', countsFrom: 'Days are counted from when the fact find invitation was sent.' },
  { key: 'started_not_signed', label: 'Started but not signed', after: 'after last activity', countsFrom: 'Days are counted from the client’s last activity on their fact find.' },
  { key: 'documents_outstanding', label: 'Documents outstanding', after: 'after documents requested / last activity', countsFrom: 'Days are counted from when documents were requested, or the client’s last activity if that is later.' },
];
export const triggerOf = (key: string) => TRIGGERS.find(t => t.key === key) ?? TRIGGERS[0];
export const timingLabel = (trigger: string, days: number) => `${days} day${days === 1 ? '' : 's'} ${triggerOf(trigger).after}`;

export const LINK_TOKEN = '{{fact_find_link}}';
export const LINK_LABEL = 'Continue your fact find';
export const PLACEHOLDERS: { token: string; meaning: string; subject: boolean }[] = [
  { token: '{{first_name}}', meaning: 'The client’s first name', subject: true },
  { token: '{{broker_name}}', meaning: 'The broker’s name', subject: true },
  { token: LINK_TOKEN, meaning: `A “${LINK_LABEL}” button — the link itself is never shown as text`, subject: false },
];
export const SAMPLE = { first_name: 'Damian', broker_name: 'Damian Medici' };
/** Where a test email's button goes: the fact find test preview, which belongs to no client and saves nothing. */
export const TEST_LINK = 'https://connect.margin.com.au/fact-find/preview';
export const TEST_PREFIX = '[TEST] ';
export const TEST_LINE = 'This is a test — it was sent only to you, with sample details. No client received it.';
export const SUBJECT_MAX = 200; export const BODY_MAX = 5000; export const NAME_MAX = 80; export const DAYS_MAX = 365;

export interface ReminderDefault { key: string; name: string; trigger: ReminderTrigger; days: number; subject: string; body: string }
const body = (...paragraphs: string[]) => ['Hi {{first_name}},', ...paragraphs, 'Kind regards,\n{{broker_name}}\nMargin Finance'].join('\n\n');
/** The seeded wording. "Reset to default wording" returns a reminder's subject and body to these. */
export const DEFAULT_REMINDERS: ReminderDefault[] = [
  { key: 'day2_not_started', name: 'Day 2 — not started', trigger: 'not_started', days: 2, subject: 'A quick nudge to get started, {{first_name}}',
    body: body('Just a friendly nudge — your fact find is ready and waiting whenever you are. It only takes a few minutes, and you can save and come back to it at any time.', LINK_TOKEN, 'If you have any questions, just reply to this email or give us a call.') },
  { key: 'day5_not_started', name: 'Day 5 — not started', trigger: 'not_started', days: 5, subject: 'Your fact find is still waiting, {{first_name}}',
    body: body("We noticed you haven't had a chance to start your fact find yet. Completing it helps us understand your situation properly so we can look at the right options for you.", LINK_TOKEN, 'It only takes a few minutes, and your progress saves as you go.') },
  { key: 'day10_not_started', name: 'Day 10 — not started', trigger: 'not_started', days: 10, subject: 'Shall we keep your file open, {{first_name}}?',
    body: body("It's been a little while since we sent your fact find, and we don't want your file to go stale. If you'd still like us to help, completing it is the best next step.", LINK_TOKEN, 'If your plans have changed, just let us know — no problem at all.') },
  { key: 'started_not_signed', name: 'Started but not signed', trigger: 'started_not_signed', days: 3, subject: "You're nearly there, {{first_name}} — just your signature to go",
    body: body('Thanks for making a start on your fact find. It looks like it just needs your review and signature to finish it off.', LINK_TOKEN, "Once it's signed, we can get moving on the next steps for you.") },
  { key: 'documents_outstanding', name: 'Documents outstanding', trigger: 'documents_outstanding', days: 5, subject: 'A few documents still outstanding, {{first_name}}',
    body: body("We're still waiting on a few documents to keep your application moving. You can upload them securely here:", LINK_TOKEN, "If you're having trouble finding anything, let us know and we'll help you work through it.") },
];
export const defaultFor = (key: string) => DEFAULT_REMINDERS.find(d => d.key === key) ?? null;

type Values = { first_name: string; broker_name: string };
/** Swaps the name placeholders. The link placeholder is left alone: only `bodyBlocks` turns it into a button. */
export const fill = (text: string, values: Values) => text.split('{{first_name}}').join(values.first_name).split('{{broker_name}}').join(values.broker_name);
/** A subject is one line and never carries the link. */
export const subjectLine = (subject: string, values: Values) => fill(subject, values).split(LINK_TOKEN).join('').replace(/\s+/g, ' ').trim();
export const testSubject = (subject: string, values: Values = SAMPLE) => `${TEST_PREFIX}${subjectLine(subject, values)}`;

export type Part = { text: string } | { link: 'button' | 'inline' };
/**
 * The body as paragraphs of lines of parts. Blank lines separate paragraphs. The link placeholder becomes a button
 * when it is on a line of its own and a text link when it sits inside a sentence; the address is never a visible part.
 */
export function bodyBlocks(text: string, values: Values): Part[][][] {
  const blocks: Part[][][] = []; let lines: Part[][] = [];
  const flush = () => { if (lines.length) blocks.push(lines); lines = []; };
  for (const raw of fill(text, values).replace(/\r\n?/g, '\n').split('\n')) {
    if (!raw.trim()) { flush(); continue; }
    if (raw.trim() === LINK_TOKEN) { flush(); blocks.push([[{ link: 'button' }]]); continue; }
    const parts: Part[] = [];
    raw.split(LINK_TOKEN).forEach((piece, i) => { if (i) parts.push({ link: 'inline' }); if (piece) parts.push({ text: piece }); });
    lines.push(parts);
  }
  flush();
  return blocks;
}

export type ReminderFields = { name: string; days: number; subject: string; body: string };
export type ReminderProblems = Partial<Record<'name' | 'days' | 'subject' | 'body', string>>;
/** What stops a reminder being saved, by field. */
export function reminderProblems(input: { name: unknown; days: unknown; subject: unknown; body: unknown }): ReminderProblems {
  const problems: ReminderProblems = {};
  const name = typeof input.name === 'string' ? input.name.trim() : ''; const subject = typeof input.subject === 'string' ? input.subject.trim() : ''; const text = typeof input.body === 'string' ? input.body : '';
  if (!name) problems.name = 'Give the reminder a name.'; else if (name.length > NAME_MAX) problems.name = `Keep the name to ${NAME_MAX} characters.`;
  if (typeof input.days !== 'number' || !Number.isInteger(input.days) || input.days < 1) problems.days = 'Enter a whole number of days, at least 1.';
  else if (input.days > DAYS_MAX) problems.days = `Keep it to ${DAYS_MAX} days or fewer.`;
  if (!subject) problems.subject = 'Enter a subject.'; else if (subject.length > SUBJECT_MAX) problems.subject = `Keep the subject to ${SUBJECT_MAX} characters.`;
  else if (subject.includes(LINK_TOKEN)) problems.subject = 'The fact find link can only go in the body, where it shows as a button.';
  if (!text.trim()) problems.body = 'Write a message.'; else if (text.length > BODY_MAX) problems.body = `Keep the message to ${BODY_MAX.toLocaleString('en-AU')} characters.`;
  return problems;
}
/** Shown beside the editor; never blocks a save. */
export const bodyWarnings = (text: string) => (text.includes(LINK_TOKEN) ? [] : [`This message has no ${LINK_TOKEN}, so the client won’t get a button to open their fact find.`]);
