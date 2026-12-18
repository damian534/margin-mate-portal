// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { DEFAULT_REMINDERS, GROUPS, LINK_TOKEN, SAMPLE, SAMPLE_DOCUMENTS, TEST_LINK, asSendAs, reminderSender, senderNote, bodyBlocks, bodyWarnings, closeDate, defaultFor, linkLabelFor, placeholdersFor, reminderProblems, sampleValues, subjectLine, testSubject, timingLabel, triggersFor, unfilled } from '../../supabase/functions/_shared/factFindReminders';
import { defaultReminders } from '@/lib/factFindRemindersApi';

const read = (path: string) => readFileSync(path, 'utf8');

describe('fact find reminder wording', () => {
  it('seeds the five reminders with the agreed triggers, days and subjects', () => {
    expect(DEFAULT_REMINDERS.slice(0, 5).map(d => [d.name, d.trigger, d.days, d.subject])).toEqual([
      ['Day 2 — not started', 'not_started', 2, 'A quick nudge to get started, {{first_name}}'],
      ['Day 5 — not started', 'not_started', 5, 'Your fact find is still waiting, {{first_name}}'],
      ['Day 7 — not started', 'not_started', 7, 'Shall we keep your file open, {{first_name}}?'],
      ['Started but not finished', 'started_not_signed', 3, "You're nearly there, {{first_name}} — just a few details to go"],
      ['Documents outstanding', 'documents_outstanding', 5, 'A few documents still outstanding, {{first_name}}'],
    ]);
    expect(DEFAULT_REMINDERS[0].body).toBe('Hi {{first_name}},\n\nJust a friendly nudge — your fact find is ready and waiting whenever you are. It only takes a few minutes, and you can save and come back to it at any time.\n\n{{fact_find_link}}\n\nIf you have any questions, just reply to this email or give us a call.\n\nKind regards,\n{{broker_name}}\nMargin Finance');
  });
  it('starts every reminder off', () => {
    expect(defaultReminders()).toHaveLength(9); expect(defaultReminders().every(r => r.enabled === false)).toBe(true);
    const seed = read('supabase/seeds/reminders_documents_close_off.sql');
    expect(seed).toMatch(/d\.grace_days, false, d\.subject/); expect(seed).toMatch(/ON CONFLICT \(broker_id, reminder_key\) DO NOTHING/); expect(seed).not.toMatch(/\btrue\b|\bUPDATE\b|\bDELETE\b/i);
    const sql = read('drizzle/migrations/0043_fact_find_reminders.sql');
    expect(sql).toMatch(/enabled boolean NOT NULL DEFAULT false/);
    expect(sql).toMatch(/ON CONFLICT \(broker_id, reminder_key\) DO NOTHING/);
    expect(sql).not.toMatch(/\btrue\b/i);
  });
  it('the database starting wording is the same as the reset wording', () => {
    // The 18 Dec 2026 timeline update (Day 10 warning, Day 12 close, no signature) rewrote only rows that still held the earlier wording.
    const sql = (read('drizzle/migrations/0043_fact_find_reminders.sql') + read('supabase/seeds/reminders_documents_close_off.sql')).replace(/''/g, "'").replace(/\\n/g, '\n') + read('supabase/seeds/reminders_fact_find_timeline_dec18.sql');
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
    expect(fn).toContain("sendAsBroker('fact-find-reminder', own,"); expect(fn).not.toContain('sendTemplateEmail');
    expect(fn).toContain('z.object({ key: z.enum(KEYS).default(KEYS[0]), subject: z.string().min(1).max(SUBJECT_MAX), body: z.string().min(1).max(BODY_MAX), grace_days: z.number().int().min(1).max(DAYS_MAX).optional(), broker_id: z.string().uuid().optional() }).strict()');
    expect(fn).toContain('callerIsStaff(caller, user.id)');
    expect(fn).toContain('link: TEST_LINK, test: true');
    // The service key reads only the sender (clientSender); another brokerage's sender is refused unless the caller is a super admin.
    expect(fn).not.toMatch(/\.from\(/); expect(fn.match(/\badmin\./g)).toBeNull(); expect(fn.match(/clientSender\(admin, brokerId\)/g)).toHaveLength(1);
    expect(fn).toContain("if (brokerId !== mine && brokerId !== user.id && !superAdmin) return reply({ error: 'You cannot send a test for another brokerage.' }, 403);");
  });
  it('only the manual close-off and the automatic fact-find timeline read the reminders', () => {
    // The manual per-deal close-off reads the saved wording and never looks at the On/Off switch. The hourly job
    // (fact-find-reminders-run) is the only thing that sends by itself, and only for a brokerage that switched it on.
    const readers = readdirSync('supabase/functions').filter(name => existsSync(`supabase/functions/${name}/index.ts`) && read(`supabase/functions/${name}/index.ts`).includes('fact_find_reminders'));
    expect(readers).toEqual(['deal-close-off', 'fact-find-reminders-run']);
    const closeOff = read('supabase/functions/deal-close-off/index.ts');
    expect(closeOff).toContain(".from('fact_find_reminders').select('subject,body')"); expect(closeOff).not.toMatch(/enabled|cron|schedule\(/i);
    expect(read('supabase/functions/_shared/closeOff.ts')).not.toMatch(/enabled/);
    const migration = read('drizzle/migrations/0044_reminders_documents_close_off.sql');
    expect(migration).not.toMatch(/cron\.|net\.http_post|CREATE TRIGGER|\bDELETE\b/i);
  });
});

describe('documents and close-off reminders', () => {
  const by = (key: string) => defaultFor(key)!;
  it('groups the nine reminders: four fact find, three documents, two close off', () => {
    const inGroup = (g: string) => DEFAULT_REMINDERS.filter(d => d.group === g).sort((a, b) => a.sort - b.sort).map(d => [d.name, d.trigger, d.days]);
    expect(GROUPS.map(g => g.label)).toEqual(['Fact Find', 'Documents', 'Close Off']);
    expect(inGroup('fact_find').map(r => r[0])).toEqual(['Day 2 — not started', 'Day 5 — not started', 'Day 7 — not started', 'Started but not finished']);
    expect(inGroup('documents')).toEqual([['Documents requested — none uploaded yet', 'documents_none_uploaded', 3], ['Documents outstanding', 'documents_outstanding', 5], ['Documents partially uploaded', 'documents_partial', 7]]);
    expect(inGroup('close_off')).toEqual([['Day 10 — close-off warning', 'close_off_warning', 10], ['Day 12 — file closed', 'close_off_final', 2]]);
    expect(by('close_off_warning').graceDays).toBe(2); expect(by('close_off_final').graceDays).toBeUndefined();
    expect(triggersFor('documents').map(t => t.label)).toEqual(['Documents requested, none uploaded', 'Documents outstanding', 'Documents partially uploaded, still outstanding']);
    expect(triggersFor('close_off').map(t => t.label)).toEqual(['Fact find not finished — warning', 'Still not finished at the deadline']);
    expect(timingLabel('documents_none_uploaded', 3)).toBe('3 days after documents requested'); expect(timingLabel('close_off_final', 2)).toBe('2 days after the warning'); expect(timingLabel('close_off_warning', 10)).toBe('10 days after invitation');
  });
  it('uses the agreed wording', () => {
    expect(by('documents_none_uploaded').subject).toBe('A quick reminder about your documents, {{first_name}}');
    expect(by('documents_none_uploaded').body).toBe("Hi {{first_name}},\n\nJust a friendly reminder about the documents we requested for your finance application — we haven't received any just yet.\n\nWe still need:\n{{documents_outstanding}}\n\nYou can upload them securely here:\n\n{{fact_find_link}}\n\nIf you're having trouble finding anything, just reply to this email or give us a call and we'll help you work through it.\n\nKind regards,\n{{broker_name}}\nMargin Finance");
    expect(by('documents_partial').subject).toBe('Thanks for uploading — a few documents still to go, {{first_name}}');
    expect(by('documents_partial').body).toBe("Hi {{first_name}},\n\nThanks for the documents you've uploaded so far. There are still a few outstanding before we can keep your application moving:\n\n{{documents_outstanding}}\n\nYou can upload the rest securely here:\n\n{{fact_find_link}}\n\nIf anything on the list is tricky to get hold of, let us know and we'll help you work through it.\n\nKind regards,\n{{broker_name}}\nMargin Finance");
    expect(by('close_off_warning').subject).toBe("We Haven't Heard From You");
    // The warning says what has to be finished, the exact deadline, that the file closes if it is not, and carries the link.
    expect(by('close_off_warning').body).toBe("Hi {{first_name}},\n\nI've reached out via phone and email a few times to check in on your progress with providing us with the information required to assist you with your finance application.\n\nYour fact find has not been finished yet. Please complete and submit it by {{close_date}}. If it is not finished by then, I will be closing off your file.\n\n{{fact_find_link}}\n\nIf you need more time or would like a hand with it, please let me know before then.\n\nThank you\n\nKind regards,\nCorina Spiteri\nExecutive Assistant\nEmail sent on behalf of {{broker_name}}\nMargin Finance");
    expect(by('close_off_final').subject).toBe('Your File Has Been Closed');
    expect(by('close_off_final').body).toBe("Hi {{first_name}},\n\nI've reached out via phone and email a few times to check in on your progress with providing us with the information required to assist you with your finance application.\n\nAs I haven't heard back and the deadline has now passed, your file has been closed.\n\nIf you'd like to continue, please let me know, and I'll gladly reopen it and assist with the next steps.\n\nThank you\n\nKind regards,\nCorina Spiteri\nExecutive Assistant\nEmail sent on behalf of {{broker_name}}\nMargin Finance");
    // No reminder mentions a signature any more.
    for (const d of DEFAULT_REMINDERS) expect(`${d.name} ${d.subject} ${d.body}`).not.toMatch(/sign(ed|ature|ing)?\b/i);
  });
  it('lists each group’s placeholders and button label', () => {
    const tokens = (key: string) => placeholdersFor(key).map(p => p.token);
    expect(tokens('day2_not_started')).toEqual(['{{first_name}}', '{{broker_name}}', '{{fact_find_link}}']);
    expect(tokens('documents_outstanding')).toEqual(['{{first_name}}', '{{broker_name}}', '{{documents_outstanding}}', '{{fact_find_link}}']);
    expect(tokens('close_off_warning')).toEqual(['{{first_name}}', '{{broker_name}}', '{{fact_find_link}}', '{{close_date}}']);
    expect(tokens('close_off_final')).toEqual(['{{first_name}}', '{{broker_name}}']);
    expect(linkLabelFor('fact_find')).toBe('Continue your fact find'); expect(linkLabelFor('documents')).toBe('Upload your documents');
  });
  it('shows outstanding documents as a bulleted list and the link as a button', () => {
    const values = sampleValues('documents_none_uploaded');
    expect(values.documents_outstanding).toEqual(['Photo ID', 'Most recent payslip', 'Three months of bank statements']);
    const blocks = bodyBlocks(by('documents_none_uploaded').body, values);
    expect(blocks[2]).toEqual([[{ text: 'We still need:' }]]);
    expect(blocks[3]).toEqual(SAMPLE_DOCUMENTS.map(item => [{ bullet: item }]));
    expect(blocks[5]).toEqual([[{ link: 'button' }]]);
    expect(JSON.stringify(blocks)).not.toMatch(/http|\{\{/);
  });
  it('names the exact deadline: 5:00 pm Melbourne time, the grace days (calendar days) after the warning is sent', () => {
    const now = new Date('2026-12-17T21:51:00Z'); // 08:51 Friday 18 December 2026 in Melbourne
    expect(closeDate(2, now)).toBe('5:00 pm on Sunday, 20 December 2026 (Melbourne time)'); // calendar days, so a weekend counts
    expect(closeDate(7, now)).toBe('5:00 pm on Friday, 25 December 2026 (Melbourne time)'); expect(closeDate(14, now)).toBe('5:00 pm on Friday, 1 January 2027 (Melbourne time)');
    // Sent after 5:00 pm, the client still gets the full number of days: the deadline is the same clock time, days later.
    expect(closeDate(2, new Date('2026-12-18T07:30:00Z'))).toBe('6:30 pm on Sunday, 20 December 2026 (Melbourne time)');
    // Just after midnight in Melbourne it is already the next day there.
    expect(closeDate(7, new Date('2026-12-18T12:59:00Z'))).toBe('11:59 pm on Friday, 25 December 2026 (Melbourne time)'); expect(closeDate(7, new Date('2026-12-18T13:01:00Z'))).toBe('5:00 pm on Saturday, 26 December 2026 (Melbourne time)');
    expect(sampleValues('close_off_warning', 2, now).close_date).toBe('5:00 pm on Sunday, 20 December 2026 (Melbourne time)');
    expect(sampleValues('close_off_final', 7, now).close_date).toBeUndefined();
    const blocks = bodyBlocks(by('close_off_warning').body, sampleValues('close_off_warning', 2, now)); const text = JSON.stringify(blocks);
    expect(text).toContain('Please complete and submit it by 5:00 pm on Sunday, 20 December 2026 (Melbourne time). If it is not finished by then, I will be closing off your file.'); expect(text).not.toContain('{{');
    expect(blocks.some(lines => JSON.stringify(lines) === '[[{"link":"button"}]]')).toBe(true);
  });
  it('checks grace days only where a reminder has them, and warns about placeholders that cannot be filled', () => {
    const ok = { name: 'Close-off warning', days: 10, subject: 'S', body: 'B' };
    expect(reminderProblems(ok)).toEqual({}); expect(reminderProblems({ ...ok, graceDays: 7 })).toEqual({});
    expect(reminderProblems({ ...ok, graceDays: 0 }).graceDays).toBeTruthy(); expect(reminderProblems({ ...ok, graceDays: NaN }).graceDays).toBeTruthy(); expect(reminderProblems({ ...ok, graceDays: 2.5 }).graceDays).toBeTruthy();
    expect(bodyWarnings(by('close_off_final').body, 'close_off_final')).toEqual([]); expect(bodyWarnings(by('close_off_warning').body, 'close_off_warning')).toEqual([]);
    expect(bodyWarnings('Closing on {{close_date}}', 'close_off_final')).toHaveLength(1);
    expect(bodyWarnings(by('documents_partial').body, 'documents_partial')).toEqual([]);
    expect(unfilled('By {{close_date}} {{first_name}} {{fact_find_link}}', SAMPLE, false)).toEqual(['{{close_date}}', '{{fact_find_link}}']); expect(unfilled('{{fact_find_link}}', SAMPLE, true)).toEqual([]);
  });
});

describe('who reminder, documents, close-off and invitation emails come from', () => {
  const damian = { name: 'Damian Medici', email: 'damian@margin.com.au' };
  it('Broker (the default): the broker’s own name and margin.com.au address, replies to the broker', () => {
    expect(asSendAs(undefined)).toBe('broker'); expect(asSendAs(null)).toBe('broker'); expect(asSendAs('anything')).toBe('broker'); expect(asSendAs('margin_finance')).toBe('margin_finance');
    expect(reminderSender('broker', damian)).toEqual({ from: 'Damian Medici <damian@margin.com.au>', replyTo: 'damian@margin.com.au' });
  });
  it('a broker on another domain keeps their name but never a From address that is not authorised', () => {
    const adam = { name: 'Adam Sleight', email: 'adam.sleight@loanmarket.com.au' };
    expect(reminderSender('broker', adam)).toEqual({ from: 'Adam Sleight <notifications@margin.com.au>', replyTo: 'adam.sleight@loanmarket.com.au' });
    expect(reminderSender('broker', { name: 'Eve', email: 'eve@margin.com.au.evil.com' }).from).toBe('Eve <notifications@margin.com.au>');
    expect(senderNote('broker', adam)).toContain('only margin.com.au addresses are authorised for sending');
  });
  it('Margin Finance: the business address, and replies still go to the broker', () => {
    expect(reminderSender('margin_finance', damian)).toEqual({ from: 'Margin Finance <notifications@margin.com.au>', replyTo: 'damian@margin.com.au' });
    expect(reminderSender('margin_finance', {})).toEqual({ from: 'Margin Finance <notifications@margin.com.au>', replyTo: null });
  });
  it('a name cannot smuggle another address into the From line', () => {
    expect(reminderSender('broker', { name: 'Bad <x@y.com>\r\nBcc: z@y.com', email: 'damian@margin.com.au' }).from).toBe('Bad x@y.comBcc: z@y.com <damian@margin.com.au>');
  });
  it('the sender is worked out on the server from the saved choice, for the test, the close-off and invitations', () => {
    const helper = read('supabase/functions/_shared/brokerEmail.ts');
    expect(helper).toContain("db.from('broker_email_settings').select('client_email_send_as').eq('broker_id', brokerId).maybeSingle()");
    expect(helper).toContain('from: options.sender.from, replyTo: options.sender.replyTo');
    const closeOff = read('supabase/functions/deal-close-off/index.ts');
    expect(closeOff).toContain('sender: await clientSender(admin, deal.brokerId), idempotencyKey: key'); expect(closeOff).toContain('if (deal.brokerId && await emailOptedOut(admin, deal.brokerId, email.to)) return { sent: false };');
    const invite = read('supabase/functions/fact-find/index.ts');
    expect(invite).toContain("sendAsBroker('fact-find-invitation', to, { templateData: invitation, sender: await clientSender(db, find.broker_id), idempotencyKey: key })");
    // An invitation still goes from the Connect address if it cannot go as the broker, with the same link.
    expect(invite).toContain("result = direct ? { sent: true as const } : await sendTemplateEmail('fact-find-invitation', to, { idempotencyKey: key, replyTo: broker.email || undefined, templateData: invitation });");
    const migration = read('drizzle/migrations/0045_client_email_send_as.sql');
    expect(migration).toContain("DEFAULT 'broker'"); expect(migration).not.toMatch(/cron\.|CREATE TRIGGER|\bDELETE\b|\bUPDATE\b/i);
  });
});
