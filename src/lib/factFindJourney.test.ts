// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { JOURNEY_LABEL, JOURNEY_STAGES, applyStageMove, auditTrail, dealFactFindState, deletionSummary, derivedStage, documentCount, groupByStage, journeyStage, nextStage, resolveStage, type FactFindApplicantRow, type FactFindRow } from './factFindBroker';
import { documentChecklist } from '../../supabase/functions/_shared/factFindDocuments';
import { isSampleFactFind, sampleFactFinds } from './factFindSamples';

const answers = { jobs: [{ type: 'full_time' }] } as never;
const consent = [{ typed_name: 'Alex Pilot (Dummy)', accepted_at: '2026-12-10T01:00:00Z', ip: null, privacy_version: 'v2', privacy_text: '', user_agent: '' }];
const applicant = (patch: Partial<FactFindApplicantRow> = {}): FactFindApplicantRow => ({ id: 'a1', name: 'Alex Pilot (Dummy)', display_order: 0, current_step: 3, revision: 1, answers, signed_at: null, signature_name: null, declaration_text: null, signature_ip: null, fact_find_consents: consent, fact_find_links: [{ id: 'l1', created_at: '2026-12-10T00:00:00Z', expires_at: '2027-01-09T00:00:00Z', revoked_at: null, sent_to: null }], ...patch });
const signed = { signed_at: '2026-12-10T02:00:00Z', signature_name: 'Alex Pilot (Dummy)', doc_id_type: 'passport' };
const allDocs = () => documentChecklist('other', 'passport', answers)!.filter(item => !item.placeholder).map((item, i) => ({ id: `r${i}`, name: item.name, fact_find_item: item.key, status: 'uploaded', document_request_files: [{ id: `f${i}`, file_name: 'x.pdf', uploaded_at: '2026-12-10T03:00:00Z' }] }));
const find = (people: FactFindApplicantRow[], patch: Partial<FactFindRow> = {}): FactFindRow => ({ id: 'f1', deal_id: 'd1', status: '', progress_pct: 0, created_at: '2026-12-10T00:00:00Z', doc_purpose: 'other', fact_find_applicants: people, ...patch });
const pending = () => find([applicant()]);
const completed = () => find([applicant(signed)]);
const docsIn = () => find([applicant({ ...signed, document_requests: allDocs() })]);

describe('fact find journey stage — worked out from the records', () => {
  it('has the four stages in journey order with the agreed names', () => expect(JOURNEY_STAGES.map(stage => JOURNEY_LABEL[stage])).toEqual(['Pending fact find', 'Fact find completed', 'Documents requested', 'Documents complete']));
  it('is Pending fact find until every applicant has signed', () => { expect(derivedStage(pending())).toBe('pending_fact_find'); expect(derivedStage(find([applicant(signed), applicant({ id: 'a2', display_order: 1 })]))).toBe('pending_fact_find'); });
  it('is Fact find completed once everyone has signed and documents are outstanding', () => expect(derivedStage(completed())).toBe('fact_find_completed'));
  it('is Documents complete once every checklist item is in', () => expect(derivedStage(docsIn())).toBe('documents_complete'));
  it('never lands in Documents requested by itself', () => expect([pending(), completed(), docsIn()].map(derivedStage)).not.toContain('documents_requested'));
  it('existing fact finds with no manual stage show their derived stage', () => expect(journeyStage({ ...completed(), stage: null })).toBe('fact_find_completed'));
});

describe('fact find journey stage — manual moves', () => {
  it('a move to Documents requested holds on later loads', () => expect(journeyStage({ ...completed(), stage: 'documents_requested', stage_basis: 'fact_find_completed' })).toBe('documents_requested'));
  it('still shows Documents complete once the documents all come in', () => expect(journeyStage({ ...docsIn(), stage: 'documents_requested', stage_basis: 'fact_find_completed' })).toBe('documents_complete'));
  it('a client signing after a manual Pending move still shows Fact find completed', () => expect(journeyStage({ ...completed(), stage: 'pending_fact_find', stage_basis: 'pending_fact_find' })).toBe('fact_find_completed'));
  it('keeps a stage that is already further along when the client signs', () => expect(journeyStage({ ...completed(), stage: 'documents_requested', stage_basis: 'pending_fact_find' })).toBe('documents_requested'));
  it('a move back from Documents complete is not undone by the next load', () => expect(journeyStage({ ...docsIn(), stage: 'documents_requested', stage_basis: 'documents_complete' })).toBe('documents_requested'));
  it('a manual Documents complete holds while documents are outstanding', () => expect(journeyStage({ ...completed(), stage: 'documents_complete', stage_basis: 'fact_find_completed' })).toBe('documents_complete'));
  it('ignores an unknown saved stage', () => expect(resolveStage('nonsense', null, 'fact_find_completed')).toBe('fact_find_completed'));
  it('offers the next stage and none after the last', () => { expect(nextStage('fact_find_completed')).toBe('documents_requested'); expect(nextStage('documents_complete')).toBeNull(); });
  it('records who moved it, from where and to where', () => {
    const moved = applyStageMove(completed(), 'documents_requested', 'Damian Medici', '2026-12-14T00:00:00Z');
    expect(moved).toMatchObject({ stage: 'documents_requested', stage_basis: 'fact_find_completed', stage_history: [{ at: '2026-12-14T00:00:00Z', by_name: 'Damian Medici', from: 'fact_find_completed', to: 'documents_requested' }] });
    expect(auditTrail(moved)[0]).toMatchObject({ kind: 'stage', text: 'Stage moved: Fact find completed → Documents requested — by Damian Medici' });
  });
  it('moving to the stage it is already in changes nothing', () => { const same = completed(); expect(applyStageMove(same, 'fact_find_completed', 'x')).toBe(same); });
  it('deal cards follow the stage', () => {
    expect(dealFactFindState(completed())).toMatchObject({ key: 'awaiting_documents', pending: true });
    expect(dealFactFindState({ ...completed(), stage: 'documents_requested', stage_basis: 'fact_find_completed' })).toMatchObject({ key: 'documents_requested', pending: true, detail: 'Documents requested' });
    expect(dealFactFindState(docsIn())).toMatchObject({ key: 'complete', pending: false });
  });
});

describe('fact find kanban grouping', () => {
  it('always returns the four columns, empty ones included', () => expect(Object.keys(groupByStage([]))).toEqual([...JOURNEY_STAGES]));
  it('puts each fact find in exactly one column, in its stage', () => {
    const requested = { ...completed(), id: 'f4', stage: 'documents_requested', stage_basis: 'fact_find_completed' };
    const columns = groupByStage([{ ...pending(), id: 'f1' }, { ...completed(), id: 'f2' }, { ...docsIn(), id: 'f3' }, requested]);
    expect(Object.fromEntries(JOURNEY_STAGES.map(stage => [stage, columns[stage].map(item => item.id)]))).toEqual({ pending_fact_find: ['f1'], fact_find_completed: ['f2'], documents_requested: ['f4'], documents_complete: ['f3'] });
  });
  it('moves a card to its new column and changes both counts', () => {
    const before = [{ ...completed(), id: 'f2' }]; const after = before.map(item => applyStageMove(item, 'documents_requested', 'x'));
    expect(groupByStage(before).fact_find_completed).toHaveLength(1);
    expect(groupByStage(after).fact_find_completed).toHaveLength(0); expect(groupByStage(after).documents_requested).toHaveLength(1);
  });
  it('counts documents x of y for the card', () => { expect(documentCount(pending()).label).toBe('Docs after signing'); const docs = documentCount(docsIn()); expect(docs.label).toBe(`Docs ${docs.total} of ${docs.total}`); expect(docs.idReceived).toBe(true); });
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
