// @vitest-environment node
// Joint deals (Damian, 2 Jan 2027): every applicant gets their own email and link. Dummy people only; every send is a fake.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SECURE_LINK, documentRequestBody, jointProblems, jointRequestBody, personalise } from '../../supabase/functions/_shared/connectEmail';
import { dealReminders, factFindRecipients, notOnFactFind, type PastSend } from '../../supabase/functions/_shared/documentRecipients';
import { applicantPortalUrl, attemptKey, requestTarget } from '../../supabase/functions/_shared/dealDocumentEmail';
import { CHASE_DAYS, chaseDue, chasePlan, chaseRecipients, type ChaseFind } from '../../supabase/functions/_shared/factFindChase';
import { handleConnectEmail, type Caller, type DealApplicant, type Deps, type EmailContext, type EmailRecord, type Outgoing, type SendOutcome } from '../../supabase/functions/send-connect-email/handler';
import { chaseFile, type ChaseDeps } from '../../supabase/functions/send-document-reminders/chase';

const LEAD = '11111111-1111-4111-8111-111111111111'; const FIND = '22222222-2222-4222-8222-222222222222'; const ATTEMPT = '33333333-3333-4333-8333-333333333333';
const ONE = '44444444-4444-4444-8444-444444444441'; const TWO = '44444444-4444-4444-8444-444444444442';
const broker: Caller = { id: 'user-1', signInEmail: 'broker@example.com', email: 'broker@example.com', name: 'TEST Broker', roles: ['broker'] };
const person = (id: string, name: string, email: string | null, primary: boolean, expiresAt: string | null = '2027-02-01T00:00:00Z'): DealApplicant => ({ applicantId: id, name, firstName: name.split(' ')[0], primary, email, badEmail: null, lastEmailedAt: null, link: { factFindId: FIND, applicantId: id, expiresAt } });
const joint = (two: Partial<DealApplicant> = {}): EmailContext => ({ leadId: LEAD, factFindId: FIND, clientEmail: 'applicant1@example.com', clientFirstName: 'Testone', link: { factFindId: FIND, applicantId: ONE, expiresAt: '2027-02-01T00:00:00Z' }, recipients: [person(ONE, 'Testone Dummy', 'applicant1@example.com', true), { ...person(TWO, 'Testtwo Dummy', 'applicant2@example.com', false), ...two }] });
/** Sign-in, database and email service all faked. The service remembers keys, as the real one does: a repeated key is one email. */
function world(options: { caller?: Caller; context?: EmailContext; answer?: (email: Outgoing) => SendOutcome | undefined } = {}) {
  const calls: Outgoing[] = []; const delivered = new Map<string, Outgoing>(); const records: EmailRecord[] = []; const dropped: string[] = []; const minted: { applicantId: string; expiresAt: string | null }[] = [];
  const deps: Deps = {
    caller: async () => options.caller ?? broker, context: async () => options.context ?? joint(),
    mintLink: async (link, attempt) => { minted.push({ applicantId: link.applicantId, expiresAt: link.expiresAt }); return { id: `link-${link.applicantId}`, url: `https://connect.example/fact-find/${link.applicantId}-${attempt}`, created: true }; },
    dropLink: async id => { dropped.push(id); },
    send: async email => { calls.push(email); const refused = options.answer?.(email); if (refused) return refused; if (!delivered.has(email.idempotencyKey)) delivered.set(email.idempotencyKey, email); return { ok: true, id: `id-${email.idempotencyKey}` }; },
    record: async entry => { if (!records.some(row => row.resendId === entry.resendId)) records.push(entry); return true; },
  };
  return { deps, calls, delivered, records, dropped, minted };
}
const bodyFor = (name: string, items: string[]) => personalise(jointRequestBody('TEST Broker'), { firstName: name, items });
const message = (id: string) => id === ONE ? { applicant_id: ONE, to: 'applicant1@example.com', body: bodyFor('Testone', ['Medicare card']) } : { applicant_id: TWO, to: 'applicant2@example.com', body: bodyFor('Testtwo', ['Most recent payslip']) };
const send = (ids = [ONE, TWO], patch: Record<string, unknown> = {}) => ({ action: 'send', fact_find_id: FIND, kind: 'document_request', subject: 'Docs', attempt_id: ATTEMPT, recipients: ids.map(message), not_emailing: [ONE, TWO].filter(id => !ids.includes(id)), ...patch });

describe('joint document request', () => {
  it('emails both applicants separately, each with their own name, documents and link', async () => {
    const w = world(); const result = await handleConnectEmail(send(), w.deps);
    expect(result.body).toMatchObject({ ok: true, results: [{ applicant_id: ONE, status: 'sent' }, { applicant_id: TWO, status: 'sent' }] });
    const [one, two] = w.calls; expect(w.calls.map(email => email.to)).toEqual(['applicant1@example.com', 'applicant2@example.com']);
    expect(one.text).toContain('Hi Testone,'); expect(one.text).toContain('Medicare card'); expect(one.html).toContain(`/fact-find/${ONE}`);
    expect(two.text).toContain('Hi Testtwo,'); expect(two.text).toContain('Most recent payslip'); expect(two.html).toContain(`/fact-find/${TWO}`);
    for (const [email, other, item] of [[one, TWO, 'payslip'], [two, ONE, 'Medicare']] as const) { expect(email.html + email.text).not.toContain(other); expect(email.html + email.text).not.toContain(item); }
    expect(one.idempotencyKey).not.toBe(two.idempotencyKey);
    expect(w.records.map(row => [row.to, row.linkId, row.recipientName, row.offFile])).toEqual([['applicant1@example.com', `link-${ONE}`, 'Testone Dummy', false], ['applicant2@example.com', `link-${TWO}`, 'Testtwo Dummy', false]]);
    expect(JSON.stringify(result.body)).not.toContain('/fact-find/');
  });
  it('creates a link with the usual expiry for a co-applicant who has none', async () => {
    const w = world({ context: joint({ link: { factFindId: FIND, applicantId: TWO, expiresAt: null } }) });
    expect((await handleConnectEmail(send(), w.deps)).body.ok).toBe(true);
    expect(w.minted).toEqual([{ applicantId: ONE, expiresAt: '2027-02-01T00:00:00Z' }, { applicantId: TWO, expiresAt: null }]);
    expect(readFileSync('supabase/functions/send-connect-email/index.ts', 'utf8')).toContain('...(link.expiresAt ? { expires_at: link.expiresAt } : {})'); // otherwise the database's own 30 days
  });
  it('keeps the wording of a single request, changing only the name and the list', () => {
    const items = ['Medicare card', 'Most recent payslip'];
    expect(personalise(jointRequestBody('TEST Broker'), { firstName: 'Testtwo', items })).toBe(documentRequestBody({ firstName: 'Testtwo', items, brokerName: 'TEST Broker' }));
  });
  it('refuses, sending nothing, when someone is forgotten, unknown, unaddressed, changed or left without a link', async () => {
    for (const [body, context, words] of [
      [send([ONE], { not_emailing: [] }), joint(), /Testtwo Dummy would be left out/],
      [send(), joint({ email: null }), /Testtwo Dummy has no valid email/],
      [send(), joint({ email: 'new@example.com' }), /Testtwo Dummy has changed/],
      [send([ONE, TWO], { recipients: [message(ONE), { ...message(TWO), applicant_id: FIND }] }), joint(), /no longer on this deal/],
      [send([ONE, TWO], { recipients: [message(ONE), { ...message(TWO), body: 'Hello, no link' }] }), joint(), /own link/],
      [send([ONE, TWO], { recipients: [message(ONE), message(ONE)] }), joint(), /twice/],
      [{ action: 'send', fact_find_id: FIND, kind: 'document_request', to: 'applicant2@example.com', subject: 'Docs', body: SECURE_LINK, attempt_id: ATTEMPT }, joint(), /more than one applicant/],
    ] as [unknown, EmailContext, RegExp][]) { const w = world({ context }); const result = await handleConnectEmail(body, w.deps); expect(result.status, String(words)).toBeGreaterThanOrEqual(400); expect(String(result.body.error)).toMatch(words); expect(w.calls).toEqual([]); expect(w.minted).toEqual([]); }
  });
  it('never puts the main applicant’s link in an ordinary email addressed to the co-applicant', async () => {
    const w = world(); await handleConnectEmail({ action: 'send', fact_find_id: FIND, kind: 'general', to: 'Applicant2@example.com', subject: 'Hi', body: SECURE_LINK, attempt_id: ATTEMPT }, w.deps);
    expect(w.minted.map(link => link.applicantId)).toEqual([TWO]); expect(w.calls[0].html).not.toContain(ONE);
  });
  it('a single applicant still gets one email exactly as before', async () => {
    const context: EmailContext = { ...joint(), recipients: [joint().recipients![0]] }; const w = world({ context });
    const result = await handleConnectEmail({ action: 'send', fact_find_id: FIND, kind: 'document_request', to: 'applicant1@example.com', subject: 'Docs', body: `Hi\n${SECURE_LINK}`, attempt_id: ATTEMPT }, w.deps);
    expect(result.body).toMatchObject({ sent: true, link_included: true }); expect(w.calls).toHaveLength(1); expect(w.calls[0].idempotencyKey).toBe(`connect-email-${ATTEMPT}`);
  });
  it('one failure leaves the other sent and recorded, and a retry reaches only the one still waiting', async () => {
    let refuse = true; const w = world({ answer: email => email.to === 'applicant2@example.com' && refuse ? { ok: false, status: 422, detail: 'Rejected' } : undefined });
    const first = await handleConnectEmail(send(), w.deps);
    expect(first.body).toMatchObject({ ok: false, results: [{ name: 'Testone Dummy', status: 'sent', logged: true }, { name: 'Testtwo Dummy', status: 'failed' }] });
    expect(w.records.map(row => row.to)).toEqual(['applicant1@example.com']); expect(w.dropped).toEqual([`link-${TWO}`]);
    refuse = false; expect((await handleConnectEmail(send([TWO]), w.deps)).body.ok).toBe(true);
    expect(w.calls.filter(email => email.to === 'applicant1@example.com')).toHaveLength(1);
    // Even the whole send repeated is the same two emails and the same two records.
    await handleConnectEmail(send(), w.deps); expect(w.delivered.size).toBe(2); expect(w.records.map(row => row.to)).toEqual(['applicant1@example.com', 'applicant2@example.com']);
  });
  it('says so when no answer came back, and keeps the link for the retry', async () => {
    const w = world({ answer: email => email.to === 'applicant2@example.com' ? { ok: false, status: 0, detail: 'Timeout' } : undefined });
    expect((await handleConnectEmail(send(), w.deps)).body).toMatchObject({ results: [{ status: 'sent' }, { status: 'unknown' }] }); expect(w.dropped).toEqual([]);
  });
});

describe('the assistant account stays blocked', () => {
  it('on preparing and sending a joint request', async () => {
    for (const body of [send(), { action: 'prepare', fact_find_id: FIND }]) { const w = world({ caller: { ...broker, signInEmail: 'damian+onboarding@margin.com.au', roles: ['broker_staff', 'broker', 'super_admin'] } }); expect((await handleConnectEmail(body, w.deps)).status).toBe(403); expect(w.calls).toEqual([]); expect(w.minted).toEqual([]); }
  });
  it.each(['send-fact-find', 'send-mir-request'])('in %s before the request, preview included, is even read', name => {
    const source = readFileSync(`supabase/functions/${name}/index.ts`, 'utf8'); const guard = source.indexOf('if (isAssistantEmail(claimsData.claims.email)) return assistantRefusedResponse');
    expect(guard).toBeGreaterThan(0); expect(guard).toBeLessThan(source.indexOf('await req.json()'));
  });
});

describe('who is on the deal', () => {
  const lead = { first_name: 'Testone', last_name: 'Dummy', email: 'applicant1@example.com' };
  const people = [{ id: TWO, name: 'Testtwo Dummy', email: 'old@example.com', display_order: 1, source_applicant_id: 'd2' }, { id: ONE, name: 'Testone Dummy', email: '', display_order: 0 }];
  it('uses the deal’s email for the main applicant and the one staff keep for the co-applicant', () => {
    expect(factFindRecipients(lead, people, [{ id: 'd2', name: 'Testtwo Dummy', email: 'applicant2@example.com' }]).map(row => [row.firstName, row.email])).toEqual([['Testone', 'applicant1@example.com'], ['Testtwo', 'applicant2@example.com']]);
  });
  it('reports a missing or broken address instead of borrowing someone else’s', () => {
    expect(factFindRecipients(lead, [people[1], { ...people[0], email: 'applicant2@example' }])[1]).toMatchObject({ email: null, badEmail: 'applicant2@example' });
    expect(factFindRecipients(lead, [people[1], { ...people[0], email: '' }])[1]).toMatchObject({ email: null, badEmail: null });
  });
  it('names anyone on the deal who is missing from the fact find', () => {
    expect(notOnFactFind(lead, [people[1]], [{ id: 'd1', name: 'Testone Dummy', display_order: 0 }, { id: 'd2', name: 'Testtwo Dummy', display_order: 1 }], { name: 'Testthree Dummy' })).toEqual(['Testtwo Dummy', 'Testthree Dummy']);
    expect(notOnFactFind(lead, people, [{ id: 'd2', name: 'T. Dummy', display_order: 1 }], { name: 'Testtwo Dummy' })).toEqual([]);
  });
  it('a joint message must keep the link and the list, and needs somebody to send to', () => {
    const good = { subject: 'Docs', body: jointRequestBody('TEST'), people: [{ firstName: 'A', items: ['x'] }] };
    expect(jointProblems(good)).toEqual({}); expect(jointProblems({ ...good, people: [] }).to).toBeTruthy();
    expect(jointProblems({ ...good, body: 'Hi {{documents}}' }).body).toMatch(/upload link/); expect(jointProblems({ ...good, body: SECURE_LINK }).body).toMatch(/list of documents/);
  });
  it('deal and lender requests resolve the applicant on the server, with their own scoped link and retry key', () => {
    const deal = [{ id: 'd1', name: 'Testone Dummy', email: null, display_order: 0 }, { id: 'd2', name: 'Testtwo Dummy', email: 'applicant2@example.com', display_order: 1 }, { id: 'd3', name: 'Testthree Dummy', email: 'bad', display_order: 2 }];
    expect(requestTarget(lead, deal, 'd1')).toMatchObject({ ok: true, email: 'applicant1@example.com' }); expect(requestTarget(lead, deal, 'd2', 'applicant2@example.com')).toMatchObject({ ok: true, name: 'Testtwo Dummy', applicantId: 'd2' });
    expect(requestTarget(lead, deal, 'd2', 'applicant1@example.com')).toMatchObject({ ok: false }); expect(requestTarget(lead, deal, 'd3')).toMatchObject({ ok: false, error: expect.stringContaining('Testthree Dummy') }); expect(requestTarget(lead, deal, 'other-deal')).toMatchObject({ ok: false });
    expect(applicantPortalUrl('https://x.example/', 'tok', 'd2')).toBe('https://x.example/client-portal/tok?view=documents&applicant=d2');
    expect(attemptKey('mir', ATTEMPT, 'd2')).not.toBe(attemptKey('mir', ATTEMPT, 'd1')); expect(attemptKey('deal', 'nope', 'd1')).toBeNull();
  });
});

describe('reminders', () => {
  const lead = { first_name: 'Testone', last_name: 'Dummy', email: 'applicant1@example.com' };
  const START = '2026-12-22T01:05:00.000Z'; const day = (n: number) => new Date(Date.parse(START) + n * 86_400_000);
  /** A joint file whose request went only to the main applicant, as every joint request did before this change. */
  const file = (received: { one?: boolean; two?: boolean; waiveTwo?: boolean } = {}): ChaseFind => ({ doc_purpose: 'buying', email_history: [{ at: START, kind: 'document_request', to: 'applicant1@example.com' }], fact_find_applicants: [
    { id: ONE, name: 'Testone Dummy', email: '', display_order: 0, doc_mode: 'manual', doc_request: { items: ['medicare'] }, document_requests: received.one ? [{ fact_find_item: 'medicare', status: 'uploaded', document_request_files: [{ id: 'f' }] }] : [] },
    { id: TWO, name: 'Testtwo Dummy', email: 'applicant2@example.com', display_order: 1, doc_mode: 'manual', doc_request: { items: ['medicare', 'payslip_recent'] }, doc_waived: received.waiveTwo ? { medicare: {}, payslip_recent: {} } : {}, document_requests: received.two ? ['medicare', 'payslip_recent'].map(item => ({ fact_find_item: item, status: 'uploaded', document_request_files: [{ id: item }] })) : [] },
  ] });
  function job(failFor?: string) {
    const rows: PastSend[] = []; const sent: { to: string; url: string; names: string[]; firstName: string }[] = []; const history: { to: string | null }[] = [{ to: 'earlier entry' }]; const errors: string[] = []; const dropped: string[] = [];
    const deps: ChaseDeps = { now: () => day(2), claim: async row => { rows.push({ lead_id: LEAD, recipient_email: row.email, recipient_name: row.name, day_offset: row.day }); return `claim-${rows.length}`; }, mintLink: async id => ({ id: `link-${id}`, url: `https://connect.example/${id}` }), dropLink: async id => { dropped.push(id); },
      send: async (who, url) => { if (who.to === failFor) return { ok: false, detail: 'Rejected' }; sent.push({ to: who.to!, url, names: who.names, firstName: who.firstName }); return { ok: true, id: 'r' }; }, finish: async (_id, result) => { if (result.error) errors.push(result.error); }, record: async entry => { history.push(entry); } };
    const run = async (find: ChaseFind, at = day(2)) => { const plan = chasePlan(find, at); const tally = { sent: 0, skipped: 0, errors: 0 }; if (chaseDue(plan)) await chaseFile({ leadId: LEAD, day: plan!.dayOffset, people: chaseRecipients(find, plan!, lead), past: [...rows] }, deps, tally); return tally; };
    return { run, sent, history, errors, dropped, rows };
  }
  it('go to each applicant who still owes something, with their own greeting, documents and link', async () => {
    const j = job(); await j.run(file());
    expect(j.sent.map(row => [row.to, row.firstName, row.url, row.names.length])).toEqual([['applicant1@example.com', 'Testone', `https://connect.example/${ONE}`, 1], ['applicant2@example.com', 'Testtwo', `https://connect.example/${TWO}`, 2]]);
    expect(j.history.map(entry => entry.to)).toEqual(['earlier entry', 'applicant1@example.com', 'applicant2@example.com']);
  });
  it('leave out an applicant whose own documents are all received or waived', async () => {
    const a = job(); await a.run(file({ one: true })); expect(a.sent.map(row => row.to)).toEqual(['applicant2@example.com']);
    const b = job(); await b.run(file({ two: true })); expect(b.sent.map(row => row.to)).toEqual(['applicant1@example.com']);
    const c = job(); await c.run(file({ waiveTwo: true })); expect(c.sent.map(row => row.to)).toEqual(['applicant1@example.com']);
    const d = job(); await d.run(file({ one: true, two: true })); expect(d.sent).toEqual([]);
  });
  it('keep the same days, never catch up, and never repeat a day', async () => {
    expect([...CHASE_DAYS]).toEqual([2, 4, 7, 11, 16, 22, 30]);
    const j = job(); for (let n = 0; n <= 31; n++) { await j.run(file(), day(n)); await j.run(file(), day(n)); }
    for (const to of ['applicant1@example.com', 'applicant2@example.com']) { expect(j.sent.filter(row => row.to === to)).toHaveLength(7); expect(j.rows.filter(row => row.recipient_email === to).map(row => row.day_offset)).toEqual([...CHASE_DAYS]); }
    const late = job(); await late.run(file(), day(10)); expect(late.sent).toEqual([]); await late.run(file(), day(11)); expect(late.sent).toHaveLength(2); // a chase already running: next day only, once each
  });
  it('one failed reminder neither stops nor repeats the other', async () => {
    const j = job('applicant1@example.com'); expect(await j.run(file())).toEqual({ sent: 1, skipped: 0, errors: 1 }); await j.run(file());
    expect(j.sent.map(row => row.to)).toEqual(['applicant2@example.com']); expect(j.errors).toEqual(['Rejected']); expect(j.dropped).toEqual([`link-${ONE}`]); expect(j.history).toHaveLength(2);
  });
  it('a couple sharing one address each get their own, and someone with no address is skipped, not passed on', async () => {
    const find = file(); find.fact_find_applicants![1].email = 'applicant1@example.com'; const j = job(); await j.run(find); await j.run(find); expect(j.sent.map(row => row.url)).toEqual([`https://connect.example/${ONE}`, `https://connect.example/${TWO}`]);
    const none = file(); none.fact_find_applicants![1].email = ''; const k = job(); expect(await k.run(none)).toEqual({ sent: 1, skipped: 1, errors: 0 }); expect(k.sent[0].names).toHaveLength(1);
  });
  it('the main applicant’s go to a corrected address, never to the co-applicant’s because theirs was the latest email', () => {
    const find = file(); find.email_history!.push({ at: '2026-12-23T00:00:00.000Z', kind: 'document_request', to: 'applicant2@example.com' });
    expect(chaseRecipients(find, chasePlan(find, day(2))!, lead)[0].to).toBe('applicant1@example.com');
    find.email_history!.push({ at: '2026-12-23T01:00:00.000Z', kind: 'document_request', to: 'corrected@example.com' }); expect(chaseRecipients(find, chasePlan(find, day(2))!, lead)[0].to).toBe('corrected@example.com');
  });
  it('for the deal’s own documents go to the applicant each document is for', () => {
    const deal = [{ id: 'd1', name: 'Testone Dummy', email: null, display_order: 0 }, { id: 'd2', name: 'Testtwo Dummy', email: 'applicant2@example.com', display_order: 1 }, { id: 'd3', name: 'Testthree Dummy', email: '', display_order: 2 }];
    const doc = (name: string, applicant_id: string | null) => ({ name, section: null, applicant_id });
    expect(dealReminders(lead, deal, [doc('A', null), doc('B', 'd2'), doc('C', 'd3')]).map(row => [row.applicantId, row.email, row.docs.map(d => d.name)])).toEqual([['d1', 'applicant1@example.com', ['A']], ['d2', 'applicant2@example.com', ['B']]]);
    expect(dealReminders(lead, deal, [doc('B', 'd2')]).map(row => row.applicantId)).toEqual(['d2']);
  });
  it('still respect closed, paused and unsubscribed files before anyone is emailed', () => {
    const source = readFileSync('supabase/functions/send-document-reminders/index.ts', 'utf8'); const stop = source.indexOf('if (!lead || reminderStopped(lead))');
    expect(stop).toBeGreaterThan(0); expect(stop).toBeLessThan(source.indexOf('await chaseFile(')); expect(source).toContain('unsubscribe-doc-reminders?token=');
  });
});
