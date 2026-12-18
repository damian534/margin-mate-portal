// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { DEFAULT_REMINDERS, FINAL_KEY, WARNING_KEY } from '../../supabase/functions/_shared/factFindReminders';
import { deadlineAt, dueAt, formatDeadline, inSendWindow } from '../../supabase/functions/_shared/melbourneTime';
import { blockedReason, closeReason, planActions, runOne, timeline, type LogRow, type RunDeps, type ScheduleReminder, type ScheduleState } from '../../supabase/functions/_shared/reminderSchedule';
import { extendUntil, scheduleReminders, testEligible } from './factFindSchedule';

// A made-up client. Melbourne is UTC+11 in December, so 22:00Z is 9:00 am the next day there.
const at = (iso: string) => new Date(iso);
const INVITED = '2026-12-01T03:00:00Z'; // 2:00 pm Tuesday 1 December 2026, Melbourne
const SWITCHED_ON = '2026-11-30T00:00:00Z';
const reminders = (on: string[] = ['day2_not_started', 'day5_not_started', 'day10_not_started', WARNING_KEY, FINAL_KEY]): ScheduleReminder[] =>
  DEFAULT_REMINDERS.filter(d => d.group !== 'documents').map(d => ({ key: d.key, name: d.name, trigger: d.trigger, days: d.days, graceDays: d.graceDays ?? null, enabled: on.includes(d.key), subject: d.subject, body: d.body }));
const state = (patch: Partial<ScheduleState> = {}): ScheduleState => ({ automation: { on: true, since: SWITCHED_ON }, invitedAt: INVITED, status: 'not_started', lastActivityAt: INVITED, dealOpen: true, reopenedAfterInvite: false, paused: false, extendedUntil: null, reminders: reminders(), log: [], ...patch });
const keys = (s: ScheduleState, now: string) => planActions(s, at(now)).map(a => `${a.type}:${a.reminder.key}`);
const DAY2 = '2026-12-02T22:05:00Z'; const DAY5 = '2026-12-05T22:05:00Z'; const DAY7 = '2026-12-07T22:05:00Z'; const DAY10 = '2026-12-10T22:05:00Z';
const WARNED_AT = '2026-12-10T22:11:00Z'; const DEADLINE = deadlineAt(at(WARNED_AT), 2); // 5:00 pm Sunday 13 December, Melbourne
const warned = (patch: Partial<LogRow> = {}): LogRow => ({ id: 'w1', key: WARNING_KEY, status: 'sent', closeAt: DEADLINE.toISOString(), at: WARNED_AT, sentTo: 'dana.dummy@example.com', ...patch });

describe('Melbourne calendar days', () => {
  it('counts whole Melbourne days from the invitation and sends at 9:00 am', () => {
    expect(dueAt(at(INVITED), 2).toISOString()).toBe('2026-12-02T22:00:00.000Z'); // 9:00 am Thursday 3 December
    expect(dueAt(at(INVITED), 10).toISOString()).toBe('2026-12-10T22:00:00.000Z'); // 9:00 am Friday 11 December
    // An invitation sent at 11:30 pm Melbourne still belongs to that Melbourne day.
    expect(dueAt(at('2026-12-01T12:30:00Z'), 2).toISOString()).toBe('2026-12-02T22:00:00.000Z');
    // Across the end of daylight saving (5 April 2026) 9:00 am is still 9:00 am.
    expect(dueAt(at('2026-04-03T01:00:00Z'), 5).toISOString()).toBe('2026-04-07T23:00:00.000Z');
  });
  it('gives two calendar days, not business days, and states the time', () => {
    expect(formatDeadline(DEADLINE)).toBe('5:00 pm on Sunday, 13 December 2026 (Melbourne time)');
    expect(DEADLINE.getTime() - at(WARNED_AT).getTime()).toBeGreaterThanOrEqual(2 * 86_400_000);
  });
  it('only emails between 8 am and 6 pm Melbourne time', () => {
    expect(inSendWindow(at('2026-12-02T22:05:00Z'))).toBe(true); expect(inSendWindow(at('2026-12-02T20:30:00Z'))).toBe(false); expect(inSendWindow(at('2026-12-03T07:30:00Z'))).toBe(false);
  });
});

describe('fact-find timeline: what is due', () => {
  it('Day 2, Day 5 and Day 7 reminders, then the Day 10 warning', () => {
    expect(keys(state(), '2026-12-01T22:05:00Z')).toEqual([]);
    expect(keys(state(), DAY2)).toEqual(['send:day2_not_started']);
    expect(keys(state({ log: [{ key: 'day2_not_started', status: 'sent' }] }), DAY5)).toEqual(['send:day5_not_started']);
    expect(keys(state({ log: [{ key: 'day2_not_started', status: 'sent' }, { key: 'day5_not_started', status: 'sent' }] }), DAY7)).toEqual(['send:day10_not_started']);
    expect(keys(state(), DAY10)).toEqual([`send:${WARNING_KEY}`]);
  });
  it('warns on Day 10 whether the client has started or not', () => expect(keys(state({ status: 'in_progress' }), DAY10)).toEqual([`send:${WARNING_KEY}`]));
  it('closes only after its own warning was sent and that deadline has passed', () => {
    expect(keys(state({ log: [warned()] }), '2026-12-12T22:05:00Z')).toEqual([]); // Day 12 morning: the deadline is 5:00 pm
    expect(keys(state({ log: [warned()] }), '2026-12-13T06:05:00Z')).toEqual([`close:${FINAL_KEY}`]);
    // No warning sent, a skipped or failed warning, or a test warning: never a close.
    expect(keys(state({ reminders: reminders([FINAL_KEY]) }), '2026-12-20T00:05:00Z')).toEqual([]);
    expect(keys(state({ log: [warned({ status: 'skipped' })] }), '2026-12-20T00:05:00Z')).toEqual([]);
    expect(keys(state({ log: [warned({ status: 'failed' })] }), '2026-12-20T00:05:00Z')).toEqual([]);
    // One close per invitation.
    expect(keys(state({ log: [warned(), { key: FINAL_KEY, status: 'closed' }] }), '2026-12-20T00:05:00Z')).toEqual([]);
  });
  it('sends nothing for a reminder that is Off, or when the brokerage switch is Off', () => {
    expect(keys(state({ reminders: reminders([]) }), DAY10)).toEqual([]);
    expect(keys(state({ automation: { on: false, since: SWITCHED_ON } }), DAY2)).toEqual([]);
    expect(keys(state({ reminders: reminders(['day2_not_started']) }), DAY10)).toEqual([]); // warning Off: no warning, so never a close
  });
  it('no catch-up: nothing that fell due before the switch was turned on is sent, and no file closes on an old warning', () => {
    const late = { on: true, since: '2026-12-11T00:00:00Z' }; // switched on after the Day 10 warning fell due
    expect(keys(state({ automation: late }), '2026-12-11T00:05:00Z')).toEqual([]);
    expect(keys(state({ automation: late }), '2026-12-20T00:05:00Z')).toEqual([]);
    expect(timeline(state({ automation: late }), at('2026-12-11T00:05:00Z')).find(l => l.key === WARNING_KEY)).toMatchObject({ state: 'before_switch' });
    // Switched on between Day 5 and Day 7: Day 7 and the warning still go, Day 2 and Day 5 never do.
    const mid = { on: true, since: '2026-12-06T00:00:00Z' };
    expect(keys(state({ automation: mid }), '2026-12-06T22:05:00Z')).toEqual([]);
    expect(keys(state({ automation: mid }), DAY7)).toEqual(['send:day10_not_started']);
    expect(keys(state({ automation: mid }), DAY10)).toEqual([`send:${WARNING_KEY}`]);
  });
  it('drops a Day 2 / 5 / 7 reminder that could not go within a day, instead of sending it late', () => expect(keys(state(), '2026-12-04T22:05:00Z')).toEqual([]));
  it('leaves alone a completed fact find, a closed or parked file, a reopened file, a paused file and an extended file', () => {
    for (const patch of [{ status: 'completed' as const }, { dealOpen: false }, { reopenedAfterInvite: true }, { paused: true }, { extendedUntil: '2026-12-31T06:00:00Z' }, { invitedAt: null }]) {
      expect(keys(state(patch), DAY10)).toEqual([]);
      expect(keys(state({ ...patch, log: [warned()] }), '2026-12-13T06:05:00Z')).toEqual([]);
      expect(blockedReason(state(patch), at(DAY10))).toBeTruthy();
    }
    expect(blockedReason(state(), at(DAY10))).toBeNull();
  });
  it('an extension moves the close to the extended time; a pause holds it until resumed', () => {
    const extended = state({ log: [warned()], extendedUntil: '2026-12-16T06:00:00Z' });
    expect(keys(extended, '2026-12-15T23:05:00Z')).toEqual([]); expect(keys(extended, '2026-12-16T06:05:00Z')).toEqual([`close:${FINAL_KEY}`]);
    expect(keys(state({ log: [warned()], paused: true }), '2026-12-20T00:05:00Z')).toEqual([]); expect(keys(state({ log: [warned()] }), '2026-12-20T00:05:00Z')).toEqual([`close:${FINAL_KEY}`]);
  });
  it('the reason recorded on the file names the day', () => expect(closeReason(10, 2)).toBe('Closed off — fact find not finished by Day 12'));
  it('shows staff what was sent and what is still to come', () => {
    const lines = timeline(state({ log: [{ key: 'day2_not_started', status: 'sent', sentTo: 'dana.dummy@example.com', at: DAY2 }] }), at('2026-12-04T00:00:00Z'));
    expect(lines.map(l => [l.key, l.state])).toEqual([['day2_not_started', 'sent'], ['day5_not_started', 'upcoming'], ['day10_not_started', 'upcoming'], [WARNING_KEY, 'upcoming'], [FINAL_KEY, 'upcoming'], ['started_not_signed', 'off']]);
    expect(lines[3].when).toBe('Fri 11 Dec 2026, 9:00 am'); expect(lines[4].when).toBe('Sun 13 Dec 2026, 5:00 pm');
  });
});

describe('fact-find timeline: running one fact find', () => {
  let file: { state: ScheduleState; email: string | null; optedOut: boolean; sendOk: boolean; closeOk: boolean; checkOk: boolean; log: any[]; sent: any[]; notes: string[]; tasks: string[]; links: string[]; closed: any[]; now: string };
  let deps: RunDeps;
  beforeEach(() => {
    file = { state: state(), email: 'dana.dummy@example.com', optedOut: false, sendOk: true, closeOk: true, checkOk: true, log: [], sent: [], notes: [], tasks: [], links: [], closed: [], now: DAY10 };
    deps = {
      now: () => at(file.now),
      state: vi.fn(async () => ({ ...file.state, log: [...file.state.log, ...file.log.map(r => ({ id: r.id, key: r.key, status: r.status, closeAt: r.closeAt ?? null }))] })),
      recipient: async () => ({ email: file.email, firstName: 'Dana' }), brokerName: async () => 'Damian Medici',
      optedOut: async () => file.optedOut,
      claim: vi.fn(async (key: string) => { if (file.log.some(r => r.key === key) || file.state.log.some(r => r.key === key)) return null; const id = `log-${file.log.length + 1}`; file.log.push({ id, key, status: 'sending' }); return id; }),
      release: vi.fn(async (id: string) => { file.log = file.log.filter(r => r.id !== id); }),
      finish: vi.fn(async (id: string, result: any) => { Object.assign(file.log.find(r => r.id === id), result, { closeAt: result.closeAt?.toISOString() }); }),
      mintLink: async () => { file.links.push('link-1'); return { id: 'link-1', url: 'https://connect.margin.com.au/fact-find/abc' }; },
      dropLink: async (id: string) => { file.links = file.links.filter(l => l !== id); },
      send: vi.fn(async (email: any, key: string) => { if (!file.sendOk) return { ok: false as const, detail: '[500] provider down' }; file.sent.push({ ...email, idempotencyKey: key }); return { ok: true as const, id: 're_1' }; }),
      closeCheck: vi.fn(async () => { if (!file.checkOk) throw new Error('This file is already closed or settled, so a close-off email cannot be sent for it.'); }),
      close: vi.fn(async (id: string, email: any, reason: string) => { if (!file.closeOk) throw new Error('database unavailable'); file.closed.push({ ...email, reason }); file.log.find(r => r.id === id).status = 'closed'; }),
      note: async (text: string) => { file.notes.push(text); }, flag: async (title: string) => { file.tasks.push(title); },
    };
  });
  it('Day 10: sends the warning once, with the exact deadline and a personal link, and records it', async () => {
    expect(await runOne(deps)).toEqual({ action: 'sent', key: WARNING_KEY });
    expect(file.sent).toHaveLength(1);
    expect(file.sent[0]).toMatchObject({ to: 'dana.dummy@example.com', subject: "We Haven't Heard From You", link: 'https://connect.margin.com.au/fact-find/abc', closeDate: '5:00 pm on Sunday, 13 December 2026 (Melbourne time)', idempotencyKey: 'ff-auto-log-1' });
    expect(file.sent[0].body).toContain('Please complete and submit it by 5:00 pm on Sunday, 13 December 2026 (Melbourne time).'); expect(file.sent[0].body).toContain('Hi Dana,'); expect(file.sent[0].body).not.toMatch(/\{\{(?!fact_find_link)/);
    expect(file.log[0]).toMatchObject({ key: WARNING_KEY, status: 'sent', sentTo: 'dana.dummy@example.com', linkId: 'link-1' }); expect(file.log[0].closeAt).toBe('2026-12-13T06:00:00.000Z');
    expect(file.notes[0]).toContain('Deadline given: 5:00 pm on Sunday, 13 December 2026 (Melbourne time)'); expect(file.closed).toEqual([]);
    // A second run, or an overlapping one, does nothing more.
    expect(await runOne(deps)).toEqual({ action: 'none' }); expect(file.sent).toHaveLength(1);
  });
  it('Day 12: sends the “file closed” email, and closes only once it was accepted', async () => {
    file.state = state({ log: [warned()] }); file.now = '2026-12-13T06:05:00Z';
    expect(await runOne(deps)).toEqual({ action: 'closed', key: FINAL_KEY });
    expect(file.sent[0]).toMatchObject({ subject: 'Your File Has Been Closed' }); expect(file.sent[0].link).toBeUndefined(); expect(file.sent[0].body).toContain('your file has been closed');
    expect((deps.closeCheck as any).mock.invocationCallOrder[0]).toBeLessThan((deps.send as any).mock.invocationCallOrder[0]); expect((deps.send as any).mock.invocationCallOrder[0]).toBeLessThan((deps.close as any).mock.invocationCallOrder[0]);
    expect(file.closed).toEqual([{ to: 'dana.dummy@example.com', subject: 'Your File Has Been Closed', reason: 'Closed off — fact find not finished by Day 12' }]);
    expect(await runOne(deps)).toEqual({ action: 'none' }); expect(file.sent).toHaveLength(1); expect(file.closed).toHaveLength(1);
  });
  it('re-checks straight before acting: completed, paused or closed in that moment → nothing is sent and the claim is given back', async () => {
    for (const change of [{ status: 'completed' as const }, { paused: true }, { dealOpen: false }, { extendedUntil: '2026-12-31T00:00:00Z' }]) {
      file.log = []; file.sent = []; file.state = state(); let calls = 0;
      (deps.state as any).mockImplementation(async () => (++calls === 1 ? state() : state(change)));
      expect(await runOne(deps)).toEqual({ action: 'none' }); expect(file.sent).toEqual([]); expect(file.log).toEqual([]); expect(file.closed).toEqual([]);
    }
  });
  it('do-not-email, no email or an invalid email → the warning is not sent, the reason is recorded, a task is raised and the file is never closed', async () => {
    for (const [setup, reason] of [[() => { file.optedOut = true; }, 'do-not-email list'], [() => { file.email = null; }, 'no client email'], [() => { file.email = 'not-an-email'; }, 'not a valid address']] as const) {
      file.log = []; file.sent = []; file.notes = []; file.tasks = []; file.optedOut = false; file.email = 'dana.dummy@example.com'; setup();
      expect(await runOne(deps)).toMatchObject({ action: 'skipped', key: WARNING_KEY, reason: expect.stringContaining(reason) });
      expect(file.sent).toEqual([]); expect(file.log[0]).toMatchObject({ status: 'skipped' }); expect(file.notes[0]).toContain('The file will not be closed automatically'); expect(file.tasks).toEqual(['Close-off warning was not sent — check this file']);
      // Days later there is still no close: a close needs a sent warning.
      file.now = '2026-12-20T00:05:00Z'; expect(await runOne(deps)).toEqual({ action: 'none' }); expect(file.closed).toEqual([]); file.now = DAY10;
    }
  });
  it('the warning email is not accepted → recorded as failed, its link removed, a task raised, never closed', async () => {
    file.sendOk = false;
    expect(await runOne(deps)).toMatchObject({ action: 'failed', key: WARNING_KEY }); expect(file.links).toEqual([]); expect(file.tasks).toHaveLength(1);
    file.now = '2026-12-20T00:05:00Z'; file.sendOk = true; expect(await runOne(deps)).toEqual({ action: 'none' }); expect(file.closed).toEqual([]);
  });
  it('the “file closed” email is not accepted, or the client is on the do-not-email list → the file stays open and is flagged', async () => {
    file.state = state({ log: [warned()] }); file.now = '2026-12-13T06:05:00Z'; file.sendOk = false;
    expect(await runOne(deps)).toMatchObject({ action: 'failed', key: FINAL_KEY }); expect(deps.close).not.toHaveBeenCalled(); expect(file.tasks).toEqual(['Automatic close-off did not run — check this file']); expect(file.notes[0]).toContain('The file was left open.');
    file.log = []; file.tasks = []; file.sendOk = true; file.optedOut = true;
    expect(await runOne(deps)).toMatchObject({ action: 'skipped', key: FINAL_KEY }); expect(deps.send).toHaveBeenCalledTimes(1); expect(deps.close).not.toHaveBeenCalled();
  });
  it('a file that cannot be closed (already Lost or settled) is not emailed', async () => {
    file.state = state({ log: [warned()] }); file.now = '2026-12-13T06:05:00Z'; file.checkOk = false;
    expect(await runOne(deps)).toMatchObject({ action: 'skipped', key: FINAL_KEY }); expect(deps.send).not.toHaveBeenCalled(); expect(deps.close).not.toHaveBeenCalled();
  });
  it('says so plainly if the email went but the close then failed', async () => {
    file.state = state({ log: [warned()] }); file.now = '2026-12-13T06:05:00Z'; file.closeOk = false;
    expect(await runOne(deps)).toMatchObject({ action: 'emailed_not_closed', key: FINAL_KEY }); expect(file.tasks).toEqual(['Client was told their file is closed, but it is still open']);
  });
  it('wording with a placeholder that cannot be filled is never sent as typed', async () => {
    file.state = state({ reminders: reminders().map(r => r.key === WARNING_KEY ? { ...r, body: `${r.body}\n{{documents_outstanding}}` } : r) });
    expect(await runOne(deps)).toMatchObject({ action: 'failed', reason: expect.stringContaining('{{documents_outstanding}}') }); expect(file.sent).toEqual([]);
  });
});

describe('fact-find timeline: wiring and the test-only check', () => {
  const fn = readFileSync('supabase/functions/fact-find-reminders-run/index.ts', 'utf8'); const sql = readFileSync('drizzle/migrations/0047_fact_find_process_dec18.sql', 'utf8');
  it('runs only for brokerages that switched it on, and only with the schedule’s own credential', () => {
    expect(fn).toContain(".from('broker_email_settings').select('broker_id,reminders_auto,reminders_auto_since').eq('reminders_auto', true)");
    expect(fn).toContain('const denied = authenticateCronRequest(req);\n    if (denied) return denied;');
    expect(fn).not.toContain('documents_outstanding'); // Documents reminders are never sent from here
  });
  it('the switch starts Off, only the broker can turn it on, and the start time cannot be backdated', () => {
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS reminders_auto boolean NOT NULL DEFAULT false/);
    expect(sql).toContain("IF NOT (public.is_connect_staff(_uid) AND (_broker_id = _uid OR public.is_super_admin(_uid))) THEN");
    expect(sql).toContain('reminders_auto_since = CASE WHEN _on THEN _now ELSE reminders_auto_since END');
    expect(sql).toContain('NEW.reminders_auto := OLD.reminders_auto; NEW.reminders_auto_since := OLD.reminders_auto_since;');
    expect(sql).not.toMatch(/cron\.schedule|net\.http_post|SET reminders_auto = true/i);
  });
  it('the close step re-checks everything itself and is callable by the system only', () => {
    expect(sql).toContain("RAISE EXCEPTION 'The fact find has been completed, so the file is not closed.'");
    expect(sql).toContain("RAISE EXCEPTION 'The close-off is paused or extended for this file.'");
    expect(sql).toContain("w.status = 'sent' AND NOT w.test AND w.close_at IS NOT NULL AND w.close_at <= now()");
    expect(sql).toContain('REVOKE ALL ON FUNCTION public.fact_find_scheduled_close(uuid, uuid, text, text, text, boolean) FROM PUBLIC, anon, authenticated;');
    expect(sql).toContain('UNIQUE (fact_find_id, cycle_at, reminder_key, test)');
  });
  it('the test check can only touch a TEST record whose client email is the signed-in person’s own', () => {
    expect(fn).toContain("if (!label.includes('TEST')) return reply(");
    expect(fn).toContain('if (!own || to.toLowerCase() !== own) return reply(');
    expect(fn).toContain('confirm: z.literal(true)');
    expect(sql).toContain("LIKE '%TEST%'");
    const dummy = { id: 'f', deal_id: 'd', status: 'not_started', progress_pct: 0, fact_find_applicants: [], leads: { first_name: 'TEST DUMMY', last_name: 'Close-off', email: 'Damian@margin.com.au' } } as any;
    expect(testEligible(dummy, 'damian@margin.com.au')).toBe(true); expect(testEligible(dummy, 'someone@margin.com.au')).toBe(false);
    expect(testEligible({ ...dummy, leads: { first_name: 'Dana', last_name: 'Client', email: 'damian@margin.com.au' } }, 'damian@margin.com.au')).toBe(false);
    expect(testEligible({ ...dummy, leads: { ...dummy.leads, email: '' } }, '')).toBe(false);
  });
  it('a reminder with no saved row is Off, and an extension date means 5:00 pm Melbourne that day', () => {
    expect(scheduleReminders([]).every(r => !r.enabled)).toBe(true); expect(scheduleReminders([]).map(r => r.key)).not.toContain('documents_outstanding');
    expect(extendUntil('2026-12-20')?.toISOString()).toBe('2026-12-20T06:00:00.000Z'); expect(extendUntil('20/12/2026')).toBeNull();
  });
});
