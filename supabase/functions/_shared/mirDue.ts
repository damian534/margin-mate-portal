// When a lender needs its documents: the words staff see beside a due date, and the reminder a client gets before it.
// Dependency-free, shared by the MIR tab's preview and the daily reminder job, so what staff preview is what is sent.
import { dealReminders, type DealLead, type DealPerson } from './documentRecipients.ts';
import { plainLine, sentBackLabel } from './documentUpdates.ts';
import { melbourneParts } from './melbourneTime.ts';

/** Days before the due date a reminder goes: two days before, and on the day. */
export const MIR_REMINDER_DAYS = [2, 0] as const;
export const MIR_SOON_DAYS = 2;
const ISO = /^(\d{4})-(\d{2})-(\d{2})/;
const dayNumber = (date: string) => { const m = ISO.exec(date); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86_400_000 : NaN; };
/** Whole calendar days until it is due, by the date in Melbourne. Negative once it has passed. */
export function daysUntilDue(due: string, now: Date) { const p = melbourneParts(now); return dayNumber(due) - Date.UTC(p.y, p.m - 1, p.d) / 86_400_000; }
export type DueState = { key: 'none' | 'overdue' | 'soon' | 'later' | 'met'; label: string };
/** "Overdue by 2 days", "Due tomorrow". Once everything is in there is nothing to chase, so nothing is highlighted. */
export function dueState(due: string | null | undefined, now: Date, suppliedAll = false): DueState {
  const days = due ? daysUntilDue(due, now) : NaN; if (!Number.isFinite(days)) return { key: 'none', label: 'No date' };
  if (suppliedAll) return { key: 'met', label: '' };
  if (days < 0) return { key: 'overdue', label: `Overdue by ${-days} day${days === -1 ? '' : 's'}` };
  return { key: days <= MIR_SOON_DAYS ? 'soon' : 'later', label: days === 0 ? 'Due today' : days === 1 ? 'Due tomorrow' : `Due in ${days} days` };
}
/** "Tuesday 5 January 2027". */
export const dueDay = (due: string) => { const day = new Date(dayNumber(due) * 86_400_000); const v = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', ...options }).format(day); return `${v({ weekday: 'long' })} ${v({ day: 'numeric' })} ${v({ month: 'long' })} ${v({ year: 'numeric' })}`; };

export type MirDoc = { name: string; status: string; rejection_reason?: string | null; applicant_id: string | null; mir_batch_id?: string | null };
/** The reminder's words. {{secure_link}} becomes that person's one upload button. */
export function mirReminder(input: { firstName: string; lender?: string | null; due: string; daysLeft: number; documents: string[]; brokerName?: string | null }) {
  const lender = plainLine(input.lender) || 'Your lender'; const today = input.daysLeft === 0;
  return {
    subject: today ? `Due today: documents for ${plainLine(input.lender) || 'your lender'}` : `Reminder: documents for ${plainLine(input.lender) || 'your lender'} due ${dueDay(input.due)}`,
    body: [`Hi ${input.firstName},`, '', today ? `${lender} needs the following by today, ${dueDay(input.due)}, to keep your application moving:` : `A quick reminder that ${lender.replace(/^Your/, 'your')} needs the following by ${dueDay(input.due)} to keep your application moving:`, '',
      ...input.documents.map(name => `• ${name}`), '', '{{secure_link}}', '', 'If you’ve already sent these, or need a hand finding anything, just reply to this email.', '', ['Kind regards,', plainLine(input.brokerName), 'Margin'].filter(Boolean).join('\n')].join('\n'),
  };
}
export const mirDocLabel = (doc: MirDoc) => doc.status === 'rejected' ? sentBackLabel(doc.name, doc.rejection_reason) : plainLine(doc.name);
export type MirDueRequest = { id: string; lender?: string | null; due_date: string | null; requested_at: string };
/** Who is reminded about one lender request today: each person who still owes something, on their own. Empty on any other day, and on the day it was requested. */
export function mirDueToday(request: MirDueRequest, docs: MirDoc[], lead: DealLead, deal: DealPerson[], now: Date) {
  if (!request.due_date) return null;
  const daysLeft = daysUntilDue(request.due_date, now); if (!(MIR_REMINDER_DAYS as readonly number[]).includes(daysLeft)) return null;
  const on = (date: Date) => { const p = melbourneParts(date); return `${p.y}-${p.m}-${p.d}`; }; if (on(new Date(request.requested_at)) === on(now)) return null;
  const owing = docs.filter(doc => doc.mir_batch_id === request.id && (doc.status === 'pending' || doc.status === 'rejected'));
  const people = dealReminders(lead, deal, owing.map(doc => ({ name: mirDocLabel(doc), section: null, applicant_id: doc.applicant_id })));
  return people.length ? { due: request.due_date, daysLeft, people } : null;
}
