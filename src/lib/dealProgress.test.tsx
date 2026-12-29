// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ effectiveBrokerId: 'b', isPreviewMode: true, user: null }) }));
import { OnboardingBoard } from '@/components/OnboardingBoard';
import { DealDocumentChecklist } from '@/components/standalone-fact-find/DealDocumentChecklist';
import { BrokerDocuments } from '@/components/standalone-fact-find/BrokerDocuments';
import { SplitProgress } from '@/components/DealProgress';
import { applyDocRemoval, applyDocReview, brokerSummary } from './brokerDocuments';
import { applicantDocuments, type FactFindRow } from './factFindBroker';
import { applyRequest } from './factFindRequest';
import { dealDocuments, documentsLabel, factFindPercent, requestedStatus } from './dealProgress';
import { sampleFactFinds } from './factFindSamples';
import { sampleOnboardingLeads } from './leadSamples';

afterEach(() => { cleanup(); localStorage.clear(); });
const measures = (find: FactFindRow) => { const docs = dealDocuments(find); return [factFindPercent(find), docs.percent, documentsLabel(docs)]; };
/** A made-up pair who both completed; the first is asked for four documents. */
const completed = (): FactFindRow => { const find = sampleFactFinds()[5]; return { ...find, fact_find_applicants: [{ ...find.fact_find_applicants[0], document_requests: [] }] }; };
const requested = () => { const find = applyRequest(completed(), { 'sample-a6': { items: ['medicare', 'payslip_recent', 'income_statement', 'bank_statements'], custom: [] } }, 'Sample').find;
  const row = (key: string) => ({ id: `r-${key}`, name: key, fact_find_item: key, status: 'uploaded', document_request_files: [{ id: `f-${key}`, file_name: `${key}.pdf`, uploaded_at: '2026-12-29T00:00:00Z' }] });
  return { ...find, fact_find_applicants: [{ ...find.fact_find_applicants[0], document_requests: [row('medicare'), row('payslip_recent')] }] } as FactFindRow; };
const item = (find: FactFindRow, key: string) => applicantDocuments(find.fact_find_applicants[0], find.doc_purpose)!.lines.find(line => line.item.key === key)!.item;

describe('fact find and documents are measured separately', () => {
  it('a completed fact find is 100% with no documents requested, and Documents is not 0%', () => {
    expect(measures(completed())).toEqual([100, null, 'Not requested']);
    expect(measures(sampleFactFinds()[5])).toEqual([100, null, 'Not requested']); // a photo sent before any request is not a request
    render(<SplitProgress find={completed()} documents={dealDocuments(completed())} />);
    expect(screen.getByTestId('fact-find-progress').textContent).toBe('Fact find100%Completed'); expect(screen.getByTestId('documents-progress').textContent).toBe('Documents—Not requested');
  });
  it('uploaded documents count only once checked OK: half checked is 50%', () => {
    let find = requested(); expect(measures(find)).toEqual([100, 0, '0 of 4 checked OK']); expect(dealDocuments(find).toCheck).toBe(2);
    for (const key of ['medicare', 'payslip_recent']) find = applyDocReview(find, 'sample-a6', item(find, key), 'checked');
    expect(measures(find)).toEqual([100, 50, '2 of 4 checked OK']);
    expect(measures(applyDocReview(find, 'sample-a6', item(find, 'medicare'), 'flagged', 'Blurry'))).toEqual([100, 25, '1 of 4 checked OK']);
  });
  it('removing or waiving a document takes it out of the total', () => {
    let find = requested(); find = applyDocReview(find, 'sample-a6', item(find, 'medicare'), 'checked');
    expect(measures(applyDocRemoval(find, 'sample-a6', item(find, 'income_statement'), 'Sample'))).toEqual([100, 33, '1 of 3 checked OK']);
    expect(measures(applyDocReview(find, 'sample-a6', item(find, 'income_statement'), 'waived'))).toEqual([100, 33, '1 of 3 checked OK']);
  });
  it('an unfinished fact find shows its own figure, the same before and after documents, and never 100%', () => {
    const find = sampleFactFinds()[1]; expect(measures(find)).toEqual([50, null, 'Not requested']);
    expect(measures(applyRequest(find, { 'sample-a2': { items: ['medicare'], custom: [] } }, 'Sample').find)).toEqual([50, 0, '0 of 1 checked OK']);
    const last = { ...find, fact_find_applicants: [{ ...find.fact_find_applicants[0], current_step: 6 }] }; expect(factFindPercent(last)).toBe(95); expect(factFindPercent(sampleFactFinds()[0])).toBe(0);
  });
  it('adds documents requested on the deal, leaves out ones never sent, and never rounds up to 100%', () => {
    expect(dealDocuments(requested(), [requestedStatus({ status: 'approved', requested_at: '2026-12-01' }), requestedStatus({ status: 'approved' })])).toMatchObject({ total: 5, checked: 1, notSent: 1 });
    expect(brokerSummary([...Array(299).fill('checked'), 'not_uploaded']).percent).toBe(99);
  });
});
describe('every screen shows the same two figures for one client', () => {
  const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
  const board = (view: string) => { localStorage.setItem('crm.onboarding.view', JSON.stringify(view)); wrap(<OnboardingBoard deals={sampleOnboardingLeads() as never} allDeals={[]} wipStatuses={[{ name: 'pending_documents', label: 'Pending Documents', dashboard: 'onboarding', display_order: 1 }] as never} loading={false} onOpenDeal={vi.fn()} onOpenFile={vi.fn()} onMoveDeal={vi.fn()} onDealsChanged={vi.fn()} />); };
  const read = (root: HTMLElement) => ['fact-find-progress', 'documents-progress'].map(id => within(root).getByTestId(id).textContent);
  it('card, list row, deal file and documents view agree', async () => {
    const want = ['Fact find100%Completed', 'Documents25%2 of 8 checked OK · 2 to check'];
    board('board'); expect(read((await screen.findAllByTestId('kanban-card')).find(card => card.dataset.deal === 'sample-lead-ob-4')!)).toEqual(want); cleanup();
    board('list'); expect(read((await screen.findAllByTestId('onboarding-row')).find(row => row.dataset.deal === 'sample-lead-ob-4')!)).toEqual(want); expect(document.body.textContent).not.toContain('% complete'); cleanup();
    wrap(<DealDocumentChecklist leadId="sample-lead-ob-4" isPreviewMode />); expect(within(await screen.findByTestId('deal-documents-summary')).getByTestId('documents-progress').textContent).toBe(want[1]); expect(screen.queryByTestId('fact-find-progress')).toBeNull(); expect(screen.getByTestId('documents-count').textContent).toBe('Documents 25% · 2 of 8 checked OK'); cleanup();
    const find = sampleFactFinds()[3]; wrap(<BrokerDocuments find={find} applicant={find.fact_find_applicants[0]} />); expect(screen.getByTestId('documents-count').textContent).toBe('Documents 25% · 2 of 8 checked OK');
  });
});
