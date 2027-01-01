// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { JOURNEY_LABEL, JOURNEY_STAGES, activeDealDocuments, applyStageMove, auditTrail, dealFactFindState, deletionSummary, derivedStage, groupByStage, journeyStage, nextStage, resolveStage, type FactFindApplicantRow, type FactFindRow } from './factFindBroker';
import { documentChecklist } from '../../supabase/functions/_shared/factFindDocuments';
import { dealDocuments, documentsDisplay, documentsLabel } from './dealProgress';
import { isSampleFactFind, sampleFactFinds } from './factFindSamples';

const answers = { jobs: [{ type: 'full_time' }] } as never;
const consent = [{ typed_name: 'Alex Pilot (Dummy)', accepted_at: '2026-12-10T01:00:00Z', ip: null, privacy_version: 'v2', privacy_text: '', user_agent: '' }];
const applicant = (patch: Partial<FactFindApplicantRow> = {}): FactFindApplicantRow => ({ id: 'a1', name: 'Alex Pilot (Dummy)', display_order: 0, current_step: 3, revision: 1, answers, signed_at: null, signature_name: null, declaration_text: null, signature_ip: null, fact_find_consents: consent, fact_find_links: [{ id: 'l1', created_at: '2026-12-10T00:00:00Z', expires_at: '2027-01-09T00:00:00Z', revoked_at: null, sent_to: null }], ...patch });
const signed = { signed_at: '2026-12-10T02:00:00Z', signature_name: 'Alex Pilot (Dummy)', doc_id_type: 'passport' };
const allDocs = (status = 'uploaded') => documentChecklist('other', 'passport', answers)!.filter(item => !item.placeholder).map((item, i) => ({ id: `r${i}`, name: item.name, fact_find_item: item.key, status, document_request_files: [{ id: `f${i}`, file_name: 'x.pdf', uploaded_at: '2026-12-10T03:00:00Z' }] }));
const find = (people: FactFindApplicantRow[], patch: Partial<FactFindRow> = {}): FactFindRow => ({ id: 'f1', deal_id: 'd1', status: '', progress_pct: 0, created_at: '2026-12-10T00:00:00Z', doc_purpose: 'other', fact_find_applicants: people, ...patch });
const pending = () => find([applicant()]);
const completed = () => find([applicant(signed)]);
const docsIn = () => find([applicant({ ...signed, document_requests: allDocs() })]);
const docsOk = () => find([applicant({ ...signed, document_requests: allDocs('approved') })]);

describe('fact find journey stage — worked out from the records (signed before the manual request flow)', () => {
  it('has the four stages in journey order with the agreed names', () => expect(JOURNEY_STAGES.map(stage => JOURNEY_LABEL[stage])).toEqual(['Pending fact find', 'Fact find completed — awaiting review', 'Documents requested', 'Documents complete']));
  it('is Pending fact find until every applicant has signed', () => { expect(derivedStage(pending())).toBe('pending_fact_find'); expect(derivedStage(find([applicant(signed), applicant({ id: 'a2', display_order: 1 })]))).toBe('pending_fact_find'); });
  it('moves to Documents requested by itself once everyone has signed', () => expect(derivedStage(completed())).toBe('documents_requested'));
  it('is Documents complete once every checklist item is Checked OK', () => expect(derivedStage(docsOk())).toBe('documents_complete'));
  it('existing signed fact finds with no saved stage land in Documents requested, or Documents complete when everything is Checked OK', () => { expect(journeyStage({ ...completed(), stage: null })).toBe('documents_requested'); expect(journeyStage({ ...docsOk(), stage: null })).toBe('documents_complete'); });
});

describe('Documents complete needs every active request Checked OK', () => {
  const change = (status: string, extra = {}) => { const docs = allDocs('approved'); return find([applicant({ ...signed, document_requests: [{ ...docs[0], status, ...extra }, ...docs.slice(1)] })]); };
  it('received but not approved stays at Documents requested', () => { expect(derivedStage(docsIn())).toBe('documents_requested'); expect(derivedStage(change('uploaded'))).toBe('documents_requested'); });
  it('all approved is Documents complete', () => expect(derivedStage(docsOk())).toBe('documents_complete'));
  it('a declined or missing item keeps it at Documents requested', () => { expect(derivedStage(change('rejected'))).toBe('documents_requested'); expect(derivedStage(find([applicant({ ...signed, document_requests: allDocs('approved').slice(1) })]))).toBe('documents_requested'); });
  it('waived and removed items do not hold it up', () => {
    const docs = allDocs('approved').slice(1); const key = allDocs()[0].fact_find_item;
    expect(derivedStage(find([applicant({ ...signed, document_requests: docs, doc_waived: { [key]: { at: '2026-12-11T00:00:00Z' } } })]))).toBe('documents_complete');
    expect(derivedStage(find([applicant({ ...signed, document_requests: docs, doc_request: { removed: [allDocs()[0].fact_find_item === 'passport' ? 'photo_id' : key] } })]))).toBe('documents_complete');
  });
  it('statements marked received through BankStatements count only once approved', () => {
    const bank = (status: string) => find([applicant({ ...signed, document_requests: allDocs('approved').map(doc => doc.fact_find_item === 'bank_statements' ? { ...doc, status, file_name: 'Received via BankStatements', document_request_files: [] } : doc) })]);
    expect(derivedStage(bank('uploaded'))).toBe('documents_requested'); expect(derivedStage(bank('approved'))).toBe('documents_complete');
  });
  const own = (patch = {}, people: { id: string; lead_id: string; display_order: number }[] = []) => { const base = { ...docsOk(), leads: { first_name: 'Alex', last_name: null, document_requests: [{ lead_id: 'd1', name: 'Trust deed', status: 'pending', requested_at: '2026-12-11T00:00:00Z', ...patch }] } }; return { ...base, deal_documents: activeDealDocuments(base, people) }; };
  it('a request sent on the deal itself holds it up until approved, on the stage and the deal badge', () => {
    for (const status of ['pending', 'uploaded', 'rejected']) { expect(journeyStage(own({ status }))).toBe('documents_requested'); expect(dealFactFindState(own({ status })).key).toBe('documents_requested'); }
    expect(derivedStage(own({ status: 'approved' }))).toBe('documents_complete');
  });
  it('a deal request not sent yet, or removed, does not hold it up', () => { expect(derivedStage(own({ requested_at: null }))).toBe('documents_complete'); expect(derivedStage(own({ removed_at: '2026-12-12T00:00:00Z' }))).toBe('documents_complete'); });
  it('a deal request asked for through the checklist does not hold it up, unless it holds a file or belongs to someone else', () => {
    expect(derivedStage(own({ name: 'Medicare card' }))).toBe('documents_complete'); expect(derivedStage(own({ name: 'Medicare card', status: 'uploaded' }))).toBe('documents_requested');
    const people = [{ id: 'p0', lead_id: 'd1', display_order: 0 }, { id: 'p1', lead_id: 'd1', display_order: 1 }];
    expect(derivedStage(own({ name: 'Medicare card', applicant_id: 'p0' }, people))).toBe('documents_complete'); expect(derivedStage(own({ name: 'Medicare card', applicant_id: 'p1' }, people))).toBe('documents_requested');
  });
  it('a manual Documents complete still holds with a deal request outstanding', () => expect(journeyStage({ ...own(), stage: 'documents_complete', stage_basis: 'documents_requested' })).toBe('documents_complete'));
  it('every screen that loads whole fact finds attaches the deal documents', () => { for (const path of ['src/hooks/useDealFactFind.ts', 'src/components/OnboardingBoard.tsx', 'src/components/standalone-fact-find/DealFactFindBadge.tsx']) expect(readFileSync(path, 'utf8')).toMatch(/await withDealDocuments\(/); });
});

const auto = { stage: 'documents_requested', stage_basis: 'documents_requested', stage_history: [{ at: '2026-12-10T02:00:00Z', auto: true, reason: 'signed', from: 'pending_fact_find', to: 'documents_requested' }] };
describe('fact find journey stage — the earlier automatic move on signing (records it already touched)', () => {
  it('shows Documents requested after the server moved it at signing', () => expect(journeyStage({ ...completed(), ...auto })).toBe('documents_requested'));
  it('still reaches Documents complete when the documents are all Checked OK', () => expect(journeyStage({ ...docsOk(), ...auto })).toBe('documents_complete'));
  it('lists the automatic move once in the audit trail', () => expect(auditTrail({ ...completed(), ...auto }).filter(event => event.kind === 'stage').map(event => event.text)).toEqual(['Stage moved automatically: Pending fact find → Documents requested — fact find signed']));
  it('a broker moving it back to Fact find completed afterwards is not undone by a reload', () => { const back = applyStageMove({ ...completed(), ...auto }, 'fact_find_completed', 'Damian Medici'); expect(back.stage_basis).toBe('documents_requested'); expect(journeyStage(back)).toBe('fact_find_completed'); });
  it('a broker moving it back to Pending fact find afterwards is not undone by a reload', () => expect(journeyStage(applyStageMove({ ...completed(), ...auto }, 'pending_fact_find', 'x'))).toBe('pending_fact_find'));
  const sql = readFileSync('drizzle/migrations/0029_fact_find_auto_documents_requested.sql', 'utf8');
  it('is triggered in the database only when an unsigned applicant becomes signed', () => expect(sql).toMatch(/AFTER UPDATE OF signed_at ON public\.fact_find_applicants\s+FOR EACH ROW\s+WHEN \(OLD\.signed_at IS NULL AND NEW\.signed_at IS NOT NULL\)/));
  it('waits for every applicant and never moves a card that is already there or further', () => { expect(sql).toMatch(/a\.signed_at IS NULL\) THEN RETURN NEW/); expect(sql).toMatch(/IF _find\.stage IN \('documents_requested', 'documents_complete'\) THEN RETURN NEW/); });
  it('can never fail the signature and sends nothing', () => { expect(sql).toMatch(/EXCEPTION WHEN OTHERS THEN/); expect(sql).not.toMatch(/net\.http|pg_net|send/i); });
});

describe('fact find journey stage — manual moves', () => {
  it('a manual move holds on later loads', () => expect(journeyStage({ ...completed(), stage: 'fact_find_completed', stage_basis: 'documents_requested' })).toBe('fact_find_completed'));
  it('a client signing after a manual Pending move still progresses', () => expect(journeyStage({ ...completed(), stage: 'pending_fact_find', stage_basis: 'pending_fact_find' })).toBe('documents_requested'));
  it('keeps a stage that is already further along when the client signs', () => expect(journeyStage({ ...completed(), stage: 'documents_complete', stage_basis: 'pending_fact_find' })).toBe('documents_complete'));
  it('a move back from Documents complete is not undone by the next load', () => expect(journeyStage({ ...docsOk(), stage: 'documents_requested', stage_basis: 'documents_complete' })).toBe('documents_requested'));
  it('a manual Documents complete holds while documents are outstanding', () => expect(journeyStage({ ...completed(), stage: 'documents_complete', stage_basis: 'documents_requested' })).toBe('documents_complete'));
  it('ignores an unknown saved stage', () => expect(resolveStage('nonsense', null, 'documents_requested')).toBe('documents_requested'));
  it('offers the next stage and none after the last', () => { expect(nextStage('fact_find_completed')).toBe('documents_requested'); expect(nextStage('documents_complete')).toBeNull(); });
  it('records who moved it, from where and to where', () => {
    const moved = applyStageMove(completed(), 'documents_complete', 'Damian Medici', '2026-12-14T00:00:00Z');
    expect(moved).toMatchObject({ stage: 'documents_complete', stage_basis: 'documents_requested', stage_history: [{ at: '2026-12-14T00:00:00Z', by_name: 'Damian Medici', from: 'documents_requested', to: 'documents_complete' }] });
    expect(auditTrail(moved)[0]).toMatchObject({ kind: 'stage', text: 'Stage moved: Documents requested → Documents complete — by Damian Medici' });
  });
  it('moving to the stage it is already in changes nothing', () => { const same = completed(); expect(applyStageMove(same, 'documents_requested', 'x')).toBe(same); });
  it('deal cards follow the stage', () => {
    expect(dealFactFindState(completed())).toMatchObject({ key: 'documents_requested', pending: true, detail: 'Documents requested' });
    expect(dealFactFindState({ ...completed(), stage: 'fact_find_completed', stage_basis: 'documents_requested' })).toMatchObject({ key: 'awaiting_documents', pending: true });
    expect(dealFactFindState(docsOk())).toMatchObject({ key: 'complete', pending: false });
  });
  it('the chip names what is outstanding now, never "Pending fact find" once signed', () => {
    const chip = (row: FactFindRow) => { const state = dealFactFindState(row); return `${state.label} · ${state.detail}`; };
    expect(chip(pending())).toBe('Pending fact find · In progress');
    expect(chip(completed())).toBe('Pending documents · Documents requested');
    expect(chip({ ...completed(), stage: 'fact_find_completed', stage_basis: 'documents_requested' })).toBe('Fact find completed · Awaiting documents');
    expect(chip({ ...pending(), stage: 'documents_requested', stage_basis: 'pending_fact_find' })).toBe('Pending documents · Documents requested');
    expect(dealFactFindState(docsOk()).label).toBe('Fact find complete');
  });
});

describe('fact find kanban grouping', () => {
  it('always returns the four columns, empty ones included', () => expect(Object.keys(groupByStage([]))).toEqual([...JOURNEY_STAGES]));
  it('puts each fact find in exactly one column, in its stage', () => {
    const held = { ...completed(), id: 'f2', stage: 'fact_find_completed', stage_basis: 'documents_requested' };
    const columns = groupByStage([{ ...pending(), id: 'f1' }, held, { ...docsOk(), id: 'f3' }, { ...completed(), id: 'f4' }]);
    expect(Object.fromEntries(JOURNEY_STAGES.map(stage => [stage, columns[stage].map(item => item.id)]))).toEqual({ pending_fact_find: ['f1'], fact_find_completed: ['f2'], documents_requested: ['f4'], documents_complete: ['f3'] });
  });
  it('moves a card to its new column and changes both counts', () => {
    const before = [{ ...completed(), id: 'f2' }]; const after = before.map(item => applyStageMove(item, 'documents_complete', 'x'));
    expect(groupByStage(before).documents_requested).toHaveLength(1);
    expect(groupByStage(after).documents_requested).toHaveLength(0); expect(groupByStage(after).documents_complete).toHaveLength(1);
  });
  it('counts documents x of y for the card', () => { expect(documentsLabel(dealDocuments(pending()))).toBe('Not requested'); const docs = dealDocuments(docsIn()); expect(documentsDisplay(docs)).toMatchObject({ allUploaded: true, complete: false }); });
  it('sample mode has a made-up fact find in every column', () => { const samples = sampleFactFinds(Date.parse('2026-12-14T00:00:00Z')); expect(samples.every(isSampleFactFind)).toBe(true); expect(JOURNEY_STAGES.every(stage => groupByStage(samples)[stage].length > 0)).toBe(true); });
});

describe('deleting a fact find', () => {
  it('tells the broker what goes: applicants, links, checklist items and files', () => expect(deletionSummary(docsIn())).toEqual({ applicants: 1, links: 1, items: allDocs().length, files: allDocs().length }));
  const sql = readFileSync('drizzle/migrations/0028_fact_find_stage_and_delete.sql', 'utf8');
  const remove = sql.slice(sql.indexOf('FUNCTION public.fact_find_delete'), sql.indexOf('REVOKE ALL'));
  it('the database step only ever deletes the fact find and its own checklist items', () => {
    const deletes = [...remove.matchAll(/DELETE FROM public\.(\w+)([^;]*);/g)].map(match => [match[1], match[2].trim()]);
    expect(deletes).toEqual([['document_requests', 'WHERE fact_find_applicant_id = ANY(_ids) AND fact_find_item IS NOT NULL'], ['fact_finds', 'WHERE id = _find.id']]);
    expect(remove).not.toMatch(/DELETE FROM public\.(leads|contacts|lead_applicants|notes)/);
  });
  it('checks the caller can manage the deal before deleting or moving a stage', () => { for (const name of ['fact_find_delete', 'fact_find_set_stage']) { const body = sql.slice(sql.indexOf(`FUNCTION public.${name}`)); expect(body.indexOf('can_manage_lead(_find.deal_id)')).toBeGreaterThan(0); expect(body.indexOf('can_manage_lead(_find.deal_id)')).toBeLessThan(body.search(/\n\s+(UPDATE|DELETE FROM) public\./)); } });
  it('is not callable without signing in', () => expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.fact_find_delete\(uuid\) FROM PUBLIC, anon/));
});

describe('the deal follows the fact find to Pending Documents', () => {
  const sql = readFileSync('drizzle/migrations/0030_fact_find_moves_deal_to_pending_documents.sql', 'utf8');
  const helper = sql.slice(sql.indexOf('FUNCTION public.fact_find_deal_to_pending_documents'), sql.indexOf('-- 3.'));
  it('only moves a deal that sits in an earlier Onboarding column', () => expect(helper).toMatch(/_current\.dashboard <> 'onboarding' OR _current\.display_order >= _target\.display_order THEN RETURN NULL/));
  it('never moves a parked, lost or settled deal, or one with no column', () => { expect(helper).toMatch(/dashboard IN \('parked', 'lost', 'settled'\)/); expect(helper).toMatch(/_lead\.wip_status IS NULL THEN RETURN NULL/); });
  it('switches workflow enrolment off around the one write and only ever writes Pending Documents', () => {
    expect(helper).toMatch(/set_config\('app\.fact_find_stage_move', 'on', true\);\s+UPDATE public\.leads SET wip_status = 'pending_documents' WHERE id = _deal_id;\s+PERFORM set_config\('app\.fact_find_stage_move', 'off', true\)/);
    expect([...sql.matchAll(/UPDATE public\.leads SET ([^;]*);/g)]).toHaveLength(1);
  });
  it('workflow enrolment is skipped on this path but running workflows still re-check their exits', () => expect(sql).toMatch(/app\.fact_find_stage_move', true\) = 'on' THEN[\s\S]*?SET recheck = true[\s\S]*?RETURN NEW;/));
  it('moves the deal only when the fact find reaches Documents requested, never on a move back', () => expect(sql).toMatch(/IF _stage = 'documents_requested' THEN _deal_from := public\.fact_find_deal_to_pending_documents/));
  it('shows the deal move in the fact find audit trail', () => expect(auditTrail({ ...completed(), stage: 'documents_requested', stage_basis: 'documents_requested', stage_history: [{ at: '2026-12-10T02:00:00Z', auto: true, reason: 'signed', from: 'pending_fact_find', to: 'documents_requested', deal_from: 'Pending Fact Find', deal_to: 'Pending Documents' }] })[0].text).toBe('Stage moved automatically: Pending fact find → Documents requested — fact find signed · deal moved on the Onboarding board: Pending Fact Find → Pending Documents'));
});
