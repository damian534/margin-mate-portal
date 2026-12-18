// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { boardColumns, columnFor, movePlan, placeCards, type BoardDeal } from './onboardingBoard';
import { getDealDashboard } from './crmDashboardGroups';
import { journeyStage, type FactFindApplicantRow, type FactFindRow } from './factFindBroker';
import { sampleFactFinds } from './factFindSamples';
import { sampleOnboardingDealId, sampleOnboardingLeads } from './leadSamples';

// The live stage set-up on 14 Dec 2026 (names, labels, order and board only — no client data).
const WIP = [
  { name: 'pending_fact_find', label: 'Pending Fact Find', display_order: 3, dashboard: 'onboarding' },
  { name: 'pending_documents', label: 'Pending Documents', display_order: 4, dashboard: 'onboarding' },
  { name: 'pending_additional_docs', label: 'Pending Additional Documents', display_order: 5, dashboard: 'onboarding' },
  { name: 'sent_for_onboarding', label: 'Sent for Onboarding', display_order: 7, dashboard: 'onboarding' },
  { name: 'maintenance', label: 'Maintenance', display_order: 8, dashboard: 'onboarding' },
  { name: 'meeting_booked', label: 'Meeting Booked', display_order: 5, dashboard: 'leads' },
  { name: 'researching', label: 'Researching', display_order: 12, dashboard: 'wip' },
  { name: 'preapproved', label: 'Preapproved', display_order: 0, dashboard: 'preapproved' },
  { name: 'settled', label: 'Settled', display_order: 27, dashboard: 'settled' },
];
const LEAD_STATUSES = [{ name: 'new', label: 'New', dashboard: 'leads' }, { name: 'contacting', label: 'Contacting', dashboard: 'leads' }, { name: 'parked', label: 'Parked', dashboard: 'parked' }, { name: 'lost/archived', label: 'Lost/Archived', dashboard: 'lost' }];
const columns = boardColumns(WIP);
const col = (key: string) => columns.find(column => column.key === key)!;

const person = (patch: Partial<FactFindApplicantRow> = {}): FactFindApplicantRow => ({ id: 'a', name: 'Dummy', display_order: 0, current_step: 2, revision: 1, answers: { jobs: [{ type: 'full_time' }] } as never, signed_at: null, signature_name: null, declaration_text: null, signature_ip: null, fact_find_consents: [], fact_find_links: [], document_requests: [], ...patch });
const find = (deal: string, patch: Partial<FactFindRow> = {}, applicant: Partial<FactFindApplicantRow> = {}): FactFindRow => ({ id: `ff-${deal}`, deal_id: deal, status: '', progress_pct: 0, doc_purpose: 'buying', stage: null, stage_basis: null, fact_find_applicants: [person(applicant)], ...patch });
const signed = { signed_at: '2026-12-10T02:00:00Z', signature_name: 'Dummy', doc_id_type: 'passport', doc_mode: 'manual' };
const unsigned = (deal: string) => find(deal);
const awaitingReview = (deal: string) => find(deal, {}, signed);
const requested = (deal: string) => find(deal, { stage: 'documents_requested', stage_basis: 'documents_requested' }, { ...signed, doc_request: { items: ['photo_id'] } as never });
const complete = (deal: string) => find(deal, { stage: 'documents_complete', stage_basis: 'documents_requested' }, signed);
const deal = (id: string, wip_status: string | null, status = 'in_progress'): BoardDeal => ({ id, status, wip_status });

describe('merged Onboarding columns', () => {
  it('keeps every Onboarding stage, in its configured order, with the two fact-find-only stages slotted in', () => {
    expect(columns.map(column => column.label)).toEqual(['Pending Fact Find', 'Fact find completed — awaiting review', 'Pending Documents', 'Documents complete', 'Pending Additional Documents', 'Sent for Onboarding', 'Maintenance']);
  });
  it('makes one column of the two "pending fact find" stages and one of Pending Documents / Documents requested', () => {
    expect(col('deal:pending_fact_find').ffStage).toBe('pending_fact_find');
    expect(col('deal:pending_documents')).toMatchObject({ ffStage: 'documents_requested', also: 'Documents requested' });
    expect(columns.filter(column => /pending fact find/i.test(column.label))).toHaveLength(1);
    expect(columns.filter(column => column.ffStage === 'documents_requested')).toHaveLength(1);
  });
  it('covers all four fact-find stages and leaves out stages of other dashboards', () => {
    expect(columns.map(column => column.ffStage).filter(Boolean)).toEqual(['pending_fact_find', 'fact_find_completed', 'documents_requested', 'documents_complete']);
    expect(columns.some(column => ['Researching', 'Meeting Booked', 'Settled'].includes(column.label))).toBe(false);
  });
  it('still has the two journey columns when a brokerage has not set them up, and gives a column to any stage found on a deal', () => {
    const bare = boardColumns([{ name: 'onboarding', label: 'Onboarding', display_order: 1, dashboard: 'onboarding' }], [deal('x', 'old_stage')]);
    expect(bare.map(column => column.label)).toEqual(['Pending Fact Find', 'Fact find completed — awaiting review', 'Pending Documents', 'Documents complete', 'Onboarding', 'Old stage']);
  });
});

describe('where a card sits', () => {
  it('a deal without a fact find sits in its own stage', () => {
    for (const stage of ['pending_fact_find', 'pending_documents', 'pending_additional_docs', 'sent_for_onboarding', 'maintenance']) expect(columnFor(deal('d', stage))).toBe(`deal:${stage}`);
  });
  it('in Pending Fact Find, the fact find splits the cards: unsigned stays, signed shows under Fact find completed', () => {
    expect(columnFor(deal('d', 'pending_fact_find'), unsigned('d'))).toBe('deal:pending_fact_find');
    expect(columnFor(deal('d', 'pending_fact_find'), awaitingReview('d'))).toBe('ff:fact_find_completed');
  });
  it('in Pending Documents, a requested fact find stays and a complete one shows under Documents complete', () => {
    expect(columnFor(deal('d', 'pending_documents'), requested('d'))).toBe('deal:pending_documents');
    expect(columnFor(deal('d', 'pending_documents'), complete('d'))).toBe('ff:documents_complete');
  });
  it('when the two disagree the deal stage decides: a deal further along is never pulled back by its fact find', () => {
    expect(columnFor(deal('d', 'pending_documents'), unsigned('d'))).toBe('deal:pending_documents');
    expect(columnFor(deal('d', 'pending_additional_docs'), requested('d'))).toBe('deal:pending_additional_docs');
    expect(columnFor(deal('d', 'sent_for_onboarding'), unsigned('d'))).toBe('deal:sent_for_onboarding');
    expect(columnFor(deal('d', 'pending_fact_find'), requested('d'))).toBe('ff:fact_find_completed');
  });
});

describe('no deal lost or shown twice', () => {
  // The Onboarding deals exactly as counted before the merge (status, stage, number, how many have a fact find).
  const BEFORE: [string, string, number][] = [
    ['contacting', 'pending_fact_find', 1], ['new', 'pending_fact_find', 1],
    ['in_progress', 'pending_documents', 5], ['new', 'pending_documents', 1], ['pre_onboard', 'pending_documents', 1],
    ['in_progress', 'pending_additional_docs', 4], ['lite_research', 'pending_additional_docs', 1],
    ['in_progress', 'sent_for_onboarding', 1], ['in_progress', 'maintenance', 1],
  ];
  const deals = BEFORE.flatMap(([status, stage, n]) => Array.from({ length: n }, (_, i) => deal(`${status}-${stage}-${i}`, stage, status)));
  const finds = [unsigned('new-pending_fact_find-0'), requested('new-pending_documents-0')];
  it('every one of those deals belongs to the Onboarding dashboard', () => {
    expect(deals).toHaveLength(16);
    expect(deals.every(d => getDealDashboard(d, LEAD_STATUSES, WIP) === 'onboarding')).toBe(true);
  });
  it('lands each deal in the column of its current stage, once, with both fact finds riding on their deal', () => {
    const placed = placeCards(deals, finds, columns);
    expect(placed.counts).toEqual({ 'deal:pending_fact_find': 2, 'ff:fact_find_completed': 0, 'deal:pending_documents': 7, 'ff:documents_complete': 0, 'deal:pending_additional_docs': 5, 'deal:sent_for_onboarding': 1, 'deal:maintenance': 1 });
    expect(Object.values(placed.counts).reduce((a, b) => a + b, 0)).toBe(16);
    expect(new Set(placed.cards.map(card => card.deal.id)).size).toBe(16);
    expect(placed.cards.filter(card => card.find).map(card => card.column)).toEqual(['deal:pending_fact_find', 'deal:pending_documents']);
    expect(placed.elsewhere).toEqual([]);
  });
  it('a fact find whose deal is on another dashboard is listed apart, never dropped and never counted as a card', () => {
    const stray = unsigned('a-wip-deal'); const placed = placeCards(deals, [...finds, stray], columns);
    expect(placed.elsewhere).toEqual([stray]); expect(placed.cards).toHaveLength(16);
  });
});

describe('moving a card', () => {
  it('does nothing when dropped on its own column', () => expect(movePlan(deal('d', 'pending_documents'), null, col('deal:pending_documents'))).toEqual({ kind: 'none' }));
  it('moves only the deal stage for a deal without a fact find, and never creates one', () => {
    expect(movePlan(deal('d', 'pending_fact_find'), null, col('deal:pending_documents'))).toEqual({ kind: 'move', dealStage: 'pending_documents' });
    expect(movePlan(deal('d', 'pending_documents'), null, col('deal:maintenance'))).toEqual({ kind: 'move', dealStage: 'maintenance' });
  });
  it('refuses a fact-find stage for a deal that has no fact find', () => {
    for (const key of ['ff:fact_find_completed', 'ff:documents_complete']) expect(movePlan(deal('d', 'pending_fact_find'), null, col(key)).kind).toBe('refuse');
  });
  it('moves only the fact-find stage between columns that share the deal stage', () => {
    expect(movePlan(deal('d', 'pending_fact_find'), unsigned('d'), col('ff:fact_find_completed'))).toEqual({ kind: 'move', ffStage: 'fact_find_completed' });
    expect(movePlan(deal('d', 'pending_fact_find'), awaitingReview('d'), col('deal:pending_fact_find'))).toEqual({ kind: 'move', ffStage: 'pending_fact_find' });
    expect(movePlan(deal('d', 'pending_documents'), requested('d'), col('ff:documents_complete'))).toEqual({ kind: 'move', ffStage: 'documents_complete' });
    expect(movePlan(deal('d', 'pending_documents'), complete('d'), col('deal:pending_documents'))).toEqual({ kind: 'move', ffStage: 'documents_requested' });
  });
  it('moves both when the column sits under another deal stage, aligning the fact find to the column', () => {
    expect(movePlan(deal('d', 'pending_fact_find'), awaitingReview('d'), col('deal:pending_documents'))).toEqual({ kind: 'move', dealStage: 'pending_documents', ffStage: 'documents_requested' });
    expect(movePlan(deal('d', 'pending_documents'), requested('d'), col('ff:fact_find_completed'))).toEqual({ kind: 'move', dealStage: 'pending_fact_find', ffStage: 'fact_find_completed' });
  });
  it('leaves the fact find alone when the deal moves to a stage with no fact-find meaning', () => {
    expect(movePlan(deal('d', 'pending_documents'), requested('d'), col('deal:pending_additional_docs'))).toEqual({ kind: 'move', dealStage: 'pending_additional_docs' });
    expect(movePlan(deal('d', 'pending_documents'), requested('d'), col('deal:sent_for_onboarding'))).toEqual({ kind: 'move', dealStage: 'sent_for_onboarding' });
  });
});

describe('sample mode', () => {
  const now = Date.parse('2026-12-14T00:00:00Z');
  const deals = sampleOnboardingLeads(now); const finds = sampleFactFinds(now).map(f => ({ ...f, deal_id: sampleOnboardingDealId(f.id) }));
  const sampleColumns = boardColumns([{ name: 'pending_fact_find', label: 'Pending Fact Find', display_order: 0, dashboard: 'onboarding' }, { name: 'onboarding', label: 'Onboarding', display_order: 1, dashboard: 'onboarding' }, { name: 'pending_additional_docs', label: 'Pending Additional Documents', display_order: 2, dashboard: 'onboarding' }, { name: 'sent_for_onboarding', label: 'Sent for Onboarding', display_order: 3, dashboard: 'onboarding' }], deals);
  it('every sample deal is clearly made up and every sample fact find rides on one of them', () => {
    expect(deals.every(d => d.last_name.endsWith('(Sample)') && d.id.startsWith('sample-lead-'))).toBe(true);
    expect(placeCards(deals, finds, sampleColumns).elsewhere).toEqual([]);
  });
  it('has a sample card in every merged column', () => {
    const placed = placeCards(deals, finds, sampleColumns);
    expect(Object.values(placed.counts).every(n => n > 0)).toBe(true);
    expect(Object.values(placed.counts).reduce((a, b) => a + b, 0)).toBe(deals.length);
    expect(finds.map(journeyStage).sort()).toEqual(expect.arrayContaining(['pending_fact_find', 'fact_find_completed', 'documents_requested', 'documents_complete']));
  });
});
