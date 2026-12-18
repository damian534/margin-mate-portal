// The fact-find timeline that runs by itself once a brokerage switches automatic sending on:
//   Day 2 / 5 / 7 reminders → Day 10 close-off warning (names the exact deadline) → Day 12 "file closed" email and close.
// Dependency-free: this module decides and orders; the function supplies the real reads, sends and close, and tests
// supply fixtures. The rules it never bends:
//   • nothing is sent unless the brokerage's switch is On AND that reminder is On;
//   • nothing that fell due before the switch was turned on is ever sent (no catch-up);
//   • a file is closed only after its own warning was sent and that warning's deadline has passed;
//   • a completed fact find, a Lost / Settled / Parked file, a reopened file, a paused or extended file is left alone;
//   • a missing or invalid address, a do-not-email entry or a failed send never closes a file — it is logged and flagged;
//   • one row per reminder per invitation in the log, claimed before sending, so overlapping runs cannot send twice.
// Documents reminders are not part of this: they are never sent automatically.
import { FINAL_KEY, LINK_TOKEN, WARNING_KEY, fill, subjectLine, unfilled, type Values } from './factFindReminders.ts';
import { deadlineAt, dueAt, formatDeadline, formatWhen, inSendWindow, DEADLINE_HOUR } from './melbourneTime.ts';

export interface ScheduleReminder { key: string; name: string; trigger: string; days: number; graceDays: number | null; enabled: boolean; subject: string; body: string }
export type LogStatus = 'sending' | 'sent' | 'skipped' | 'failed' | 'closed';
export interface LogRow { id?: string; key: string; status: LogStatus; closeAt?: string | null; at?: string | null; reason?: string | null; sentTo?: string | null; test?: boolean }
export interface ScheduleState {
  automation: { on: boolean; since: string | null };
  /** When the main applicant's invitation was emailed: the start of this cycle. A new invitation starts a new cycle. */
  invitedAt: string | null;
  status: 'not_started' | 'in_progress' | 'completed';
  lastActivityAt: string | null;
  /** False once the deal is on the Lost, Settled or Parked board. */
  dealOpen: boolean;
  /** Staff reopened the file after this invitation: nothing automatic until a new invitation is sent. */
  reopenedAfterInvite: boolean;
  paused: boolean; extendedUntil: string | null;
  reminders: ScheduleReminder[];
  /** This cycle's log rows, test rows excluded. */
  log: LogRow[];
}
export type Action = { type: 'send'; reminder: ScheduleReminder; due: Date } | { type: 'close'; reminder: ScheduleReminder; warning: LogRow; due: Date };
/** A Day 2 / 5 / 7 reminder that could not go within a day of falling due is dropped rather than sent late. */
export const STALE_MS = 24 * 3_600_000;
export const AUTO_TRIGGERS = ['not_started', 'started_not_signed', 'close_off_warning', 'close_off_final'];
export const closeReason = (warningDays: number, graceDays: number) => `Closed off — fact find not finished by Day ${warningDays + graceDays}`;

/** Why nothing automatic happens for this fact find right now, or null when the timeline is running. */
export function blockedReason(state: ScheduleState, now: Date): string | null {
  if (!state.automation.on || !state.automation.since) return 'Automatic sending is switched off for this brokerage.';
  if (state.status === 'completed') return 'The fact find is completed, so no reminders or close-off apply.';
  if (!state.dealOpen) return 'The file is on the Lost, Settled or Parked board, so nothing is sent.';
  if (!state.invitedAt) return 'No fact find invitation has been emailed, so there is nothing to count from.';
  if (state.reopenedAfterInvite) return 'Staff reopened this file, so nothing automatic runs until a new invitation is sent.';
  if (state.paused) return 'Paused by staff for this file.';
  if (state.extendedUntil && new Date(state.extendedUntil).getTime() > now.getTime()) return `Extended by staff: nothing automatic before ${formatWhen(new Date(state.extendedUntil))}.`;
  return null;
}
const row = (state: ScheduleState, key: string) => state.log.find(entry => entry.key === key);
const afterSwitch = (state: ScheduleState, due: Date) => !!state.automation.since && due.getTime() > new Date(state.automation.since).getTime();

/** What should happen now, most important first: close, then warn, then a reminder. Empty outside 8 am – 6 pm Melbourne. */
export function planActions(state: ScheduleState, now: Date): Action[] {
  if (blockedReason(state, now) || !inSendWindow(now)) return [];
  const invited = new Date(state.invitedAt!); const t = now.getTime(); const actions: Action[] = [];
  const on = state.reminders.filter(r => r.enabled); const warning = on.find(r => r.key === WARNING_KEY); const final = on.find(r => r.key === FINAL_KEY);
  const warned = row(state, WARNING_KEY);
  if (final && warned?.status === 'sent' && warned.closeAt && !row(state, FINAL_KEY)) {
    const due = new Date(Math.max(new Date(warned.closeAt).getTime(), state.extendedUntil ? new Date(state.extendedUntil).getTime() : 0));
    if (due.getTime() <= t && afterSwitch(state, due)) actions.push({ type: 'close', reminder: final, warning: warned, due });
  }
  if (warning && !warned) { const due = dueAt(invited, warning.days); if (due.getTime() <= t && afterSwitch(state, due)) actions.push({ type: 'send', reminder: warning, due }); }
  // Once the warning has gone (or been skipped), the gentler reminders stop.
  if (!warned) {
    const due = (r: ScheduleReminder) => r.trigger === 'not_started' ? (state.status === 'not_started' ? dueAt(invited, r.days) : null)
      : r.trigger === 'started_not_signed' ? (state.status === 'in_progress' && state.lastActivityAt ? dueAt(new Date(state.lastActivityAt), r.days) : null) : null;
    const ready = on.filter(r => r.key !== WARNING_KEY && r.key !== FINAL_KEY && !row(state, r.key)).map(r => ({ r, due: due(r) }))
      .filter((x): x is { r: ScheduleReminder; due: Date } => !!x.due && x.due.getTime() <= t && t - x.due.getTime() < STALE_MS && afterSwitch(state, x.due))
      .sort((a, b) => b.due.getTime() - a.due.getTime());
    if (ready.length) actions.push({ type: 'send', reminder: ready[0].r, due: ready[0].due });
  }
  return actions;
}

export type TimelineState = 'sent' | 'closed' | 'skipped' | 'failed' | 'sending' | 'upcoming' | 'off' | 'before_switch' | 'missed' | 'not_applicable';
export interface TimelineLine { key: string; name: string; state: TimelineState; when: string | null; text: string }
/** The timeline as staff read it on a fact find: what was sent, what was skipped and why, and what is still to come. */
export function timeline(state: ScheduleState, now: Date): TimelineLine[] {
  const invited = state.invitedAt ? new Date(state.invitedAt) : null; const warning = state.reminders.find(r => r.key === WARNING_KEY); const warned = row(state, WARNING_KEY);
  const lines = state.reminders.filter(r => AUTO_TRIGGERS.includes(r.trigger)).map((r): TimelineLine & { order: number } => {
    const done = row(state, r.key);
    let due: Date | null = null;
    if (invited) {
      if (r.key === FINAL_KEY) due = warned?.closeAt ? new Date(Math.max(new Date(warned.closeAt).getTime(), state.extendedUntil ? new Date(state.extendedUntil).getTime() : 0)) : warning ? dueAt(invited, warning.days + (warning.graceDays ?? r.days), DEADLINE_HOUR) : null;
      else if (r.trigger === 'started_not_signed') due = state.status === 'in_progress' && state.lastActivityAt ? dueAt(new Date(state.lastActivityAt), r.days) : null;
      else if (r.trigger === 'not_started') due = state.status === 'not_started' ? dueAt(invited, r.days) : null;
      else due = dueAt(invited, r.days);
    }
    const order = due?.getTime() ?? Number.MAX_SAFE_INTEGER; const at = due ? formatWhen(due) : null; const base = { key: r.key, name: r.name, order };
    if (done) {
      const when = done.at ? formatWhen(new Date(done.at)) : null;
      if (done.status === 'sent') return { ...base, state: 'sent', when, text: `Emailed to ${done.sentTo ?? 'the client'}${done.closeAt ? ` — deadline ${formatDeadline(new Date(done.closeAt))}` : ''}` };
      if (done.status === 'closed') return { ...base, state: 'closed', when, text: `“File closed” email sent to ${done.sentTo ?? 'the client'} and the file closed to Lost` };
      if (done.status === 'sending') return { ...base, state: 'sending', when, text: 'Started but not confirmed — check the deal before doing anything by hand' };
      return { ...base, state: done.status, when, text: `${done.status === 'skipped' ? 'Not sent' : 'Failed'}: ${done.reason ?? 'no reason recorded'}` };
    }
    if (!r.enabled) return { ...base, state: 'off', when: null, text: 'This reminder is Off in Settings › Reminders' };
    if (!due) return { ...base, state: 'not_applicable', when: null, text: r.trigger === 'not_started' ? 'Only while the fact find is not started' : r.trigger === 'started_not_signed' ? 'Only once the client has started' : 'Needs an emailed invitation to count from' };
    if (r.key !== FINAL_KEY && warned) return { ...base, state: 'not_applicable', when: null, text: 'Stopped — the close-off warning has taken over' };
    if (!afterSwitch(state, due) && state.automation.on) return { ...base, state: 'before_switch', when: at, text: 'Fell due before automatic sending was switched on, so it will not be sent' };
    if (r.key !== WARNING_KEY && r.key !== FINAL_KEY && now.getTime() - due.getTime() >= STALE_MS) return { ...base, state: 'missed', when: at, text: 'Not sent within a day of falling due, so it was dropped' };
    return { ...base, state: 'upcoming', when: at, text: r.key === FINAL_KEY ? (warned ? 'File closes then if the fact find is still not finished' : 'About then — the exact time is the deadline the warning names when it is sent') : r.key === WARNING_KEY ? `Warning goes then, giving ${warning?.graceDays ?? 2} calendar days` : 'Reminder goes then' };
  });
  return lines.sort((a, b) => a.order - b.order).map(({ order: _order, ...line }) => line);
}

// ── Running one fact find ────────────────────────────────────────────────────────────────────────────────────────
export interface OutEmail { to: string; subject: string; body: string; key: string; firstName: string; link?: string; closeDate?: string }
export interface RunDeps {
  now: () => Date;
  /** Read fresh every time it is called: this is the re-check immediately before a warning or a close. */
  state: () => Promise<ScheduleState | null>;
  recipient: () => Promise<{ email: string | null; firstName: string }>;
  brokerName: () => Promise<string>;
  optedOut: (email: string) => Promise<boolean>;
  /** Writes the log row for this reminder and this invitation. Null when another run already has it. */
  claim: (key: string, due: Date) => Promise<string | null>;
  /** Removes a claim that turned out not to apply (the status changed in the same moment), so it can run later. */
  release: (logId: string) => Promise<void>;
  finish: (logId: string, result: { status: 'sent' | 'skipped' | 'failed'; reason?: string; sentTo?: string; subject?: string; closeAt?: Date; resendId?: string; linkId?: string | null }) => Promise<void>;
  /** A personal link for this email only; removed again if the email is not accepted. */
  mintLink: () => Promise<{ id: string; url: string } | null>;
  dropLink: (id: string) => Promise<void>;
  send: (email: OutEmail, idempotencyKey: string) => Promise<{ ok: true; id: string } | { ok: false; detail: string }>;
  /** Throws, changing nothing, when the file cannot be closed now. */
  closeCheck: (logId: string, reason: string) => Promise<void>;
  /** The existing close step. Throws when it does not close. */
  close: (logId: string, email: { to: string; subject: string }, reason: string) => Promise<void>;
  /** A line on the deal's timeline. */
  note: (text: string) => Promise<void>;
  /** A task on the deal so a person looks at it. */
  flag: (title: string, detail: string) => Promise<void>;
}
export type Outcome = { action: 'none' } | { action: 'sent' | 'skipped' | 'failed' | 'closed' | 'emailed_not_closed'; key: string; reason?: string };
const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const why = (error: unknown, fallback: string) => (error instanceof Error && error.message) || fallback;
const never = async (work: () => Promise<unknown>) => { try { await work(); } catch { /* a note or task must never undo what was done */ } };

/** Does at most one thing for one fact find: the most important action that is due. Safe to call again at any time. */
export async function runOne(deps: RunDeps): Promise<Outcome> {
  const state = await deps.state(); if (!state) return { action: 'none' };
  const action = planActions(state, deps.now())[0]; if (!action) return { action: 'none' };
  const { reminder } = action; const key = reminder.key; const important = key === WARNING_KEY || key === FINAL_KEY;
  const logId = await deps.claim(key, action.due); if (!logId) return { action: 'none' };
  // Re-check straight after claiming: if anything changed in that moment, give the claim back and do nothing.
  const fresh = await deps.state();
  if (!fresh || !planActions({ ...fresh, log: fresh.log.filter(entry => entry.id !== logId) }, deps.now()).some(a => a.reminder.key === key && a.type === action.type)) { await deps.release(logId); return { action: 'none' }; }
  const stop = async (status: 'skipped' | 'failed', reason: string, to?: string): Promise<Outcome> => {
    await deps.finish(logId, { status, reason, sentTo: to });
    await never(() => deps.note(`🤖 Automatic ${key === FINAL_KEY ? 'close-off' : 'reminder'} “${reminder.name}” ${status === 'skipped' ? 'was not sent' : 'failed'}: ${reason}${key === FINAL_KEY ? ' The file was left open.' : key === WARNING_KEY ? ' The file will not be closed automatically.' : ''}`));
    if (important) await never(() => deps.flag(key === FINAL_KEY ? 'Automatic close-off did not run — check this file' : 'Close-off warning was not sent — check this file', `${reason} ${key === FINAL_KEY ? 'The file was left open.' : 'The file will not be closed automatically for this invitation.'} Fix the client’s email if needed, then send a new fact find invitation to restart the timeline, or close the file by hand.`));
    return { action: status, key, reason };
  };
  let who: { email: string | null; firstName: string }; let brokerName: string;
  try { who = await deps.recipient(); brokerName = await deps.brokerName(); } catch (error) { return stop('failed', why(error, 'The client’s details could not be read.')); }
  const to = (who.email ?? '').trim();
  if (!to) return stop('skipped', 'There is no client email on the deal.');
  if (!EMAIL.test(to)) return stop('skipped', `The client email on the deal (${to}) is not a valid address.`, to);
  try { if (await deps.optedOut(to)) return stop('skipped', `${to} is on the do-not-email list (unsubscribed or bounced).`, to); }
  catch { return stop('failed', 'The do-not-email list could not be checked, so nothing was sent.', to); }

  const closeAt = key === WARNING_KEY ? deadlineAt(deps.now(), reminder.graceDays ?? 2) : undefined;
  const values: Values = { first_name: who.firstName.trim() || 'there', broker_name: brokerName.trim() || 'Margin Finance', ...(closeAt ? { close_date: formatDeadline(closeAt) } : {}) };
  const wantsLink = key !== FINAL_KEY && reminder.body.includes(LINK_TOKEN);
  const left = [...new Set([...unfilled(reminder.subject, values, false), ...unfilled(reminder.body, values, wantsLink)])];
  if (left.length) return stop('failed', `The saved wording uses ${left.join(', ')}, which cannot be filled in. Fix it in Settings › Reminders.`, to);
  const subject = subjectLine(reminder.subject, values); const body = fill(reminder.body, values).trim();
  if (!subject || !body) return stop('failed', 'The saved wording has no subject or no message. Fix it in Settings › Reminders.', to);

  if (action.type === 'close') {
    const warningDays = fresh.reminders.find(r => r.key === WARNING_KEY)?.days ?? 10; const grace = fresh.reminders.find(r => r.key === WARNING_KEY)?.graceDays ?? reminder.days;
    const reason = closeReason(warningDays, grace);
    try { await deps.closeCheck(logId, reason); } catch (error) { return stop('skipped', why(error, 'The file could not be closed right now.'), to); }
    let sent; try { sent = await deps.send({ to, subject, body, key, firstName: values.first_name }, `ff-auto-${logId}`); } catch (error) { sent = { ok: false as const, detail: why(error, 'The email could not be sent.') }; }
    if (sent.ok === false) return stop('failed', `The “file closed” email was not accepted (${sent.detail}).`, to);
    try { await deps.close(logId, { to, subject }, reason); return { action: 'closed', key }; }
    catch (error) {
      const reasonText = `The “file closed” email WAS sent to ${to}, but the file could not be closed: ${why(error, 'unknown error')}.`;
      await never(() => deps.finish(logId, { status: 'failed', reason: reasonText, sentTo: to, subject }));
      await never(() => deps.note(`🤖 ${reasonText} Close it with “Close file” — do not send the email again.`));
      await never(() => deps.flag('Client was told their file is closed, but it is still open', `${reasonText} Close it with “Close file” — do not send the email again.`));
      return { action: 'emailed_not_closed', key, reason: reasonText };
    }
  }

  let link: { id: string; url: string } | null = null;
  if (wantsLink) { try { link = await deps.mintLink(); } catch { link = null; } if (!link) return stop('failed', 'A personal link for the email could not be created.', to); }
  let sent; try { sent = await deps.send({ to, subject, body, key, firstName: values.first_name, link: link?.url, closeDate: values.close_date }, `ff-auto-${logId}`); } catch (error) { sent = { ok: false as const, detail: why(error, 'The email could not be sent.') }; }
  if (sent.ok === false) { if (link) await never(() => deps.dropLink(link!.id)); return stop('failed', `The email was not accepted (${sent.detail}).`, to); }
  await deps.finish(logId, { status: 'sent', sentTo: to, subject, closeAt, resendId: sent.id, linkId: link?.id ?? null });
  await never(() => deps.note(`🤖 Automatic ${key === WARNING_KEY ? 'close-off warning' : 'reminder'} “${reminder.name}” emailed to ${to} · Subject: “${subject}”${closeAt ? ` · Deadline given: ${formatDeadline(closeAt)}. The file closes then if the fact find is still not finished.` : ''}`));
  return { action: 'sent', key };
}
