// Today's fact-find document reminders for one file: a separate email to each applicant who still owes something. The
// database and the email service are passed in, so the whole path is tested without sending anything.
import { chaseAuditEntry, type ChaseFind, type ChaseRecipient } from '../_shared/factFindChase.ts';
import { emailedToday } from '../_shared/documentUpdates.ts';
import { alreadyReminded, type PastSend } from '../_shared/documentRecipients.ts';

export const REMINDER_SUBJECT = 'Reminder: documents still outstanding for your Margin Finance application';
export interface ChaseDeps {
  now(): Date;
  /** Writes the day's row for this person before anything is sent. Null when it could not be written. */
  claim(row: { email: string; name: string; day: number }): Promise<string | null>;
  /** A new personal link for this applicant only. */
  mintLink(applicantId: string): Promise<{ id: string; url: string } | null>;
  dropLink(id: string): Promise<void>;
  send(person: ChaseRecipient, url: string): Promise<{ ok: true; id: string | null } | { ok: false; detail: string }>;
  finish(claimId: string, result: { resendId?: string | null; error?: string }): Promise<void>;
  /** Adds to the fact find's history and the deal timeline; never replaces what is there. */
  record(entry: ReturnType<typeof chaseAuditEntry>, person: ChaseRecipient): Promise<void>;
}
/** Anyone staff emailed about their documents today is left out of today's reminder, so nobody gets two emails in a day. */
export const notEmailedToday = (find: ChaseFind, people: ChaseRecipient[], now: Date) => people.filter(person => !emailedToday(find, person, now));
export type ChaseTally = { sent: number; skipped: number; errors: number };
/** One applicant's problem never stops, repeats or overwrites another's reminder. */
export async function chaseFile(input: { leadId: string; day: number; people: ChaseRecipient[]; past: PastSend[] }, deps: ChaseDeps, tally: ChaseTally, onSent: (person: ChaseRecipient) => void = () => undefined) {
  for (const person of input.people) {
    // Two people sharing one address are told apart by full name; otherwise the row keeps the name the email greets.
    const name = person.shared ? person.name : person.firstName;
    if (!person.to || alreadyReminded(input.past, input.leadId, input.day, person.to, name, person.shared)) { tally.skipped++; continue; }
    try {
      const claim = await deps.claim({ email: person.to, name, day: input.day });
      if (!claim) { tally.errors++; continue; }
      const link = await deps.mintLink(person.applicantId).catch(() => null);
      if (!link) { tally.errors++; await deps.finish(claim, { error: 'The client link could not be prepared' }); continue; }
      const result = await deps.send(person, link.url);
      if (result.ok === false) { tally.errors++; await deps.dropLink(link.id); await deps.finish(claim, { error: result.detail }); continue; }
      tally.sent++; onSent(person);
      await deps.finish(claim, { resendId: result.id });
      await deps.record(chaseAuditEntry(person, input.day, REMINDER_SUBJECT, deps.now(), link.id), person);
    } catch (error) { tally.errors++; console.error('document reminder failed', error instanceof Error ? error.name : 'error'); }
  }
}
