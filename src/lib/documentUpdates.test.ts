// @vitest-environment node
// Per-applicant document updates (Damian, 2 Jan 2027): one email per applicant per review, only their own items. Dummy people; every send is a fake.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { carriedEntries, documentUpdates, emailedToday, updatesSummary, type UpdatePerson } from '../../supabase/functions/_shared/documentUpdates';
import { CHASE_DAYS, chasePlan, chaseRecipients, type ChaseFind } from '../../supabase/functions/_shared/factFindChase';
import { handleConnectEmail, type Deps, type EmailContext, type EmailRecord, type Outgoing, type SendOutcome } from '../../supabase/functions/send-connect-email/handler';
import { notEmailedToday } from '../../supabase/functions/send-document-reminders/chase';
import { applyDocReview } from './brokerDocuments';
import { requestEmail } from './factFindRequest';
import { dealDocuments } from './dealProgress';
import type { FactFindRow } from './factFindBroker';

const LEAD = '11111111-1111-4111-8111-111111111111'; const FIND = '22222222-2222-4222-8222-222222222222'; const ONE = '44444444-4444-4444-8444-444444444441'; const TWO = '44444444-4444-4444-8444-444444444442';
const CAR = '55555555-5555-4555-8555-555555555551'; const ATTEMPT = '66666666-6666-4666-8666-666666666666';
const AT = '2027-01-02T01:00:00Z';
const row = (item: string, status: string, reason?: string) => ({ fact_find_item: item, status, rejection_reason: reason ?? null, document_request_files: [{ id: `f-${item}` }] });
/** Three declines, one new document, one checked, one awaiting a check, one waived. */
const sam = (): UpdatePerson => ({ signed_at: AT, doc_mode: 'manual', answers: {}, doc_request: { items: ['medicare', 'payslip_recent', 'payslip_previous', 'bank_statements', 'bank_savings', 'tax_returns', 'rates_notice', 'custom_giftletter'], custom: [{ key: 'custom_giftletter', name: 'Gift letter', section: 'Income', note: 'Signed by your parents' }] }, doc_waived: { rates_notice: {} },
  doc_updates: { payslip_recent: { at: AT, reupload: true }, bank_savings: { at: AT, reupload: true }, tax_returns: { at: AT, reupload: true }, custom_giftletter: { at: AT } },
  document_requests: [row('medicare', 'approved'), row('payslip_previous', 'uploaded'), row('payslip_recent', 'rejected', 'Page 2 is\nmissing'), row('bank_savings', 'rejected', 'Wrong {{secure_link}} account'), row('tax_returns', 'rejected', 'Only one year')] });

describe('what one applicant is told', () => {
  it('lists only outstanding, new and declined items, with the reason, and never what is received, checked or waived', () => {
    const updates = documentUpdates(sam(), 'buying');
    expect(updates.lines.map(line => line.label)).toEqual(['Most recent payslip — needs re-upload: Page 2 is missing', 'Gift letter (Income) — Signed by your parents', 'Everyday account statements — last 3 months', 'Savings account statements — last 3 months — needs re-upload: Wrong secure_link account', 'Tax returns — last 2 years — needs re-upload: Only one year']);
    expect(updatesSummary(updates)).toBe('3 rejected, 1 new document — not sent yet');
  });
  it('a declined item nobody asked for again is held back; one already emailed is still listed but no longer pending', () => {
    const person = sam(); person.doc_updates = { tax_returns: { at: AT, sent_at: AT, reupload: true } }; const updates = documentUpdates(person, 'buying');
    expect(updates.held.map(item => item.key)).toEqual(['payslip_recent', 'bank_savings']); expect(updates.lines.map(line => line.key)).toEqual(['custom_giftletter', 'bank_statements', 'tax_returns']); expect(updatesSummary(updates)).toBe('');
  });
  it('asks for photo ID once, or names the one side still missing', () => {
    const licence = { signed_at: AT, doc_mode: 'manual', doc_id_type: 'licence', doc_request: { items: ['photo_id'] }, doc_updates: { photo_id: { at: AT } } };
    expect(documentUpdates(licence).lines.map(line => line.label)).toEqual(['Photo ID — driver licence (front and back) or passport']); expect(documentUpdates(licence).added).toBe(1);
    expect(documentUpdates({ ...licence, document_requests: [row('licence_front', 'uploaded')] }).lines.map(line => line.label)).toEqual(['Driver licence — back']);
  });
  it('the joint request email leaves out received and checked items too', () => {
    const find = { doc_purpose: 'buying', fact_find_applicants: [{ id: ONE, name: 'Sam Dummy', display_order: 0, ...sam() }] } as unknown as FactFindRow;
    expect(requestEmail(find).documents[0].labels.join()).not.toMatch(/Medicare|Previous payslip|rates notice/);
  });
  it('a document added while the email was open stays pending', () => {
    const updates = documentUpdates(sam(), 'buying'); expect(Object.keys(carriedEntries(updates, 'Hi Sam\n• Most recent payslip'))).toEqual(['payslip_recent']);
  });
});

function world(answer?: () => SendOutcome | undefined, signInEmail = 'broker@example.com') {
  const people: Record<string, UpdatePerson> = { [ONE]: { signed_at: AT, doc_mode: 'manual', doc_request: { items: ['medicare', 'contract_of_sale'] }, doc_updates: { contract_of_sale: { at: AT } }, document_requests: [row('medicare', 'rejected', 'Blurry')] }, [TWO]: sam() };
  const sent = new Map<string, Outgoing>(); const records: EmailRecord[] = []; const dropped: string[] = []; const pages: unknown[] = [];
  const person = (id: string, name: string, email: string, primary: boolean) => ({ applicantId: id, name, firstName: name.split(' ')[0], primary, email, badEmail: null, lastEmailedAt: null, link: { factFindId: FIND, applicantId: id, expiresAt: null }, updates: documentUpdates(people[id], 'buying'), updatesAskingDeclined: documentUpdates(people[id], 'buying', true), ...(id === TWO ? { dealApplicantId: 'deal-sam', dealDocuments: [{ id: CAR, name: 'Car loan statement', status: 'rejected', rejection_reason: 'Too old', applicant_id: 'deal-sam' }] } : {}) });
  const deps: Deps = {
    caller: async () => ({ id: 'u', signInEmail, email: 'broker@example.com', name: 'TEST Broker', roles: ['broker_staff'] }),
    context: async (): Promise<EmailContext> => ({ leadId: LEAD, factFindId: FIND, clientEmail: 'alex@example.com', clientFirstName: 'Alex', link: null, recipients: [person(ONE, 'Alex Dummy', 'alex@example.com', true), person(TWO, 'Sam Dummy', 'sam@example.com', false)] }),
    mintLink: async (link, attempt) => ({ id: `link-${link.applicantId}`, url: `https://x.example/fact-find/${link.applicantId}-${attempt}`, created: true }), dropLink: async id => { dropped.push(id); }, uploadPage: async (_, who) => { pages.push(who); return `https://x.example/upload/${who}`; },
    send: async email => { const refused = answer?.(); if (refused) return refused; if (!sent.has(email.idempotencyKey)) sent.set(email.idempotencyKey, email); return { ok: true, id: email.idempotencyKey }; },
    markSent: async (id, entries) => { const updates = people[id].doc_updates as Record<string, { at: string; sent_at?: string }>; for (const key of Object.keys(entries)) updates[key] = { ...updates[key], sent_at: AT }; },
    record: async entry => { records.push(entry); return true; },
  };
  const call = (action: string, extra: Record<string, unknown> = {}) => handleConnectEmail({ action, fact_find_id: FIND, applicant_id: TWO, ...extra }, deps);
  return { call, people, sent, records, dropped, pages, deps };
}
describe('Send updates to one applicant', () => {
  it('“Request selected” is one email with exactly the ticked documents from both lists, and nothing is saved or sent before it is confirmed', async () => {
    const w = world(); const ask = { applicant_id: TWO, items: ['tax_returns'], deal_documents: [CAR] }; const before = JSON.stringify(w.people[TWO].doc_updates);
    const preview = (await w.call('update_preview', ask)).body; const bullets = (body: unknown) => String(body).split('\n').filter(line => line.startsWith('• '));
    expect(bullets(preview.body)).toEqual(['• Tax returns — last 2 years — needs re-upload: Only one year', '• Car loan statement — needs re-upload: Too old']); expect(w.sent.size).toBe(0); expect(w.pages).toEqual([]); expect(JSON.stringify(w.people[TWO].doc_updates)).toBe(before);
    const send = () => w.call('update_send', { ...ask, to: preview.to, body: preview.body, attempt_id: ATTEMPT }); expect((await send()).body).toMatchObject({ sent: true }); await send();
    const emails = [...w.sent.values()]; expect(emails.map(email => email.to)).toEqual(['sam@example.com']); expect(emails[0].html).toContain('https://x.example/upload/deal-sam'); expect(emails[0].html).toContain(`/fact-find/${TWO}-`); expect(emails[0].html + emails[0].text).not.toMatch(/\{\{|Page 2|Gift letter/);
    const saved = w.people[TWO].doc_updates as Record<string, { sent_at?: string }>; expect(saved.tax_returns.sent_at).toBe(AT); expect(saved.payslip_recent.sent_at).toBeUndefined();
  });
  it('a selection of a rejected document sends only once it has been asked for, and never carries someone else’s or a settled document', async () => {
    const w = world(); const ask = { applicant_id: ONE, items: ['medicare'], deal_documents: [] }; const preview = (await w.call('update_preview', ask)).body; expect(preview.body).toContain('needs re-upload: Blurry'); expect(preview.body).not.toContain('Contract of sale');
    const send = () => w.call('update_send', { ...ask, to: preview.to, body: preview.body, attempt_id: ATTEMPT }); expect((await send()).status).toBe(409);
    (w.people[ONE].doc_updates as Record<string, unknown>).medicare = { at: AT, reupload: true }; expect((await send()).status).toBe(200); expect([...w.sent.values()].map(email => email.to)).toEqual(['alex@example.com']);
    expect((await w.call('update_preview', { ...ask, deal_documents: [CAR] })).status).toBe(409); expect((await w.call('update_preview', { ...ask, applicant_id: TWO })).status).toBe(409); expect((await w.call('update_preview', { ...ask, items: [] })).status).toBe(400);
  });
  it('three declines and one extra document are one email, to that applicant only, and then nothing is pending', async () => {
    const w = world(); const preview = (await w.call('update_preview')).body; expect(w.sent.size).toBe(0);
    expect(preview).toMatchObject({ name: 'Sam Dummy', to: 'sam@example.com', subject: 'Documents needed for your application — Margin Connect' });
    expect((await w.call('update_send', { to: preview.to, body: preview.body })).body).toMatchObject({ sent: true, logged: true });
    const emails = [...w.sent.values()]; expect(emails.map(email => email.to)).toEqual(['sam@example.com']);
    expect(emails[0].text).toMatch(/^Hi Sam,\n\nTo keep your application moving, could you please upload the following documents:\n\n• /); expect(emails[0].text).toContain('needs re-upload: Page 2 is missing'); expect(emails[0].text).toContain('If you have any questions, just reply to this email.');
    expect(emails[0].html).toContain(`/fact-find/${TWO}-`); expect(emails[0].html + emails[0].text).not.toMatch(new RegExp(`${ONE}|Contract of sale|Blurry|Medicare`));
    expect(w.records.map(entry => [entry.to, entry.recipientName])).toEqual([['sam@example.com', 'Sam Dummy']]);
    expect((await w.call('update_send', { to: preview.to, body: preview.body })).status).toBe(409); expect(w.sent.size).toBe(1);
    expect((w.people[ONE].doc_updates as Record<string, { sent_at?: string }>).contract_of_sale.sent_at).toBeUndefined();
  });
  it('is refused, sending nothing, when the list or address is no longer what was shown', async () => {
    const w = world(); const preview = (await w.call('update_preview')).body; (w.people[TWO].doc_updates as Record<string, unknown>).contract_of_sale = { at: AT }; w.people[TWO].doc_request!.items!.push('contract_of_sale');
    expect((await w.call('update_send', { to: preview.to, body: preview.body })).body).toMatchObject({ sent: false, changed: true }); expect((await w.call('update_send', { to: 'alex@example.com', body: preview.body })).status).toBe(409);
    expect((await w.call('update_preview', { applicant_id: LEAD })).status).toBe(400); expect(w.sent.size).toBe(0);
  });
  it('two people confirming the same updates still make one email', async () => {
    const w = world(); w.deps.markSent = async () => { throw new Error('offline'); }; const preview = (await w.call('update_preview')).body; const send = () => w.call('update_send', { to: preview.to, body: preview.body });
    expect((await send()).body).toMatchObject({ sent: true, logged: false }); await send(); expect(w.sent.size).toBe(1);
  });
  it('a refused send keeps everything pending and leaves no spare link', async () => {
    const w = world(() => ({ ok: false, status: 422, detail: 'Rejected' })); const preview = (await w.call('update_preview')).body;
    expect((await w.call('update_send', { to: preview.to, body: preview.body })).body.sent).toBe(false); expect(w.dropped).toEqual([`link-${TWO}`]); expect(w.records).toEqual([]); expect(documentUpdates(w.people[TWO], 'buying').declined).toBe(3);
  });
  it('the assistant account gets 403 on both steps', async () => {
    const w = world(undefined, 'damian+onboarding@margin.com.au'); for (const action of ['update_preview', 'update_send']) expect((await w.call(action, { to: 'sam@example.com', body: 'x' })).status).toBe(403); expect(w.sent.size).toBe(0);
    const sql = readFileSync('drizzle/migrations/0065_applicant_pending_document_updates.sql', 'utf8'); expect(sql).toContain('OR public.is_onboarding_assistant(_uid) THEN RAISE EXCEPTION');
  });
});

describe('one email a day', () => {
  const lead = { first_name: 'Alex', last_name: 'Dummy', email: 'alex@example.com' };
  const find = (extra: { at: string; to: string; link_id?: string }[] = []): ChaseFind => ({ doc_purpose: 'buying', email_history: [{ at: '2026-12-31T00:30:00Z', kind: 'document_request', to: 'alex@example.com', link_id: 'l1' }, ...extra.map(entry => ({ kind: 'document_request', ...entry }))], fact_find_applicants: [ONE, TWO].map((id, i) => ({ id, name: i ? 'Sam Dummy' : 'Alex Dummy', email: i ? 'sam@example.com' : '', display_order: i, doc_mode: 'manual', doc_request: { items: ['medicare'] }, fact_find_links: [{ id: `l${i + 1}` }] })) });
  const due = (data: ChaseFind, now: string) => { const at = new Date(now); return notEmailedToday(data, chaseRecipients(data, chasePlan(data, at)!, lead), at).map(person => person.name); };
  it('an update email today skips that applicant’s reminder today and nobody else’s', () => {
    expect(due(find(), '2027-01-02T01:00:00Z')).toEqual(['Alex Dummy', 'Sam Dummy']);
    expect(due(find([{ at: '2027-01-01T22:00:00Z', to: 'sam@example.com', link_id: 'l2' }]), '2027-01-02T01:00:00Z')).toEqual(['Alex Dummy']);
  });
  it('goes by the Melbourne day, and the next scheduled day is unaffected', () => {
    // 11:30 pm on 1 Jan in Melbourne is still yesterday; 12:30 am on 2 Jan is today.
    expect(due(find([{ at: '2027-01-01T12:30:00Z', to: 'sam@example.com', link_id: 'l2' }]), '2027-01-02T01:00:00Z')).toHaveLength(2); expect(due(find([{ at: '2027-01-01T13:30:00Z', to: 'sam@example.com', link_id: 'l2' }]), '2027-01-02T01:00:00Z')).toEqual(['Alex Dummy']);
    expect(due(find([{ at: '2027-01-02T00:00:00Z', to: 'sam@example.com', link_id: 'l2' }]), '2027-01-04T01:00:00Z')).toHaveLength(2); expect([...CHASE_DAYS]).toEqual([2, 4, 7, 11, 16, 22, 30]);
  });
  it('tells a couple sharing one address apart by whose link the email carried', () => {
    const data = find([{ at: '2027-01-02T00:00:00Z', to: 'alex@example.com', link_id: 'l2' }]); const now = new Date('2027-01-02T01:00:00Z');
    expect(emailedToday(data, { applicantId: TWO, to: 'alex@example.com' }, now)).toBe(true); expect(emailedToday(data, { applicantId: ONE, to: 'alex@example.com' }, now)).toBe(false);
  });
  it('the job checks both document lists before sending, still behind the schedule’s secret', () => {
    const source = readFileSync('supabase/functions/send-document-reminders/index.ts', 'utf8'); expect(source).toContain('notEmailedToday(find, owing, now)'); expect(source.indexOf('!emailedToday(find')).toBeGreaterThan(source.indexOf('authenticateCronRequest(req)')); expect(source.indexOf('!emailedToday(find')).toBeLessThan(source.indexOf('of dealReminders('));
  });
});

it('documents are complete only when every one is Checked OK, whatever is pending or sent', () => {
  let find = { doc_purpose: 'buying', fact_find_applicants: [{ id: ONE, name: 'Sam', display_order: 0, signed_at: AT, doc_mode: 'manual', doc_request: { items: ['medicare', 'payslip_recent'] }, document_requests: [row('medicare', 'approved'), row('payslip_recent', 'uploaded')] }] } as unknown as FactFindRow;
  const percent = () => dealDocuments(find).percent; expect(percent()).toBeLessThan(100);
  find = applyDocReview(find, ONE, { key: 'payslip_recent' } as never, 'checked'); expect(percent()).toBe(100);
});
