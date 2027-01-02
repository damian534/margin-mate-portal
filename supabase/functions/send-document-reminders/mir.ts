// Today's lender due-date reminders: two days before and on the day, one email to each person who still owes something.
// The database and the email service are passed in, so the whole path is tested without sending anything.
import { mirDueToday, mirReminder, type MirDoc, type MirDueRequest } from '../_shared/mirDue.ts';
import { dealRecipient, firstNameOf, sameAddress, sameName, sharesAddress, type DealLead, type DealPerson } from '../_shared/documentRecipients.ts';
import { melbourneParts } from '../_shared/melbourneTime.ts';
import { reminderStopped } from './rules.ts';
import type { ChaseTally } from './chase.ts';

export type MirLead = DealLead & { id: string; status?: string | null; wip_status?: string | null; doc_reminders_paused?: boolean | null };
export type MirFile = { request: MirDueRequest; lead: MirLead; deal: DealPerson[]; docs: MirDoc[]; brokerName: string };
export interface MirDeps {
  now(): Date;
  /** Records this person, request, date and stage first. Null when it is already recorded: someone else has it, or it went earlier. */
  claim(row: { leadId: string; requestId: string; due: string; day: number; email: string; name: string }): Promise<string | null>;
  link(leadId: string, applicantId: string | null): Promise<{ url: string; drop: () => Promise<void> }>;
  send(email: { to: string; subject: string; body: string; url: string; leadId: string; key: string }): Promise<{ ok: true; id: string | null } | { ok: false; detail: string }>;
  finish(id: string, result: { resendId?: string | null; error?: string }): Promise<void>;
  note(leadId: string, text: string): Promise<void>;
}
/** The deal's own “Document reminders” switch, and closed, parked or settled files, stop these as they stop every other one. */
export async function remindMirDue(files: MirFile[], deps: MirDeps, tally: ChaseTally) {
  for (const { request, lead, deal, docs, brokerName } of files) {
    const due = mirDueToday(request, docs, lead, deal, deps.now()); if (!due) continue;
    if (reminderStopped(lead)) { tally.skipped++; continue; }
    for (const person of due.people) {
      try {
        const id = await deps.claim({ leadId: lead.id, requestId: request.id, due: due.due, day: -due.daysLeft, email: person.email, name: person.name });
        if (!id) { tally.skipped++; continue; }
        const link = await deps.link(lead.id, person.applicantId).catch(() => null);
        if (!link) { tally.errors++; await deps.finish(id, { error: 'The client link could not be prepared' }); continue; }
        const email = mirReminder({ firstName: firstNameOf(person.name), lender: request.lender, due: due.due, daysLeft: due.daysLeft, documents: person.docs.map(doc => doc.name), brokerName });
        const result = await deps.send({ to: person.email, ...email, url: link.url, leadId: lead.id, key: `mir-due-${id}` });
        if (result.ok === false) { tally.errors++; await link.drop(); await deps.finish(id, { error: result.detail }); continue; }
        tally.sent++; await deps.finish(id, { resendId: result.id });
        await deps.note(lead.id, `📧 Automatic lender due-date reminder emailed to ${person.email} — ${request.lender?.trim() || 'lender request'}, due ${due.due}. Still outstanding: ${person.docs.map(doc => doc.name).join(', ')}`.slice(0, 2000));
      } catch (error) { tally.errors++; console.error('lender due-date reminder failed', error instanceof Error ? error.name : 'error'); }
    }
  }
}

/** What is recorded when the email service never answered: that email may have gone, so it still counts as sent today. */
export const NO_ANSWER = 'No answer from the email service';
export type ReminderSend = { lead_id: string; recipient_email: string; recipient_name?: string | null; sent_at: string; error?: string | null };
/** Lender due-date reminders that went, or may have gone, today in Melbourne. One that was refused reached nobody. */
export function lenderSendsToday(rows: ReminderSend[], now: Date) {
  const day = (date: Date) => { const p = melbourneParts(date); return `${p.y}-${p.m}-${p.d}`; };
  return rows.filter(row => (!row.error || row.error === NO_ANSWER) && day(new Date(row.sent_at)) === day(now));
}
/**
 * The lender's reminder wins the day: this person's normal document reminder is left out, and the chase carries on at its next
 * scheduled day. Known by name on the same deal (their two reminders can use different addresses), or by address unless the
 * deal's applicants share it, so one partner's lender reminder never silences the other's.
 */
export function lenderRemindedToday(today: ReminderSend[], lead: DealLead & { id: string }, deal: DealPerson[], person: { email: string | null; names: (string | null | undefined)[]; shared: boolean }) {
  const shared = person.shared || (!!person.email && sharesAddress(person.email, deal.map(row => ({ email: dealRecipient(lead, deal, row.id)?.email ?? null }))));
  return today.some(row => (row.lead_id === lead.id && person.names.some(name => sameName(name, row.recipient_name))) || (!shared && sameAddress(row.recipient_email, person.email)));
}
