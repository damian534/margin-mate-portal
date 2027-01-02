// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
const m = vi.hoisted(() => ({ rpc: vi.fn(), previewUpdates: vi.fn(), sendUpdates: vi.fn(), previewDeal: vi.fn(), sendDeal: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: m.rpc, from: vi.fn(), auth: {} } }));
vi.mock('@/lib/connectEmailApi', async original => ({ ...(await original<object>()), previewUpdates: m.previewUpdates, sendUpdates: m.sendUpdates }));
vi.mock('@/lib/dealDocumentSend', async original => ({ ...(await original<object>()), previewDocumentEmail: m.previewDeal, sendDocumentEmail: m.sendDeal }));
import { ReRequestDialog } from '@/components/documents/ReRequestDialog';
import { documentPeople, neededDocuments, requestGroups, startsTicked } from './documentPeople';
import { sampleFactFinds } from './factFindSamples';
import { ConnectEmailError } from './connectEmailApi';

const find = sampleFactFinds().find(row => row.id === 'sample-11')!; const people = documentPeople(find.fact_find_applicants, [{ id: 'd1', name: 'Jordan Joint (Sample)', display_order: 0 }]);
const groups = requestGroups(people, neededDocuments(people, 'buying', [{ id: 'car', name: 'Car loan statement', status: 'rejected', rejection_reason: 'Too old', applicant_id: 'd1' }]).filter(startsTicked)); const copy = { id: 'd1', name: 'Jordan Joint (Sample)', email: 'j@example.com', count: 1, docIds: ['car'], payload: {} };
const open = () => { const onClose = vi.fn(); const onDealSent = vi.fn().mockResolvedValue(undefined); render(<ReRequestDialog open groups={groups} find={find} sample={false} copies={() => [copy]} onClose={onClose} onDealSent={onDealSent} />); return { onClose, onDealSent }; };
beforeEach(() => { vi.clearAllMocks(); m.rpc.mockResolvedValue({ error: null }); m.previewUpdates.mockImplementation(async (_: string, id: string) => ({ from: 'b', replyTo: null, to: id === 'sample-a11' ? 'j@example.com' : 'r@example.com', badEmail: null, subject: 's', body: `body ${id}`, held: [] })); m.previewDeal.mockResolvedValue({ to: 'j@example.com', name: 'J', subject: 's', html: '<p>x</p>' }); m.sendUpdates.mockResolvedValue({ logged: true }); m.sendDeal.mockResolvedValue({}); });
afterEach(cleanup);
describe('request selected', () => {
  it('lists the ticked documents and exactly one email per person, even across both lists; opening and cancelling save and send nothing', async () => {
    const { onClose } = open(); await waitFor(() => expect(screen.getAllByTestId('recipient')).toHaveLength(2)); expect(screen.getAllByTestId('re-request-item')).toHaveLength(3);
    expect(m.previewUpdates).toHaveBeenCalledWith('sample-11', 'sample-a11', { items: ['payslip_recent'], dealDocuments: ['car'] }); expect(m.previewUpdates).toHaveBeenCalledWith('sample-11', 'sample-a12', { items: ['passport'], dealDocuments: [] }); expect(m.previewDeal).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole('button', { name: 'Cancel' })); expect(onClose).toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled(); expect(m.sendUpdates).not.toHaveBeenCalled(); expect(m.sendDeal).not.toHaveBeenCalled();
  });
  it('says exactly who was not emailed, and a retry sends only to them without asking again twice', async () => {
    m.sendUpdates.mockImplementation(async (_: string, id: string) => { if (id === 'sample-a12' && m.sendUpdates.mock.calls.length < 3) throw new ConnectEmailError('Mailbox refused it.'); return { logged: true }; });
    const { onClose, onDealSent } = open(); await waitFor(() => expect(screen.getByTestId('re-request-send')).toBeEnabled()); fireEvent.click(screen.getByTestId('re-request-send'));
    await waitFor(() => expect(screen.getByTestId('re-request-send').textContent).toBe('Retry what’s left')); const rows = screen.getAllByTestId('recipient'); expect(rows.map(row => row.dataset.status)).toEqual(['sent', 'failed']); expect(within(rows[1]).getByText(/Mailbox refused it/)).toBeTruthy();
    expect(onDealSent).toHaveBeenCalledTimes(1); expect(onDealSent.mock.calls[0][2]).toEqual([{ ...copy, email: 'j@example.com' }]); expect(onClose).not.toHaveBeenCalled(); expect(m.rpc).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByTestId('re-request-send')); await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(m.sendUpdates.mock.calls.map(call => [call[1], call[2]])).toEqual([['sample-a11', { to: 'j@example.com', body: 'body sample-a11' }], ['sample-a12', { to: 'r@example.com', body: 'body sample-a12' }], ['sample-a12', { to: 'r@example.com', body: 'body sample-a12' }]]); expect(m.sendDeal).not.toHaveBeenCalled(); expect(new Set(m.sendUpdates.mock.calls.map(call => call[3].attemptId)).size).toBe(1); expect(m.rpc).toHaveBeenCalledTimes(2);
  });
});
