// @vitest-environment happy-dom
// MIR has its own tab, kept apart from client documents (Damian, 2 Jan 2027). Made-up data only.
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { documentsOnLink } from '../../supabase/functions/_shared/documentRecipients';
import { sampleDealDocuments } from './factFindSamples';
import { mirBatches, mirStatus } from './mirRequests';
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: vi.fn(), rpc: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: null }) }));
import { DocumentCollectionPanel } from '@/components/factfind/DocumentCollectionPanel';
afterEach(cleanup);
const { mir } = sampleDealDocuments('sample-lead-ob-11');

describe('lender requests', () => {
  it('groups each request newest first, with its lender, due date, supplied count and status', () => {
    expect(mirBatches(mir.documents, mir.requests).map(row => [row.lender, !!row.dueDate, row.supplied, row.documents.length, row.status.label])).toEqual([['Sample Mutual', true, 0, 1, 'Waiting on client'], ['Sample Bank', true, 1, 2, '1 awaiting check'], ['Sample Credit Union', true, 0, 1, 'Waiting on client'], ['Sample Building Society', false, 1, 1, 'All approved']]);
    expect(mirStatus([{ status: 'pending', requested_at: 'x' }]).label).toBe('Waiting on client'); expect(mirStatus([{ status: 'rejected', requested_at: 'x' }, { status: 'uploaded', requested_at: 'x' }]).key).toBe('rejected');
  });
  it('still shows an older lender document whose request was not recorded, without offering a resend', () => expect(mirBatches([{ ...mir.documents[0], mir_batch_id: null }] as never, [])[0]).toMatchObject({ saved: false, lender: null, documents: [expect.anything()] }));
  it('never appears among client documents, what is outstanding, or what can be asked for again', async () => {
    const seen = vi.fn(); render(<QueryClientProvider client={new QueryClient()}><DocumentCollectionPanel view="mir" leadId="sample-lead-ob-11" isPreviewMode primaryApplicantName="Jordan Joint (Sample)" primaryApplicantEmail="sample.ob11@example.com">{deal => { seen(deal); return null; }}</DocumentCollectionPanel></QueryClientProvider>);
    await waitFor(() => expect(screen.getAllByTestId('mir-request')).toHaveLength(4)); const deal = seen.mock.calls.at(-1)![0];
    expect(deal.docs.map((doc: { name: string }) => doc.name)).toEqual(['Car loan statement', 'Gift letter', 'Council rates notice']); expect(deal.needed.map((doc: { name: string }) => doc.name)).toEqual(['Car loan statement', 'Gift letter']); expect(deal.statuses(deal.docs)).toHaveLength(3);
    const first = screen.getAllByTestId('mir-request').find(card => card.dataset.lender === 'Sample Bank')!; expect(within(first).getByText('Updated payslip (last 4 weeks)')).toBeTruthy(); expect(within(first).getByRole('button', { name: 'Approve' })).toBeEnabled(); expect(within(first).getByRole('button', { name: 'Resend' })).toBeEnabled();
  });
});
describe('each person’s upload page', () => {
  const deal = [{ id: 'jordan', display_order: 0 }, { id: 'riley', display_order: 1 }]; const docs = [{ id: 'a', applicant_id: 'jordan' }, { id: 'b', applicant_id: 'riley' }, { id: 'was-shared', applicant_id: null }]; const on = (who: string | null) => documentsOnLink(deal, who, docs).map(doc => doc.id);
  it('lists only their own documents; one that was shared is the main applicant’s, so a link asking for it shows it', () => { expect(on('jordan')).toEqual(['a', 'was-shared']); expect(on('riley')).toEqual(['b']); });
  it('a link naming nobody is the main applicant’s, and someone no longer on the deal sees nothing of others', () => { expect(on(null)).toEqual(['a', 'was-shared']); expect(on('gone')).toEqual([]); expect(documentsOnLink([], null, docs.slice(2))).toHaveLength(1); });
});
