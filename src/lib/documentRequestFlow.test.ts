// The one Request documents flow (Damian, 2 Jan 2027). Made-up people only; nothing is saved or sent.
import { describe, expect, it } from 'vitest';
import { handleConnectEmail, type Deps, type EmailContext } from '../../supabase/functions/send-connect-email/handler';
import { documentUpdates } from '../../supabase/functions/_shared/documentUpdates';
import { documentPeople } from './documentPeople';
import { NO_PICK, addExtra, applyChecklist, draftEmail, draftRequest, pickCount, requestChoices, standardKey, type Picks } from './documentRequestFlow';
import { sampleDealDocuments, sampleFactFinds } from './factFindSamples';

const find = () => sampleFactFinds().find(row => row.id === 'sample-11')!; const J = 'sample-a11'; const R = 'sample-a12'; const MAIN = 'main-deal-row';
const made = sampleDealDocuments('sample-lead-ob-11'); const deal = made.documents.map(doc => ({ ...doc, applicant_id: doc.applicant_id === 'contact-card-primary-applicant' ? MAIN : doc.applicant_id }));
const people = (from = find()) => documentPeople(from.fact_find_applicants, [{ id: MAIN, name: 'Jordan Joint (Sample)', display_order: 0 }, ...made.applicants]);
const docs = (owner: string) => deal.filter(doc => (owner === J ? MAIN : 'sample-deal-riley') === (doc.applicant_id ?? MAIN));
const choices = (owner: string) => requestChoices(find(), find().fact_find_applicants.find(row => row.id === owner), docs(owner)); const one = (owner: string, key: string) => choices(owner).find(choice => choice.key === key)!;
const draft = (picks: Picks, from = find()) => { let n = 0; return draftRequest({ find: from, people: people(from), picks, docs, newId: () => `id-${9 - n++}` }); };
const PAYG = [{ section: 'Identity', name: 'Passport (current) or Birth Certificate' }, { section: 'Income', name: 'Most recent payslip' }, { section: 'Income', name: '2026 income statement' }, { section: 'Bank Statements', name: '3 months — savings account (must be dated within 30 days)', description: 'Use https://bankstatements.com.au' }];

describe('what can be asked for', () => {
  it('shows what was already requested, from either list, and never offers it again', () => {
    expect(one(J, 'payslip_recent')).toMatchObject({ status: 'reupload', open: false }); expect(one(J, 'bank_statements')).toMatchObject({ status: 'not_uploaded', open: false }); expect(one(J, 'bank_statements').requestedAt).toBeTruthy();
    expect(choices(R).find(choice => choice.name === 'Gift letter')).toMatchObject({ status: 'not_uploaded', open: false, group: 'Other' }); expect(one(R, 'bank_savings')).toMatchObject({ status: null, open: true, group: 'Bank statements' }); expect(one(R, 'contract_of_sale').group).toBe('Property');
    expect(one(J, 'rates_notice')).toMatchObject({ status: 'awaiting_check', open: false }); // was shared, so not asked for twice
    expect(one(J, 'loan_statements').open).toBe(true); // “Car loan statement” is one loan, not all of them
    expect(pickCount(choices(J), { ...NO_PICK, items: ['payslip_recent', 'bank_savings'] })).toBe(1);
  });
  it('a typed document that is already requested is refused, and one that is a standard document ticks it', () => {
    expect(addExtra(NO_PICK, choices(R), undefined, { name: 'gift  LETTER', note: '' }).problem).toContain('already been requested'); expect(addExtra(NO_PICK, choices(R), undefined, { name: ' ', note: '' }).problem).toBe('Give the document a name.');
    expect(addExtra(NO_PICK, choices(R), undefined, { name: 'contract of sale', note: '' }).pick).toMatchObject({ items: ['contract_of_sale'], extras: [] });
  });
  it('a whole checklist ticks standard documents once, keeps its own wording for the rest, its year, and skips what was already requested', () => {
    const used = applyChecklist(PAYG, NO_PICK, choices(J), find().fact_find_applicants[0], () => 'custom_aaaaaa');
    expect(used).toMatchObject({ added: 3, already: 1, full: 0, pick: { items: ['income_statement', 'bank_savings'], years: { income_statement: '2026' }, extras: [{ name: 'Passport (current) or Birth Certificate', section: 'Identity' }] } });
    expect(applyChecklist(PAYG, used.pick, choices(J), find().fact_find_applicants[0]).added).toBe(0);
    expect(standardKey('Previous year tax return', choices(J))).toBe('tax_returns'); expect(standardKey("Driver's licence (back)", choices(J))).toBe('photo_id');
  });
});
describe('one review, one email per person', () => {
  const picks: Picks = { [J]: { items: ['bank_savings'], extras: [{ key: 'custom_giftgift', name: 'Gift letter', note: 'Signed by both parents', section: 'Additional' }], years: {} } };
  it('puts all of a person’s documents in one group on their one link, changing nothing that is saved', () => {
    const before = find(); const text = JSON.stringify(before); const made = draft(picks, before); expect(JSON.stringify(before)).toBe(text);
    expect(made.groups.map(group => [group.person.key, group.documents.map(doc => [doc.name, doc.status])])).toEqual([[J, [['Savings account statements — last 3 months', 'not_sent'], ['Gift letter', 'not_sent']]]]);
    expect(made.rows).toEqual([]);
    // Once saved, everything asked for before is still there.
    const saved = made.after!.fact_find_applicants[0].doc_request!; expect(saved.items).toEqual(expect.arrayContaining([...(before.fact_find_applicants[0].doc_request!.items ?? []), 'bank_savings', 'custom_giftgift']));
  });
  it('the reviewed email is word for word the one the send function accepts after the save, and only then', async () => {
    const made = draft(picks); const group = made.groups[0]; const sender = { from: 'x', replyTo: null, brokerName: 'TEST Broker' }; const shown = draftEmail(made, group, sender, { firstName: 'Jordan', email: 'jordan@example.com', badEmail: null }); const sent: string[] = [];
    expect(shown.body).toContain('• Savings account statements — last 3 months\n• Gift letter — Signed by both parents'); expect(shown.body.match(/\{\{(secure_link|upload_page)\}\}/g)).toEqual(['{{secure_link}}']); expect(shown.body).not.toContain('Please also upload'); // one upload button
    const FIND = '22222222-2222-4222-8222-222222222222';
    const world = (row: (typeof made.after & object)['fact_find_applicants'][number]) => ({ caller: async () => ({ id: 'u', signInEmail: 'b@example.com', email: 'b@example.com', name: 'TEST Broker', roles: ['broker'] }), mintLink: async () => ({ id: 'l', url: 'https://x.example/l', created: true }), dropLink: async () => undefined, uploadPage: async () => 'https://x.example/u', record: async () => true, send: async email => { sent.push(email.to); return { ok: true, id: '1' }; },
      context: async () => ({ leadId: FIND, factFindId: FIND, clientEmail: null, clientFirstName: null, link: null, recipients: [{ applicantId: J, name: 'Jordan', firstName: 'Jordan', primary: true, email: 'jordan@example.com', badEmail: null, lastEmailedAt: null, link: { factFindId: FIND, applicantId: J, expiresAt: null }, updates: documentUpdates(row, 'buying'), dealDocuments: made.rows.map(doc => ({ ...doc, status: 'pending' })) }] }) as EmailContext }) as Deps;
    const ask = { action: 'update_send', fact_find_id: FIND, applicant_id: J, to: shown.to, body: shown.body, attempt_id: '66666666-6666-4666-8666-666666666666', items: group.documents.filter(doc => doc.source === 'fact_find').map(doc => doc.id), deal_documents: made.rows.map(row => row.id) };
    expect((await handleConnectEmail(ask, world(find().fact_find_applicants[0]))).status).toBe(409); expect(sent).toEqual([]);
    expect((await handleConnectEmail(ask, world(made.after!.fact_find_applicants[0]))).body).toMatchObject({ sent: true }); expect(sent).toEqual(['jordan@example.com']);
  });
  it('two people get two groups, photo ID is one document, and new rows go in the order they are emailed', () => {
    const fresh = sampleFactFinds()[0]; const id = fresh.fact_find_applicants[0].id; const made = draftRequest({ find: fresh, people: documentPeople(fresh.fact_find_applicants, [{ id: 'd1', name: fresh.fact_find_applicants[0].name, display_order: 0 }, { id: 'd2', name: 'Pat Dummy', display_order: 1 }]), docs: () => [], picks: { [id]: { items: ['photo_id'], extras: [], years: {} }, d2: { items: ['medicare', 'tax_returns'], extras: [], years: { tax_returns: '2026' } } }, newId: (() => { let n = 9; return () => `id-${n--}`; })() });
    expect(made.groups.map(group => group.documents.map(doc => doc.name))).toEqual([['Photo ID — driver licence (front and back) or passport'], ['Medicare card', '2026 tax returns — last 2 years']]); expect(made.rows.map(row => [row.id, row.applicant_id, row.name])).toEqual([['id-8', 'd2', 'Medicare card'], ['id-9', 'd2', '2026 tax returns — last 2 years']]);
  });
});
