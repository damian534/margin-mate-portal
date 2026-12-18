// Turns a fact find's saved records into what the automatic timeline needs, so the fact find page shows exactly what
// the hourly job will do. The rules themselves live in the shared reminderSchedule module, which the job also uses.
import { DEFAULT_REMINDERS } from '../../supabase/functions/_shared/factFindReminders';
import { AUTO_TRIGGERS, type LogRow, type ScheduleReminder, type ScheduleState } from '../../supabase/functions/_shared/reminderSchedule';
import { melbourneInstant, DEADLINE_HOUR } from '../../supabase/functions/_shared/melbourneTime';
import type { FactFindRow } from './factFindBroker';

export interface SavedReminderRow { reminder_key: string; name: string; trigger_type: string; delay_days: number; grace_days: number | null; enabled: boolean; subject: string; body: string }
export interface Automation { on: boolean; since: string | null }
/** The reminders the automatic timeline can send, as saved; one with no saved row is its default wording, Off. */
export function scheduleReminders(rows: SavedReminderRow[]): ScheduleReminder[] {
  const saved = new Map(rows.map(row => [row.reminder_key, row]));
  return DEFAULT_REMINDERS.filter(d => AUTO_TRIGGERS.includes(d.trigger)).map(d => { const r = saved.get(d.key);
    return r ? { key: d.key, name: r.name, trigger: r.trigger_type, days: r.delay_days, graceDays: r.grace_days ?? d.graceDays ?? null, enabled: !!r.enabled, subject: r.subject, body: r.body }
      : { key: d.key, name: d.name, trigger: d.trigger, days: d.days, graceDays: d.graceDays ?? null, enabled: false, subject: d.subject, body: d.body }; });
}
const same = (a?: string | null, b?: string | null) => !!a && !!b && new Date(a).getTime() === new Date(b).getTime();
export function scheduleState(find: FactFindRow, reminders: ScheduleReminder[], automation: Automation, dealOpen: boolean): ScheduleState {
  const people = find.fact_find_applicants; const primary = people.find(person => person.display_order === 0);
  const invitedAt = primary?.invited_at ?? null; const completed = people.length > 0 && people.every(person => person.signed_at);
  const log: LogRow[] = (find.fact_find_reminder_log ?? []).filter(row => !row.test && same(row.cycle_at, invitedAt)).map(row => ({ id: row.id, key: row.reminder_key, status: row.status, closeAt: row.close_at, at: row.updated_at ?? row.created_at, reason: row.reason, sentTo: row.sent_to }));
  return {
    automation, invitedAt, status: completed ? 'completed' : find.status === 'not_started' ? 'not_started' : 'in_progress',
    lastActivityAt: people.map(person => person.updated_at).filter(Boolean).sort().at(-1) ?? null, dealOpen,
    reopenedAfterInvite: !!invitedAt && (find.leads?.close_history ?? []).some(entry => entry?.kind === 'reopened' && !!entry.at && new Date(entry.at).getTime() > new Date(invitedAt).getTime()),
    paused: !!find.close_off_paused, extendedUntil: find.close_off_extended_until ?? null, reminders, log,
  };
}
/** An extension chosen as a calendar date means 5:00 pm Melbourne time on that day. */
export function extendUntil(date: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date); if (!m) return null;
  return melbourneInstant(Number(m[1]), Number(m[2]), Number(m[3]), DEADLINE_HOUR);
}
/** The TEST-only check is offered only for a record with TEST in its name whose client email is the signed-in person's own. */
export function testEligible(find: FactFindRow, ownEmail?: string | null): boolean {
  const lead = find.leads; const name = [lead?.first_name, lead?.last_name, lead?.opportunity_name].filter(Boolean).join(' ');
  const email = (lead?.email ?? '').trim().toLowerCase();
  return name.includes('TEST') && !!email && email === (ownEmail ?? '').trim().toLowerCase();
}
