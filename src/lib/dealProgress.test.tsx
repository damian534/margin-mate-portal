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
import { WaitingOn } from '@/components/standalone-fact-find/FactFindWaitingOn';
import { FactFindDocuments } from '@/components/standalone-fact-find/FactFindDocuments';
import { applyDocRemoval, applyDocReview, brokerSummary, clientDocState, type BrokerStatus } from './brokerDocuments';
import { applicantDocuments, awaitingDocuments, journeyStage, type FactFindRow } from './factFindBroker';
import { applyRequest } from './factFindRequest';
import { dealDocuments, documentsDisplay, documentsLabel, factFindPercent, requestedStatus } from './dealProgress';
import { sampleFactFinds } from './factFindSamples';
import { sampleOnboardingLeads } from './leadSamples';

afterEach(() => { cleanup(); localStorage.clear(); });
const measures = (find: FactFindRow) => { const docs = dealDocuments(find); return [factFindPercent(find), documentsDisplay(docs).percent, documentsLabel(docs)]; };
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
  it('uploads awaiting check count as uploaded, and checks are counted apart', () => {
    let find = requested(); expect(measures(find)).toEqual([100, 50, '2 of 4 uploaded, 0 checked']); expect(dealDocuments(find).toCheck).toBe(2);
    for (const key of ['medicare', 'payslip_recent']) find = applyDocReview(find, 'sample-a6', item(find, key), 'checked');
    expect(measures(find)).toEqual([100, 50, '2 of 4 uploaded, 2 checked']);
    expect(measures(applyDocReview(find, 'sample-a6', item(find, 'medicare'), 'flagged', 'Blurry'))).toEqual([100, 25, '1 of 4 uploaded, 1 checked']);
  });
  it('removing or waiving a document takes it out of the total', () => {
    let find = requested(); find = applyDocReview(find, 'sample-a6', item(find, 'medicare'), 'checked');
    expect(measures(applyDocRemoval(find, 'sample-a6', item(find, 'income_statement'), 'Sample'))).toEqual([100, 67, '2 of 3 uploaded, 1 checked']);
    expect(measures(applyDocReview(find, 'sample-a6', item(find, 'income_statement'), 'waived'))).toEqual([100, 67, '2 of 3 uploaded, 1 checked']);
  });
  it('an unfinished fact find shows its own figure, the same before and after documents, and never 100%', () => {
    const find = sampleFactFinds()[1]; expect(measures(find)).toEqual([50, null, 'Not requested']);
    expect(measures(applyRequest(find, { 'sample-a2': { items: ['medicare'], custom: [] } }, 'Sample').find)).toEqual([50, 0, '0 of 1 uploaded, 0 checked']);
    const last = { ...find, fact_find_applicants: [{ ...find.fact_find_applicants[0], current_step: 6 }] }; expect(factFindPercent(last)).toBe(95); expect(factFindPercent(sampleFactFinds()[0])).toBe(0);
  });
  it('adds documents requested on the deal, leaves out ones never sent, and never rounds up to 100%', () => {
    expect(dealDocuments(requested(), [requestedStatus({ status: 'approved', requested_at: '2026-12-01' }), requestedStatus({ status: 'approved' })])).toMatchObject({ total: 5, checked: 1, notSent: 1 });
    expect(brokerSummary([...Array(299).fill('checked'), 'not_uploaded']).percent).toBe(99);
  });
});
describe('uploaded and checked are shown apart', () => {
  const list = (checked: number, awaiting: number, missing: number, ...rest: BrokerStatus[]): BrokerStatus[] => [...Array(checked).fill('checked'), ...Array(awaiting).fill('awaiting_check'), ...Array(missing).fill('not_uploaded'), ...rest];
  const show = (statuses: BrokerStatus[]) => { cleanup(); render(<SplitProgress only="documents" documents={brokerSummary(statuses)} />);
    const width = (id: string) => screen.queryByTestId(id)?.style.width ?? null; const bar = screen.getByRole('progressbar');
    return { text: screen.getByTestId('documents-progress').textContent, green: width('bar-checked'), amber: width('bar-awaiting'), said: bar.getAttribute('aria-valuetext'), now: bar.getAttribute('aria-valuenow'), legend: !!screen.queryByTestId('documents-legend') }; };
  it('nothing uploaded is 0% with an empty bar', () => expect(show(list(0, 0, 4))).toEqual({ text: 'Documents0% uploaded0 of 4 uploaded, 0 checked', green: null, amber: null, now: '0', said: '0 of 4 uploaded, 0 checked OK, 0 awaiting check, 4 not yet uploaded', legend: false }));
  it('uploads awaiting check read as uploaded, never as 0%, and never green', () => {
    const shown = show(list(0, 8, 7)); expect(shown.text).toContain('53% uploaded8 of 15 uploaded, 0 checked'); expect(shown).toMatchObject({ green: null, now: '53', legend: true, said: '8 of 15 uploaded, 0 checked OK, 8 awaiting check, 7 not yet uploaded' }); expect(parseFloat(shown.amber!)).toBeCloseTo(53.33, 1);
    expect(show(list(0, 4, 0))).toMatchObject({ green: null, amber: '100%' }); expect(documentsDisplay(brokerSummary(list(0, 4, 0)))).toMatchObject({ percent: 100, complete: false });
  });
  it('partly checked splits the bar, and only everything checked is fully green', () => {
    expect(show(list(1, 1, 2))).toMatchObject({ green: '25%', amber: '25%' }); expect(show(list(3, 1, 0))).toMatchObject({ green: '75%', amber: '25%' });
    expect(show(list(4, 0, 0))).toMatchObject({ green: '100%', amber: null }); expect(documentsDisplay(brokerSummary(list(4, 0, 0))).complete).toBe(true); expect(documentsDisplay(brokerSummary(list(3, 1, 0))).complete).toBe(false);
  });
  it('a declined document is not uploaded and says it needs re-upload', () => { const shown = show(list(1, 0, 0, 'reupload')); expect(shown.text).toContain('50% uploaded1 of 2 uploaded, 1 checked · 1 needs re-upload'); expect(shown.said).toContain('1 needs re-upload'); });
  it('waived and unsent are left out, and nothing to measure is a dash', () => {
    expect(show(list(0, 1, 1, 'waived', 'not_sent')).text).toContain('50% uploaded1 of 2 uploaded'); expect(show([]).text).toBe('Documents—Not requested'); expect(show(['not_sent']).text).toBe('Documents—Not requested'); expect(show(['waived'])).toMatchObject({ text: 'Documents—None needed — all waived', now: null });
  });
  it('rounding never hides an upload or a missing document', () => { expect(documentsDisplay(brokerSummary(list(0, 1, 299))).percent).toBe(1); expect(documentsDisplay(brokerSummary(list(0, 299, 1))).percent).toBe(99); });

  const all = () => { const find = requested(); const person = find.fact_find_applicants[0]; const copy = (key: string) => ({ ...person.document_requests![0], id: `r-${key}`, name: key, fact_find_item: key });
    return { ...find, stage: null, fact_find_applicants: [{ ...person, document_requests: ['medicare', 'payslip_recent', 'income_statement', 'bank_statements'].map(copy) }] } as FactFindRow; };
  const check = (find: FactFindRow) => ['medicare', 'payslip_recent', 'income_statement', 'bank_statements'].reduce((next, key) => applyDocReview(next, 'sample-a6', item(next, key), 'checked'), find);
  it('a joint deal adds both applicants together while each keeps their own count', () => {
    const one = requested(); const [first] = one.fact_find_applicants; const second = { ...first, id: 'sample-b', name: 'Second Sample', display_order: 1, document_requests: [{ ...first.document_requests![0], id: 'r-b', status: 'approved' }] };
    const joint = { ...one, fact_find_applicants: [first, second] } as FactFindRow;
    expect(documentsLabel(dealDocuments(joint))).toBe('3 of 8 uploaded, 1 checked'); expect(documentsDisplay(dealDocuments(joint)).percent).toBe(38);
    render(<WaitingOn applicant={first} purpose={joint.doc_purpose} dense />); expect(screen.getByTestId('documents-count').textContent).toBe('Documents: 2 of 4 uploaded, 0 checked'); cleanup();
    render(<WaitingOn applicant={second} purpose={joint.doc_purpose} dense />); expect(screen.getByTestId('documents-count').textContent).toBe('Documents: 1 of 4 uploaded, 1 checked');
  });
  it('everything uploaded but unchecked does not make the deal Documents complete', () => {
    const find = all(); expect(measures(find)).toEqual([100, 100, '4 of 4 uploaded, 0 checked']); expect(awaitingDocuments(find)).toBe(true); expect(journeyStage(find)).toBe('documents_requested');
    render(<WaitingOn applicant={find.fact_find_applicants[0]} purpose={find.doc_purpose} dense />); expect(screen.getByTestId('all-uploaded').textContent).toBe('Everything uploaded — 4 awaiting check'); expect(document.body.textContent).not.toContain('Nothing outstanding');
    expect(journeyStage(check(find))).toBe('documents_complete');
  });
  it('the client’s own page separates checked from uploaded and says All done only once all are checked', () => {
    const page = (find: FactFindRow) => { cleanup(); render(<FactFindDocuments demo={false} token="t" answers={{} as never} signed={{ name: null, at: '2026-12-26T00:00:00Z' }} business="Margin" initial={clientDocState(find, find.fact_find_applicants[0]) as never} team={[]} onDemoChange={() => undefined} onRestartDemo={() => undefined} />); return screen.getByTestId('doc-progress').textContent; };
    const find = all(); expect(page(applyDocReview(find, 'sample-a6', item(find, 'medicare'), 'checked'))).toContain('4 of 4 uploaded, 1 checked'); expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Everything is uploaded. Thank you.'); expect(screen.getAllByLabelText('Uploaded, waiting to be checked')).toHaveLength(3); expect(screen.getAllByLabelText('Checked')).toHaveLength(1);
    expect(page(applyDocReview(find, 'sample-a6', item(find, 'medicare'), 'flagged', 'Blurry'))).toContain('3 of 4 uploaded, 0 checked · 1 needs re-upload'); expect(page(applyDocReview(find, 'sample-a6', item(find, 'medicare'), 'waived'))).toContain('3 of 3 uploaded');
    expect(page(check(find))).toContain('4 of 4 uploaded, 4 checked'); expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('All done. Thank you.');
  });
});
describe('every screen shows the same two figures for one client', () => {
  const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
  const board = (view: string) => { localStorage.setItem('crm.onboarding.view', JSON.stringify(view)); wrap(<OnboardingBoard deals={sampleOnboardingLeads() as never} allDeals={[]} wipStatuses={[{ name: 'pending_documents', label: 'Pending Documents', dashboard: 'onboarding', display_order: 1 }] as never} loading={false} onOpenDeal={vi.fn()} onOpenFile={vi.fn()} onMoveDeal={vi.fn()} onDealsChanged={vi.fn()} />); };
  const read = (root: HTMLElement) => ['fact-find-progress', 'documents-progress'].map(id => within(root).getByTestId(id).textContent);
  it('card, list row, deal file and documents view agree', async () => {
    const want = ['Fact find100%Completed', 'Documents50% uploaded4 of 8 uploaded, 2 checkedChecked OKAwaiting check'];
    board('board'); expect(read((await screen.findAllByTestId('kanban-card')).find(card => card.dataset.deal === 'sample-lead-ob-4')!)).toEqual(want); cleanup();
    board('list'); expect(read((await screen.findAllByTestId('onboarding-row')).find(row => row.dataset.deal === 'sample-lead-ob-4')!)).toEqual(want); expect(document.body.textContent).not.toContain('% complete'); cleanup();
    wrap(<DealDocumentChecklist leadId="sample-lead-ob-4" isPreviewMode />); expect(within(await screen.findByTestId('deal-documents-summary')).getByTestId('documents-progress').textContent).toBe(want[1]); expect(screen.queryByTestId('fact-find-progress')).toBeNull(); expect(screen.getByTestId('documents-count').textContent).toBe('Documents 50% uploaded · 4 of 8 uploaded, 2 checked'); cleanup();
    const find = sampleFactFinds()[3]; wrap(<BrokerDocuments find={find} applicant={find.fact_find_applicants[0]} />); expect(screen.getByTestId('documents-count').textContent).toBe('Documents 50% uploaded · 4 of 8 uploaded, 2 checked');
  });
});
