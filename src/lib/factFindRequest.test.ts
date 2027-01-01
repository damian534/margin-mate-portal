// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PHOTO_ID, REQUEST_KEYS, REQUEST_SECTIONS, documentProgress, groupedChecklist, awaitingRequest, checklistFor, dealChecklistKeys, documentCatalogue, documentChecklist, isBankStatementItem } from '../../supabase/functions/_shared/factFindDocuments';
import { applicantDocuments, auditTrail, awaitingReview, dealFactFindState, stateText, derivedStage, groupByStage, journeyStage, type FactFindApplicantRow, type FactFindRow } from './factFindBroker';
import { addExtraDocument, applyRequest, basicPreset, fullPreset, lockedKeys, normalise, requestEmail, requestMessage, requestOptions, requestStatus, requestable, sampleDemoRequest, startingSelection } from './factFindRequest';
import { dealDocuments, documentsLabel } from './dealProgress';
import { sampleFactFinds } from './factFindSamples';

const wage = { jobs: [{ type: 'full_time' }] } as never;
const soleTrader = { jobs: [{ type: 'self_employed', structure: 'sole_trader', bas_registered: 'yes' }] } as never;
const company = { jobs: [{ type: 'self_employed', structure: 'company_trust', bas_registered: 'no' }] } as never;
const consent = [{ typed_name: 'Alex Pilot (Dummy)', accepted_at: '2026-12-14T01:00:00Z', ip: null, privacy_version: 'v2', privacy_text: '', user_agent: '' }];
const person = (patch: Partial<FactFindApplicantRow> = {}): FactFindApplicantRow => ({ id: 'a1', name: 'Alex Pilot (Dummy)', display_order: 0, current_step: 6, revision: 1, answers: wage, signed_at: '2026-12-14T02:00:00Z', signature_name: 'Alex Pilot (Dummy)', declaration_text: null, signature_ip: null, doc_id_type: 'passport', doc_mode: 'manual', fact_find_consents: consent, fact_find_links: [], document_requests: [], ...patch });
const find = (people: FactFindApplicantRow[], patch: Partial<FactFindRow> = {}): FactFindRow => ({ id: 'f1', deal_id: 'd1', status: '', progress_pct: 0, created_at: '2026-12-14T00:00:00Z', doc_purpose: 'buying', fact_find_applicants: people, ...patch });
const file = (item: string, status = 'uploaded') => ({ id: `r-${item}`, name: item, fact_find_item: item, status, document_request_files: [{ id: `f-${item}`, file_name: `${item}.pdf`, uploaded_at: '2026-12-14T03:00:00Z' }] });
const keys = (applicant: FactFindApplicantRow, purpose = 'buying') => (applicantDocuments(applicant, purpose)?.lines ?? []).map(line => line.item.key);
/** As the database trigger leaves a fact find at signing. */
const atSigning = { stage: 'fact_find_completed', stage_basis: 'documents_requested', stage_history: [{ at: '2026-12-14T02:00:00Z', auto: true, reason: 'signed', from: 'pending_fact_find', to: 'fact_find_completed' }] };
const BASIC = { a1: { items: [PHOTO_ID, 'medicare', 'payslip_recent', 'payslip_previous', 'bank_statements'], custom: [] } };

describe('signing under the manual flow', () => {
  it('lands at Fact find completed, awaiting review, with no checklist requested', () => {
    const signed = find([person()]);
    expect(derivedStage(signed)).toBe('fact_find_completed'); expect(journeyStage({ ...signed, ...atSigning })).toBe('fact_find_completed'); expect(awaitingReview(signed)).toBe(true);
    // Nothing is asked of the client — not even ID — until a broker requests documents after the review.
    expect(keys(person())).toEqual([]);
    expect(dealFactFindState(signed).detail).toBe('awaiting review'); expect(dealFactFindState(signed).label).toBe('Fact find completed'); expect(stateText(dealFactFindState(signed))).toBe('Fact find completed — awaiting review');
  });
  it('stays there even when the ID step is finished: nothing is complete until a broker has requested documents', () => expect(derivedStage(find([person({ document_requests: [file('passport'), file('medicare')] })]))).toBe('fact_find_completed'));
  it('is still Pending fact find while a co-applicant has not signed', () => expect(derivedStage(find([person(), person({ id: 'a2', display_order: 1, signed_at: null, doc_mode: null })]))).toBe('pending_fact_find'));
  it('the client is told the fact find is complete and is asked for nothing until a request', () => {
    expect(awaitingRequest({ mode: 'manual', request: null })).toBe(true);
    expect(checklistFor({ purpose: 'buying', idType: null, answers: wage, mode: 'manual', request: null })!.map(item => item.key)).toEqual([]);
    expect(awaitingRequest({ mode: 'manual', request: { items: [] } })).toBe(false);
  });
  it('records signed before the manual flow keep their automatic checklist and stage', () => {
    const legacy = person({ doc_mode: null });
    expect(keys(legacy)).toEqual(documentChecklist('buying', 'passport', wage)!.map(item => item.key));
    expect(derivedStage(find([legacy]))).toBe('documents_requested'); expect(awaitingRequest({ mode: null, request: null })).toBe(false);
  });
  const sql = readFileSync('drizzle/migrations/0031_fact_find_manual_document_request.sql', 'utf8');
  const trigger = sql.slice(sql.indexOf('FUNCTION public.fact_find_auto_documents_requested'), sql.indexOf('-- 4.'));
  it('the database lands a signed fact find at Fact find completed and never moves the deal at signing', () => {
    expect(trigger).toMatch(/SET stage = 'fact_find_completed'/); expect(trigger).not.toMatch(/fact_find_deal_to_pending_documents/); expect(trigger).not.toMatch(/stage = 'documents_requested'/);
    expect(trigger).toMatch(/IF _find\.stage IN \('fact_find_completed', 'documents_requested', 'documents_complete'\) THEN RETURN NEW/); expect(trigger).toMatch(/EXCEPTION WHEN OTHERS THEN/);
  });
  it('leaves records on the automatic checklist untouched, and writes to no existing row', () => { expect(trigger).toMatch(/IF NEW\.doc_mode IS DISTINCT FROM 'manual' THEN RETURN NEW/); expect(sql).not.toMatch(/^\s*UPDATE public\.fact_find(s|_applicants)\b(?![\s\S]*?WHERE id = )/m); });
});

describe('what a broker can request', () => {
  it('offers the existing document templates, with one tick for the photo ID', () => {
    const options = requestOptions(person(), 'buying');
    expect(options.map(option => option.key)).toEqual([...REQUEST_KEYS]); expect(options.filter(option => option.key === PHOTO_ID)).toHaveLength(1);
    expect(options.filter(option => option.bank).map(option => option.key)).toEqual(['bank_statements', 'bank_savings', 'business_bank', 'loan_statements']);
  });
  it('the database accepts exactly the same template keys', () => {
    const sql = readFileSync('drizzle/migrations/0031_fact_find_manual_document_request.sql', 'utf8');
    const labels = JSON.parse(sql.match(/_items jsonb := '(\{[^']+\})'::jsonb/)![1]) as Record<string, string>;
    expect(Object.keys(labels).sort()).toEqual([...REQUEST_KEYS].sort());
  });
  it('company or trust applicants are not offered a separate Notice of Assessment item (their tax returns item includes it)', () => expect(requestOptions(person({ answers: company }), 'buying').map(option => option.key)).not.toContain('noa'));
  it('Basic is ID, the core income evidence and everyday statements, by how they earn', () => {
    expect(basicPreset(person())).toEqual([PHOTO_ID, 'medicare', 'payslip_recent', 'payslip_previous', 'bank_statements']);
    expect(basicPreset(person({ answers: soleTrader }))).toEqual([PHOTO_ID, 'medicare', 'tax_returns', 'noa', 'bank_statements']);
    expect(basicPreset(person({ answers: company }))).toEqual([PHOTO_ID, 'medicare', 'tax_returns', 'bank_statements']);
  });
  it('Full request is what the templates build from their answers and purpose', () => {
    expect(fullPreset(person(), 'buying')).toEqual([PHOTO_ID, 'medicare', 'payslip_recent', 'payslip_previous', 'income_statement', 'bank_statements', 'bank_savings', 'contract_of_sale']);
    expect(fullPreset(person({ answers: soleTrader }), 'refinancing')).toEqual([PHOTO_ID, 'medicare', 'bank_statements', 'bank_savings', 'tax_returns', 'noa', 'bas', 'business_bank', 'loan_statements']);
    expect(fullPreset(person(), null)).toContain('bank_savings');
  });
  it('a first request starts with just the ID ticked; reopening shows the saved request', () => {
    expect(startingSelection(person(), 'buying').items).toEqual([PHOTO_ID, 'medicare']);
    expect(startingSelection(person({ doc_request: { items: ['medicare', 'bas'] } }), 'buying').items).toEqual(['medicare', 'bas']);
  });
  it('a record still on the automatic checklist opens with exactly that checklist ticked', () => expect(startingSelection(person({ doc_mode: null }), 'buying').items).toEqual(fullPreset(person(), 'buying')));
  it('an applicant who has not completed their fact find can be asked too (21 Dec 2026)', () => { const pair = find([person(), person({ id: 'a2', name: 'Co', display_order: 1, signed_at: null })]); expect(requestable(pair).map(a => a.id)).toEqual(['a1', 'a2']); expect(requestStatus(pair.fact_find_applicants[1]).state).toBe('unsigned'); });
  it('unknown keys are dropped and an unticked extra item is not kept', () => expect(normalise(person(), { items: ['medicare', 'nonsense'], custom: [{ key: 'custom_abc123', name: 'Gift letter' }] }, 'buying')).toMatchObject({ items: ['medicare'], custom: [] }));
});

describe('confirming a request', () => {
  it('creates exactly the chosen items for the client and every broker view', () => {
    const { find: after, changed, first, stageMoved } = applyRequest({ ...find([person()]), ...atSigning }, BASIC, 'Damian Medici', '2026-12-14T04:00:00Z');
    expect([changed, first, stageMoved]).toEqual([true, true, true]);
    expect(keys(after.fact_find_applicants[0])).toEqual(['passport', 'medicare', 'payslip_recent', 'payslip_previous', 'bank_statements']);
    expect(documentsLabel(dealDocuments(after))).toBe('0 of 5 uploaded, 0 checked'); expect(dealChecklistKeys('buying', after.fact_find_applicants)[0]).toEqual(['passport', 'medicare', 'payslip_recent', 'payslip_previous', 'bank_statements']);
  });
  it('moves the stage to Documents requested and records who asked for what', () => {
    const { find: after } = applyRequest({ ...find([person()]), ...atSigning }, BASIC, 'Damian Medici', '2026-12-14T04:00:00Z');
    expect(journeyStage(after)).toBe('documents_requested'); expect(after.stage_basis).toBe('documents_requested');
    expect(auditTrail(after).find(event => event.kind === 'request')?.text).toBe('Documents requested — added Photo ID — driver licence (front and back) or passport, Medicare card, Most recent payslip, Previous payslip, Everyday account statements — last 3 months — by Damian Medici · stage: Fact find completed — awaiting review → Documents requested');
  });
  it('then reaches Documents complete by itself once every requested item is Checked OK, not when it is only in', () => {
    const { find: after } = applyRequest({ ...find([person()]), ...atSigning }, BASIC, 'x');
    const arrived = (status: string) => ({ ...after, fact_find_applicants: [{ ...after.fact_find_applicants[0], document_requests: BASIC.a1.items.map(key => file(key === PHOTO_ID ? 'passport' : key, status)) }] });
    expect(journeyStage(arrived('uploaded'))).toBe('documents_requested'); expect(journeyStage(arrived('approved'))).toBe('documents_complete');
  });
  it('confirming the same request again changes nothing and records nothing', () => {
    const once = applyRequest(find([person()]), BASIC, 'x').find; const twice = applyRequest(once, BASIC, 'x');
    expect(twice.changed).toBe(false); expect(twice.find).toBe(once); expect(once.request_history).toHaveLength(1);
  });
  it('a change adds and removes outstanding items and is recorded as a change', () => {
    const once = applyRequest(find([person()]), BASIC, 'x').find;
    const next = applyRequest(once, { a1: { items: [PHOTO_ID, 'medicare', 'payslip_recent', 'income_statement', 'custom_gift01'], custom: [{ key: 'custom_gift01', name: 'Gift letter' }] } }, 'Damian Medici');
    expect(keys(next.find.fact_find_applicants[0])).toEqual(['passport', 'medicare', 'payslip_recent', 'income_statement', 'custom_gift01']);
    expect(next.first).toBe(false); expect(next.stageMoved).toBe(false);
    expect(next.find.request_history!.at(-1)).toMatchObject({ first: false, applicants: [{ applicant: 'Alex Pilot (Dummy)', added: ['2025 income statement', 'Gift letter'], removed: ['Previous payslip', 'Everyday account statements — last 3 months'] }] });
  });
  it('an item that already holds a file or an approval is kept even when unticked', () => {
    const once = applyRequest(find([person()]), BASIC, 'x').find;
    const withFiles = { ...once, fact_find_applicants: [{ ...once.fact_find_applicants[0], document_requests: [file('payslip_recent', 'approved'), file('passport')] }] };
    expect(lockedKeys(withFiles.fact_find_applicants[0]).sort()).toEqual(['payslip_recent', PHOTO_ID].sort());
    expect(requestOptions(withFiles.fact_find_applicants[0], 'buying').filter(option => option.locked).map(option => option.key)).toEqual([PHOTO_ID, 'payslip_recent']);
    const next = applyRequest(withFiles, { a1: { items: ['medicare'], custom: [] } }, 'x');
    expect(keys(next.find.fact_find_applicants[0])).toEqual(['passport', 'medicare', 'payslip_recent']);
    expect(next.find.request_history!.at(-1)!.applicants![0].removed).toEqual(['Previous payslip', 'Everyday account statements — last 3 months']);
    expect(applicantDocuments(next.find.fact_find_applicants[0], 'buying')!.lines.find(line => line.item.key === 'payslip_recent')!.state).toBe('checked');
  });
  it('a file is never hidden even if the saved request does not name its item', () => expect(checklistFor({ purpose: 'buying', idType: 'passport', answers: wage, mode: 'manual', request: { items: ['medicare'] }, uploads: [{ item: 'bas', status: 'uploaded', files: [{ id: 'x' }] }] })!.map(item => item.key)).toEqual(['medicare', 'bas']));
  it('each applicant has their own request', () => {
    const pair = find([person(), person({ id: 'a2', name: 'Gia (Dummy)', display_order: 1, answers: soleTrader, doc_id_type: 'licence' })]);
    const { find: after } = applyRequest(pair, { a1: BASIC.a1, a2: { items: basicPreset(pair.fact_find_applicants[1]), custom: [] } }, 'x');
    expect(keys(after.fact_find_applicants[1])).toEqual(['licence_front', 'licence_back', 'medicare', 'bank_statements', 'tax_returns', 'noa']);
    expect(after.request_history![0].applicants!.map(entry => entry.applicant)).toEqual(['Alex Pilot (Dummy)', 'Gia (Dummy)']);
  });
  it('asking for more after Documents complete brings the stage back to Documents requested; removing does not', () => {
    const done = { ...applyRequest(find([person()]), { a1: { items: ['medicare'], custom: [] } }, 'x').find, stage: 'documents_complete', stage_basis: 'documents_requested' };
    expect(applyRequest(done, { a1: { items: ['medicare', 'bas'], custom: [] } }, 'x').stageMoved).toBe(true);
    expect(applyRequest({ ...done, fact_find_applicants: [{ ...done.fact_find_applicants[0], doc_request: { items: ['medicare', 'bas'] } }] }, { a1: { items: ['medicare'], custom: [] } }, 'x').stageMoved).toBe(false);
  });
  it('bank statement items stay bank statement items, so the BankStatements button and Mark received still apply', () => {
    const { find: after } = applyRequest(find([person()]), BASIC, 'x');
    expect(applicantDocuments(after.fact_find_applicants[0], 'buying')!.lines.filter(line => isBankStatementItem(line.item)).map(line => line.item.key)).toEqual(['bank_statements']);
    expect(documentCatalogue('passport', wage, { custom: [{ key: 'custom_gift01', name: 'Gift letter' }] }).find(item => item.key === 'custom_gift01')).toMatchObject({ section: 'Additional', multiple: true });
  });
  it('gives the broker a message to copy that lists what was asked for, and sends nothing', () => {
    const text = requestMessage(applyRequest(find([person()]), BASIC, 'x').find);
    expect(text).toContain('Hi Alex,'); expect(text).toContain('• Most recent payslip'); expect(text).toContain('Send statements via BankStatements'); expect(text).not.toMatch(/https?:\/\//);
  });
});

describe('an extra document under a section', () => {
  const pair = () => find([person(), person({ id: 'a2', name: 'Gia (Dummy)', display_order: 1, answers: soleTrader })]); const start = { a1: { items: ['medicare'], custom: [] }, a2: { items: ['medicare', 'tax_returns'], custom: [] } };
  const add = (entry: { name: string; section: string; note?: string }, ids = ['a1', 'a2'], from: Parameters<typeof addExtraDocument>[1] = start) => { let n = 0; return addExtraDocument(pair().fact_find_applicants.filter(a => ids.includes(a.id)), from, entry, 'buying', () => `custom_${entry.section.slice(0, 3).toLowerCase()}000${n++}`); };
  const ok = (result: ReturnType<typeof add>) => { if (!('selections' in result)) throw new Error(result.problem); return result; };
  it('goes to one applicant or to both, each with their own item', () => {
    const both = ok(add({ name: ' Passport ', section: 'Identity', note: 'Certified  copy' })); expect(both.added).toEqual(['Alex Pilot (Dummy)', 'Gia (Dummy)']);
    expect(both.selections.a1.custom).toEqual([{ key: 'custom_ide0000', name: 'Passport', section: 'Identity', note: 'Certified copy' }]); expect(both.selections.a2.custom[0].key).toBe('custom_ide0001');
    const one = ok(add({ name: 'Bonus letter', section: 'Income' }, ['a2'])); expect(one.selections.a1).toBe(start.a1); expect(one.selections.a2.custom).toEqual([{ key: 'custom_inc0000', name: 'Bonus letter', section: 'Income' }]);
  });
  it('needs a name, is not added twice, and adds to nobody when one applicant is at the limit', () => {
    expect(add({ name: '  ', section: 'Identity' }).problem).toBe('Give the document a name.');
    const first = ok(add({ name: 'Passport', section: 'Identity' }, ['a1'])); expect(add({ name: 'passport', section: 'Identity' }, ['a1'], first.selections).problem).toContain('already listed'); expect(ok(add({ name: 'passport', section: 'Identity' }, ['a1', 'a2'], first.selections)).added).toEqual(['Gia (Dummy)']);
    const custom = Array.from({ length: 10 }, (_, i) => ({ key: `custom_full0${i}`, name: `Doc ${i}` })); expect(add({ name: 'Passport', section: 'Identity' }, ['a1', 'a2'], { ...start, a2: { items: custom.map(c => c.key), custom } }).problem).toContain('Gia (Dummy) already has 10');
  });
  it('keeps its section and note through saving, reopening, the email and the client checklist', () => {
    const { find: after } = applyRequest(pair(), ok(add({ name: 'Passport', section: 'Identity', note: 'Certified copy' })).selections, 'x');
    expect(startingSelection(after.fact_find_applicants[1], 'buying').custom).toEqual([{ key: 'custom_ide0001', name: 'Passport', section: 'Identity', note: 'Certified copy' }]);
    expect(requestEmail(after).items).toEqual(['Alex: Medicare card', 'Alex: Passport (Identity) — Certified copy', 'Gia: Medicare card', 'Gia: Passport (Identity) — Certified copy', 'Gia: Tax returns — last 2 years']); expect(requestMessage(after)).toContain('• Passport (Identity) — Certified copy');
    const saved = after.fact_find_applicants[1]; const list = checklistFor({ purpose: 'buying', idType: saved.doc_id_type, answers: saved.answers as never, mode: 'manual', request: saved.doc_request })!;
    expect(groupedChecklist(list).map(group => [group.title, group.items.map(item => [item.name, item.hint])])[0]).toEqual(['Identity', [['Medicare card', expect.any(String)], ['Passport', 'Certified copy']]]);
    // Being asked for a document called “Passport” never makes or breaks “ID received”.
    expect(documentProgress(list, [{ item: 'medicare', files: [{ id: 'x' }] }])).toMatchObject({ total: 3, complete: 1, idReceived: true });
  });
  it('under Bank Statements it goes through the BankStatements link like the others there', () => expect(isBankStatementItem(documentCatalogue('passport', wage, { custom: [{ key: 'custom_ban0000', name: 'Offset account', section: 'Bank Statements' }] }).find(item => item.key === 'custom_ban0000')!)).toBe(true));
  it('an item saved before sections existed still reads as Additional, worded exactly as before', () => {
    const old = applyRequest(find([person()]), { a1: { items: ['medicare', 'custom_gift01'], custom: [{ key: 'custom_gift01', name: 'Gift letter' }] } }, 'x').find;
    expect(requestEmail(old).items).toEqual(['Medicare card', 'Gift letter']); expect(applicantDocuments(old.fact_find_applicants[0], 'buying')!.lines.at(-1)!.item).toMatchObject({ name: 'Gift letter', section: 'Additional', hint: 'Requested by your broker.' });
  });
  it('the database accepts exactly the same sections', () => { const sql = readFileSync('supabase/sql/six_steps_and_section_documents.sql', 'utf8'); expect([...sql.match(/_section NOT IN \('', ([^)]+)\)/)![1].matchAll(/'([^']+)'/g)].map(m => m[1])).toEqual([...REQUEST_SECTIONS]); });
});

describe('the database request function', () => {
  const sql = readFileSync('drizzle/migrations/0031_fact_find_manual_document_request.sql', 'utf8'); const body = sql.slice(sql.indexOf('FUNCTION public.fact_find_request_documents'));
  it('checks the caller can manage the deal and is not callable without signing in', () => { expect(body).toMatch(/NOT public\.can_manage_lead\(_find\.deal_id\)/); expect(body).toMatch(/REVOKE ALL ON FUNCTION public\.fact_find_request_documents\(uuid, text, text, jsonb\) FROM PUBLIC, anon/); });
  it('only asks signed applicants and keeps anything already received', () => { expect(body).toMatch(/has not signed their fact find yet/); expect(readFileSync('drizzle/migrations/0047_fact_find_process_dec18.sql', 'utf8')).toMatch(/has not completed their fact find yet/); expect(body).toMatch(/r\.fact_find_item IS NOT NULL AND r\.superseded_at IS NULL/); });
  it('records nothing when nothing changed', () => expect(body).toMatch(/IF NOT _changed THEN RETURN jsonb_build_object\('changed', false\); END IF;/));
  it('moves the deal only through the forward-only helper, deletes nothing and sends nothing', () => { expect(body).toMatch(/public\.fact_find_deal_to_pending_documents\(_find\.deal_id\)/); expect(body).not.toMatch(/UPDATE public\.leads|DELETE FROM|net\.http|pg_net/i); });
});

describe('sample mode', () => {
  const samples = sampleFactFinds(Date.parse('2026-12-14T00:00:00Z')); const review = samples.find(sample => sample.id === 'sample-6')!;
  it('includes a signed fact find awaiting review with nothing requested', () => { expect(journeyStage(review)).toBe('fact_find_completed'); expect(awaitingReview(review)).toBe(true); expect(requestable(review)).toHaveLength(2); });
  it('lets the request flow be tried: a confirmation moves it to Documents requested on screen', () => {
    const selections = Object.fromEntries(requestable(review).map(applicant => [applicant.id, { items: basicPreset(applicant), custom: [] }]));
    const { find: after } = applyRequest(review, selections, 'Sample Broker');
    expect(groupByStage([after]).documents_requested).toHaveLength(1); expect(lockedKeys(review.fact_find_applicants[0])).toEqual([PHOTO_ID]);
  });
  it('keeps the earlier samples where they were', () => expect(samples.slice(0, 5).map(journeyStage)).toEqual(['pending_fact_find', 'pending_fact_find', 'fact_find_completed', 'documents_requested', 'documents_complete']));
});

describe('client test preview', () => {
  it('before a request asks for nothing', () => expect(checklistFor({ purpose: 'buying', idType: 'passport', answers: wage, mode: 'manual', request: null })!.map(item => item.key)).toEqual([]));
  it('the sample "after broker request" state shows only the chosen items, with a bank statement item for the BankStatements button', () => {
    const items = checklistFor({ purpose: 'buying', idType: 'passport', answers: wage, mode: 'manual', request: sampleDemoRequest(wage) })!;
    expect(items.map(item => item.key)).toEqual(['passport', 'medicare', 'payslip_recent', 'payslip_previous', 'bank_statements']);
    expect(items.filter(isBankStatementItem).map(item => item.key)).toEqual(['bank_statements']);
    expect(sampleDemoRequest(soleTrader).items).toEqual([PHOTO_ID, 'medicare', 'tax_returns', 'bank_statements']);
    expect(sampleDemoRequest(wage).items.every(key => (REQUEST_KEYS as readonly string[]).includes(key))).toBe(true);
  });
});
