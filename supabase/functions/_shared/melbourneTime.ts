// Melbourne calendar maths for reminders and the close-off deadline. Dependency-free, shared by the browser preview
// and the sending function, so the date a client is told is the date the file actually closes.
const TZ = 'Australia/Melbourne';
/** Reminders are sent from 9:00 am; a close-off deadline is 5:00 pm. Nothing is emailed outside 8 am – 6 pm. */
export const SEND_HOUR = 9; export const DEADLINE_HOUR = 17; export const WINDOW_START = 8; export const WINDOW_END = 18;
const DAY_MS = 86_400_000;

export function melbourneParts(date: Date) {
  const parts = new Intl.DateTimeFormat('en-AU', { timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(date);
  const n = (type: string) => Number(parts.find(p => p.type === type)?.value ?? 0);
  return { y: n('year'), m: n('month'), d: n('day'), h: n('hour') % 24, min: n('minute') };
}
/** The instant of a Melbourne wall-clock time (days past the end of a month roll over). */
export function melbourneInstant(y: number, m: number, d: number, h = 0, min = 0): Date {
  const wanted = Date.UTC(y, m - 1, d, h, min); let t = wanted;
  for (let i = 0; i < 3; i++) { const p = melbourneParts(new Date(t)); t -= Date.UTC(p.y, p.m - 1, p.d, p.h, p.min) - wanted; }
  return new Date(t);
}
/** When something counted in Melbourne calendar days falls due: the day of `from` plus `days`, at 9:00 am. */
export function dueAt(from: Date, days: number, hour = SEND_HOUR): Date { const p = melbourneParts(from); return melbourneInstant(p.y, p.m, p.d + days, hour); }
/**
 * The deadline a close-off warning names: 5:00 pm Melbourne time, `graceDays` calendar days after the day it is sent —
 * and never less than `graceDays` full days after it is sent, so a warning sent late in the day still gives the full time.
 */
export function deadlineAt(sentAt: Date, graceDays: number): Date {
  const calendar = dueAt(sentAt, graceDays, DEADLINE_HOUR).getTime(); const full = Math.ceil((sentAt.getTime() + graceDays * DAY_MS) / 60_000) * 60_000;
  return new Date(Math.max(calendar, full));
}
/** "5:00 pm on Friday, 25 December 2026 (Melbourne time)". */
export function formatDeadline(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-AU', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).formatToParts(date);
  const v = (type: string) => parts.find(p => p.type === type)?.value ?? ''; const p = melbourneParts(date);
  return `${p.h % 12 || 12}:${String(p.min).padStart(2, '0')} ${p.h < 12 ? 'am' : 'pm'} on ${v('weekday')}, ${v('day')} ${v('month')} ${v('year')} (Melbourne time)`;
}
/** "Fri 25 Dec, 9:00 am" for staff screens. */
export function formatWhen(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-AU', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).formatToParts(date);
  const v = (type: string) => parts.find(p => p.type === type)?.value ?? ''; const p = melbourneParts(date);
  return `${v('weekday')} ${v('day')} ${v('month')} ${v('year')}, ${p.h % 12 || 12}:${String(p.min).padStart(2, '0')} ${p.h < 12 ? 'am' : 'pm'}`;
}
export const inSendWindow = (now: Date) => { const h = melbourneParts(now).h; return h >= WINDOW_START && h < WINDOW_END; };
