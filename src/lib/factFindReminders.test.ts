// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { DEFAULT_REMINDERS, LINK_TOKEN, SAMPLE, TEST_LINK, bodyBlocks, bodyWarnings, reminderProblems, subjectLine, testSubject, timingLabel } from '../../supabase/functions/_shared/factFindReminders';
import { defaultReminders } from '@/lib/factFindRemindersApi';

const read = (path: string) => readFileSync(path, 'utf8');

describe('fact find reminder wording', () => {
  it('seeds the five reminders with the agreed triggers, days and subjects', () => {
    expect(DEFAULT_REMINDERS.map(d => [d.name, d.trigger, d.days, d.subject])).toEqual([
      ['Day 2 — not started', 'not_started', 2, 'A quick nudge to get started, {{first_name}}'],
      ['Day 5 — not started', 'not_started', 5, 'Your fact find is still waiting, {{first_name}}'],
      ['Day 10 — not started', 'not_started', 10, 'Shall we keep your file open, {{first_name}}?'],
      ['Started but not signed', 'started_not_signed', 3, "You're nearly there, {{first_name}} — just your signature to go"],
      ['Documents outstanding', 'documents_outstanding', 5, 'A few documents still outstanding, {{first_name}}'],
    ]);
    expect(DEFAULT_REMINDERS[0].body).toBe('Hi {{first_name}},\n\nJust a friendly nudge — your fact find is ready and waiting whenever you are. It only takes a few minutes, and you can save and come back to it at any time.\n\n{{fact_find_link}}\n\nIf you have any questions, just reply to this email or give us a call.\n\nKind regards,\n{{broker_name}}\nMargin Finance');
  });
  it('starts every reminder off', () => {
    expect(defaultReminders().map(r => r.enabled)).toEqual([false, false, false, false, false]);
    const sql = read('drizzle/migrations/0043_fact_find_reminders.sql');
    expect(sql).toMatch(/enabled boolean NOT NULL DEFAULT false/);
    expect(sql).toMatch(/ON CONFLICT \(broker_id, reminder_key\) DO NOTHING/);
    expect(sql).not.toMatch(/\btrue\b/i);
  });
  it('the database starting wording is the same as the reset wording', () => {
    const sql = read('drizzle/migrations/0043_fact_find_reminders.sql').replace(/''/g, "'").replace(/\\n/g, '\n');
    for (const d of DEFAULT_REMINDERS) { expect(sql).toContain(d.subject); expect(sql).toContain(d.body); }
  });
  it('fills names and never shows the link as text', () => {
    expect(subjectLine('Nearly there, {{first_name}} {{fact_find_link}}', SAMPLE)).toBe('Nearly there, Damian');
    const blocks = bodyBlocks(DEFAULT_REMINDERS[0].body, SAMPLE);
    expect(blocks[0]).toEqual([[{ text: 'Hi Damian,' }]]);
    expect(blocks[2]).toEqual([[{ link: 'button' }]]);
    expect(blocks[4]).toEqual([[{ text: 'Kind regards,' }], [{ text: 'Damian Medici' }], [{ text: 'Margin Finance' }]]);
    expect(bodyBlocks('Open it here: {{fact_find_link}} today', SAMPLE)).toEqual([[[{ text: 'Open it here: ' }, { link: 'inline' }, { text: ' today' }]]]);
    expect(JSON.stringify(blocks)).not.toContain('http');
    expect(JSON.stringify(blocks)).not.toContain(LINK_TOKEN);
  });
  it('requires a subject, a message and at least one day', () => {
    const ok = { name: 'Day 2', days: 2, subject: 'Hello', body: 'Hi' };
    expect(reminderProblems(ok)).toEqual({});
    expect(reminderProblems({ ...ok, subject: '  ' }).subject).toBeTruthy();
    expect(reminderProblems({ ...ok, body: '\n ' }).body).toBeTruthy();
    expect(reminderProblems({ ...ok, days: 0 }).days).toBeTruthy();
    expect(reminderProblems({ ...ok, days: 1.5 }).days).toBeTruthy();
    expect(reminderProblems({ ...ok, days: NaN }).days).toBeTruthy();
    expect(reminderProblems({ ...ok, days: 1 }).days).toBeUndefined();
    expect(reminderProblems({ ...ok, subject: 'Go {{fact_find_link}}' }).subject).toBeTruthy();
    expect(bodyWarnings('no link')).toHaveLength(1); expect(bodyWarnings('x {{fact_find_link}}')).toHaveLength(0);
  });
  it('labels timing in plain words and marks test subjects', () => {
    expect(timingLabel('not_started', 2)).toBe('2 days after invitation');
    expect(timingLabel('started_not_signed', 1)).toBe('1 day after last activity');
    expect(testSubject('A quick nudge to get started, {{first_name}}')).toBe('[TEST] A quick nudge to get started, Damian');
    expect(TEST_LINK).toBe('https://connect.margin.com.au/fact-find/preview');
  });
});

describe('fact find reminder test send', () => {
  const fn = read('supabase/functions/fact-find-reminder-test/index.ts');
  it('sends only to the signed-in staff member, and accepts wording only', () => {
    expect(fn).toContain("const own = (user.email ?? '').trim();");
    expect(fn).toContain("sendTemplateEmail('fact-find-reminder', own,");
    expect(fn).toContain('z.object({ subject: z.string().min(1).max(SUBJECT_MAX), body: z.string().min(1).max(BODY_MAX) }).strict()');
    expect(fn).toContain('callerIsStaff(caller, user.id)');
    expect(fn).toContain('link: TEST_LINK, test: true');
    expect(fn).not.toMatch(/SERVICE_ROLE|\.from\('(leads|fact_find|contacts)/);
  });
  it('no scheduler or other function reads the reminders', () => {
    for (const name of ['process-workflows', 'send-document-reminders', 'fact-find', 'send-fact-find']) expect(read(`supabase/functions/${name}/index.ts`)).not.toContain('fact_find_reminders');
  });
});
