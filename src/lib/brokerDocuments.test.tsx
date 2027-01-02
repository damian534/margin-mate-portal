// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { FactFindRow } from './factFindBroker';
import { applicantDocuments, auditTrail } from './factFindBroker';
import { applyDocRemoval, applyDocReview, clientDocState } from './brokerDocuments';
import { applyRequest } from './factFindRequest';
import { sampleFactFinds } from './factFindSamples';
import { dealChecklistKeys } from '../../supabase/functions/_shared/factFindDocuments';
import { outstandingDocuments } from '../../supabase/functions/_shared/factFindChase';

const mocks = vi.hoisted(() => ({ calls: [] as unknown[], rpc: vi.fn(), updates: [] as { table: string; values: Record<string, unknown> }[], deletes: [] as string[], storageRemoved: vi.fn(), docs: [] as Record<string, unknown>[], files: [] as Record<string, unknown>[], fetch: vi.fn() }));
vi.mock('@/lib/factFindApi', () => ({ factFindCall: async (body: unknown) => { mocks.calls.push(body); return { ok: true }; } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock('@/integrations/supabase/client', () => {
  const from = (table: string) => {
    const data = () => table === 'document_requests' ? mocks.docs : table === 'document_request_files' ? mocks.files : [];
    const chain: Record<string, unknown> = { then: (done: (value: unknown) => unknown) => Promise.resolve({ data: data(), error: null }).then(done) };
    for (const name of ['select', 'eq', 'is', 'in', 'order', 'limit', 'insert']) chain[name] = () => chain;
    chain.maybeSingle = chain.single = async () => ({ data: null, error: null });
    chain.update = (values: Record<string, unknown>) => { mocks.updates.push({ table, values }); return chain; };
    chain.delete = () => { mocks.deletes.push(table); return chain; };
    return chain;
  };
  return { supabase: { from, rpc: (...args: unknown[]) => mocks.rpc(...args), auth: { getUser: async () => ({ data: { user: { id: 'staff-1' } } }), getSession: async () => ({ data: { session: null } }) }, storage: { from: () => ({ remove: mocks.storageRemoved, createSignedUrl: async () => ({ data: { signedUrl: 'https://private.example/one-minute' }, error: null }) }) } } };
});
import { BrokerDocuments } from '@/components/standalone-fact-find/BrokerDocuments';
import { FactFindDocuments } from '@/components/standalone-fact-find/FactFindDocuments';
import { DocumentCollectionPanel } from '@/components/factfind/DocumentCollectionPanel';

vi.stubGlobal('fetch', mocks.fetch);
afterEach(() => { cleanup(); vi.clearAllMocks(); mocks.calls.length = 0; mocks.updates.length = 0; mocks.deletes.length = 0; mocks.docs = []; mocks.files = []; });

/** A made-up client with a payslip and Medicare card sent, two items outstanding, under a broker request. */
const dummy = (): FactFindRow => {
  const find = sampleFactFinds()[5]; const person = find.fact_find_applicants[0];
  const file = (key: string, name: string) => ({ id: `r-${key}`, name, fact_find_item: key, status: 'uploaded', uploaded_at: '2026-12-28T00:00:00Z', document_request_files: [{ id: `f-${key}`, file_name: `${key}.pdf`, file_path: `d/${key}.pdf`, uploaded_at: '2026-12-28T00:00:00Z' }] });
  return applyRequest({ ...find, fact_find_applicants: [{ ...person, document_requests: [file('medicare', 'Medicare card'), file('payslip_recent', 'Most recent payslip')] }] }, { 'sample-a6': { items: ['medicare', 'payslip_recent', 'income_statement', 'bank_statements'], custom: [] } }, 'Sample Broker', '2026-12-27T00:00:00Z').find;
};
const line = (find: FactFindRow, key: string) => applicantDocuments(find.fact_find_applicants[0], find.doc_purpose)!.lines.find(entry => entry.item.key === key)!;
const progress = (find: FactFindRow) => { const d = applicantDocuments(find.fact_find_applicants[0], find.doc_purpose)!; return [d.complete, d.total]; };
const clientPage = (find: FactFindRow) => render(<FactFindDocuments demo={false} token="t" answers={{} as never} signed={{ name: null, at: '2026-12-26T00:00:00Z' }} business="Margin" initial={clientDocState(find, find.fact_find_applicants[0]) as never} team={[]} onDemoChange={() => undefined} onRestartDemo={() => undefined} />);
function Broker({ start, seen }: { start: FactFindRow; seen: (find: FactFindRow) => void }) { const [find, setFind] = useState(start); seen(find); return <BrokerDocuments find={find} applicant={find.fact_find_applicants[0]} onSample={change => setFind(change)} />; }

describe('broker view of the client’s document page', () => {
  it('lists the same groups, documents, order and instructions as the client page', () => {
    const find = dummy(); clientPage(find);
    const client = screen.getAllByTestId('doc-group').map(group => [group.dataset.group, within(group).getAllByRole('heading', { level: 3 }).map(h => [h.textContent, h.parentElement!.parentElement!.querySelector('p')?.textContent])]);
    cleanup(); render(<BrokerDocuments find={find} applicant={find.fact_find_applicants[0]} />);
    const broker = screen.getAllByTestId('broker-doc-group').map(group => [group.dataset.group, within(group).getAllByRole('heading', { level: 5 }).map(h => [h.textContent, h.parentElement!.nextElementSibling?.textContent])]);
    expect(broker).toEqual(client); expect(broker.length).toBeGreaterThan(1);
    expect(screen.getByTestId('documents-count').textContent).toBe('Documents 50% uploaded · 2 of 4 uploaded, 0 checked');
  });
  it('offers only Remove (never Approve or Decline) while nothing is uploaded', () => {
    render(<BrokerDocuments find={dummy()} applicant={dummy().fact_find_applicants[0]} />);
    const row = within(screen.getByTestId('broker-doc-income_statement'));
    expect(row.getByText('Not uploaded')).toBeTruthy(); expect(row.queryByRole('button', { name: 'Approve' })).toBeNull(); expect(row.queryByRole('button', { name: 'Decline' })).toBeNull(); expect(row.getByRole('button', { name: 'Remove' })).toBeTruthy();
  });
  it('approve, decline with a reason and remove update the broker list and what the client reads, keeping every file and sending nothing', async () => {
    let now = dummy(); render(<Broker start={now} seen={find => { now = find; }} />);
    const row = (key: string) => within(screen.getByTestId(`broker-doc-${key}`));
    fireEvent.click(row('medicare').getByRole('button', { name: 'Approve' }));
    expect(row('medicare').getByText('Checked OK')).toBeTruthy(); expect(screen.getByTestId('documents-count').textContent).toContain('2 of 4 uploaded, 1 checked');
    fireEvent.click(row('payslip_recent').getByRole('button', { name: 'Decline' }));
    fireEvent.change(screen.getByLabelText('Reason the client will see'), { target: { value: 'Page 2 is missing' } }); fireEvent.click(screen.getByRole('button', { name: 'Decline document' }));
    expect(row('payslip_recent').getByText('Declined — needs re-upload')).toBeTruthy(); expect(row('payslip_recent').getByText('Declined: Page 2 is missing')).toBeTruthy(); expect(row('payslip_recent').getByText(/payslip_recent\.pdf/)).toBeTruthy();
    expect(screen.getByTestId('documents-count').textContent).toBe('Documents 25% uploaded · 1 of 4 uploaded, 1 checked');
    const before = now; fireEvent.click(row('medicare').getByRole('button', { name: 'Remove' }));
    expect(screen.getByTestId('remove-dialog').textContent).toContain('Remove “Medicare card” for Frankie Review (Sample)?');
    fireEvent.click(within(screen.getByTestId('remove-dialog')).getByRole('button', { name: 'Cancel' })); expect(now).toBe(before);
    await waitFor(() => expect(screen.queryByTestId('remove-dialog')).toBeNull());
    fireEvent.click(row('medicare').getByRole('button', { name: 'Remove' })); fireEvent.click(screen.getByRole('button', { name: 'Remove request' }));
    await waitFor(() => expect(screen.queryByTestId('broker-doc-medicare')).toBeNull());
    expect(screen.getByTestId('documents-count').textContent).toBe('Documents 0% uploaded · 0 of 3 uploaded, 0 checked');
    expect(within(screen.getByTestId('removed-requests')).getByText(/medicare\.pdf/)).toBeTruthy();
    expect(auditTrail(now).some(event => event.text.includes('Document request removed — removed Medicare card — by Sample Broker · 1 uploaded file kept'))).toBe(true);
    expect(mocks.calls).toEqual([]); expect(mocks.rpc).not.toHaveBeenCalled();
    cleanup(); clientPage(now);
    expect(screen.queryByTestId('doc-item-medicare')).toBeNull(); expect(screen.getByTestId('doc-flagged').textContent).toBe('Please send this again: Page 2 is missing'); expect(screen.getByTestId('doc-progress').textContent).toContain('0 of 3');
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it('saves a removal only through the checked database action', async () => {
    mocks.rpc.mockResolvedValue({ data: { changed: true }, error: null }); const find = dummy();
    render(<BrokerDocuments find={find} applicant={find.fact_find_applicants[0]} />);
    fireEvent.click(within(screen.getByTestId('broker-doc-medicare')).getByRole('button', { name: 'Remove' })); fireEvent.click(screen.getByRole('button', { name: 'Remove request' }));
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('fact_find_remove_document', { _applicant_id: 'sample-a6', _key: 'medicare' })); expect(mocks.calls).toEqual([]);
  });
});
describe('a removed request', () => {
  const removed = () => applyDocRemoval(dummy(), 'sample-a6', line(dummy(), 'income_statement').item, 'Sample Broker');
  it('is no longer chased and does not let an older duplicate request take its place', () => {
    const names = (find: FactFindRow) => outstandingDocuments(find as never)[0].names;
    expect(names(dummy())).toContain('2025 income statement'); expect(names(removed())).not.toContain('2025 income statement');
    expect(dealChecklistKeys('buying', removed().fact_find_applicants as never)[0]).toContain('income_statement');
  });
  it('can be asked for again from scratch, without the old file counting', () => {
    const gone = applyDocRemoval(dummy(), 'sample-a6', line(dummy(), 'medicare').item, 'Sample Broker'); expect(progress(gone)).toEqual([1, 3]);
    const again = applyRequest(gone, { 'sample-a6': { items: ['medicare', 'payslip_recent', 'income_statement', 'bank_statements'], custom: [] } }, 'Sample Broker').find;
    expect(line(again, 'medicare')).toMatchObject({ files: [] }); expect(progress(again)).toEqual([1, 4]); expect(again.fact_find_applicants[0].doc_request!.removed).toEqual([]);
  });
  it('comes off an older automatic checklist without changing the rest of it', () => {
    const old = sampleFactFinds()[3]; const target = line(old, 'contract_of_sale'); const next = applyDocRemoval(old, 'sample-a4', target.item, 'Sample Broker');
    expect(progress(next)).toEqual([progress(old)[0], progress(old)[1] - 1]); expect(next.fact_find_applicants[0].doc_mode).toBe(old.fact_find_applicants[0].doc_mode);
  });
  it('keeps the file when a document is declined', () => expect(line(applyDocReview(dummy(), 'sample-a6', line(dummy(), 'medicare').item, 'flagged', 'Blurry'), 'medicare').files).toHaveLength(1));
});
describe('documents requested on the deal', () => {
  const saved = { id: 'q1', lead_id: 'd1', name: 'Most recent payslip', description: 'Showing year to date', status: 'uploaded', file_path: 'd1/q1/p.pdf', file_name: 'p.pdf', file_size: 10, uploaded_at: '2026-12-20T00:00:00Z', rejection_reason: null, created_at: '2026-12-01T00:00:00Z', applicant_id: null, section: 'Income', requested_at: '2026-12-02T00:00:00Z' };
  const show = async () => { mocks.docs = [saved]; mocks.files = []; render(<QueryClientProvider client={new QueryClient()}><DocumentCollectionPanel leadId="d1" isPreviewMode={false} primaryApplicantName="Dana Dummy" /></QueryClientProvider>); fireEvent.click(await screen.findByRole('button', { name: /^All/ })); return screen.findByTestId('deal-doc-q1'); };
  it('removes a request by marking it, never deleting the record or its file, and Cancel changes nothing', async () => {
    const row = await show(); expect(within(row).getByText(/p\.pdf/)).toBeTruthy(); expect(within(row).getByText('Uploaded — awaiting check')).toBeTruthy();
    fireEvent.click(within(row).getByRole('button', { name: 'Remove' })); fireEvent.click(within(screen.getByTestId('remove-dialog')).getByRole('button', { name: 'Cancel' })); expect(mocks.updates).toEqual([]);
    await waitFor(() => expect(screen.queryByTestId('remove-dialog')).toBeNull());
    fireEvent.click(within(row).getByRole('button', { name: 'Remove' })); fireEvent.click(screen.getByRole('button', { name: 'Remove request' }));
    await waitFor(() => expect(mocks.updates).toEqual([{ table: 'document_requests', values: { removed_at: expect.any(String), removed_by: 'staff-1' } }]));
    expect(mocks.deletes).toEqual([]); expect(mocks.storageRemoved).not.toHaveBeenCalled(); expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it('declines with a required reason, keeping the file and sending nothing', async () => {
    const row = await show(); fireEvent.click(within(row).getByRole('button', { name: 'Decline' }));
    fireEvent.click(screen.getByRole('button', { name: 'Decline document' })); expect(mocks.updates).toEqual([]);
    fireEvent.change(screen.getByLabelText('Reason the client will see'), { target: { value: 'Too old' } }); fireEvent.click(screen.getByRole('button', { name: 'Decline document' }));
    await waitFor(() => expect(mocks.updates[0]?.values).toMatchObject({ status: 'rejected', rejection_reason: 'Too old', reviewed_by: 'staff-1' }));
    expect(mocks.deletes).toEqual([]); expect(mocks.storageRemoved).not.toHaveBeenCalled(); expect(mocks.fetch).not.toHaveBeenCalled();
  });
});
