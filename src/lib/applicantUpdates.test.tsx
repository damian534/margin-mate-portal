// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { sampleFactFinds } from './factFindSamples';
import { applyRequest } from './factFindRequest';
import type { FactFindRow } from './factFindBroker';
import { BrokerDocuments } from '@/components/standalone-fact-find/BrokerDocuments';
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), invoke: vi.fn(), row: null as unknown }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: mocks.row, error: null }) }) }) }), rpc: (...args: unknown[]) => mocks.rpc(...args), functions: { invoke: mocks.invoke } } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
const A = 'sample-a6'; const B = 'sample-a7';
/** The sample joint deal with Medicare asked of both, already emailed. */
const joint = (): FactFindRow => { const pick = { items: ['medicare'], custom: [] }; const find = applyRequest(sampleFactFinds()[5], { [A]: pick, [B]: pick }, 'TEST').find; return { ...find, fact_find_applicants: find.fact_find_applicants.map(person => ({ ...person, doc_updates: {} })) }; };
const show = (find = joint()) => { const people = find.fact_find_applicants; mocks.row = people[1]; const reload = vi.fn(); render(<>{people.map(person => <div key={person.id} data-testid={person.id}><BrokerDocuments find={find} applicant={person} onChanged={reload} /></div>)}</>); return reload; };
beforeEach(() => { mocks.rpc.mockResolvedValue({ data: { changed: true }, error: null }); mocks.invoke.mockResolvedValue({ data: { ok: true }, error: null }); });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('one applicant’s own document actions', () => {
  it('“Request more documents” saves straight away, for that applicant only, and emails nobody', async () => {
    const reload = show(); fireEvent.click(within(screen.getByTestId(B)).getByTestId('request-more')); const dialog = await screen.findByTestId('request-more-dialog');
    expect(dialog.textContent).toContain('Request more documents from Gia Review (Sample)');
    fireEvent.change(within(dialog).getByLabelText('Document name'), { target: { value: 'TEST gift letter' } }); fireEvent.click(within(dialog).getByTestId('save-document'));
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledTimes(1)); const [name, sent] = mocks.rpc.mock.calls[0];
    expect(name).toBe('fact_find_request_documents'); expect(sent._requests).toHaveLength(1); expect(sent._requests[0]).toMatchObject({ applicant_id: B, items: ['medicare', expect.stringMatching(/^custom_/)], custom: [{ name: 'TEST gift letter', section: 'Additional' }] });
    expect((await within(dialog).findByTestId('more-saved')).textContent).toContain('Not emailed yet'); await waitFor(() => expect(reload).toHaveBeenCalled()); expect(mocks.invoke).not.toHaveBeenCalled();
  });
  it('someone with no request yet is asked for that one document, not the suggested ID as well', async () => {
    const find = sampleFactFinds()[5]; show(find); fireEvent.click(within(screen.getByTestId(B)).getByTestId('request-more')); const dialog = await screen.findByTestId('request-more-dialog');
    fireEvent.change(within(dialog).getByLabelText('Document name'), { target: { value: 'TEST letter' } }); fireEvent.click(within(dialog).getByTestId('save-document'));
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalled()); expect(mocks.rpc.mock.calls[0][1]._requests[0].items).toEqual([expect.stringMatching(/^custom_/)]);
  });
  it('a name typed but not added is pointed out before the window closes', async () => {
    show(); fireEvent.click(within(screen.getByTestId(B)).getByTestId('request-more')); const dialog = await screen.findByTestId('request-more-dialog');
    fireEvent.change(within(dialog).getByLabelText('Document name'), { target: { value: 'TEST letter' } }); fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(within(dialog).getByRole('alert').textContent).toContain('has not been added yet'); expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it('declining offers to ask for it again, which only adds it to the pending updates', async () => {
    show(); fireEvent.click(within(within(screen.getByTestId(A)).getByTestId('broker-doc-passport')).getByRole('button', { name: 'Decline' })); const dialog = await screen.findByTestId('decline-dialog');
    expect(within(dialog).getByRole('checkbox', { name: /Ask Frankie to re-upload/ })).toHaveAttribute('aria-checked', 'true');
    fireEvent.change(within(dialog).getByLabelText('Reason the client will see'), { target: { value: 'Blurry' } }); fireEvent.click(within(dialog).getByRole('button', { name: 'Decline document' }));
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('fact_find_ask_reupload', { _applicant_id: A, _item: 'passport', _on: true }));
    expect(mocks.invoke.mock.calls.map(call => [call[0], call[1].body.action])).toEqual([['fact-find', 'doc_review']]);
  });
  it('shows what is waiting, and the one send names and reaches only that applicant', async () => {
    const find = joint(); const gia = find.fact_find_applicants[1]; gia.doc_updates = { medicare: { at: '2027-01-02T00:00:00Z' } }; show(find);
    expect(within(screen.getByTestId(A)).getByTestId('send-updates')).toBeDisabled(); expect(within(screen.getByTestId(B)).getByTestId('updates-summary').textContent).toBe('1 new document — not sent yet');
    mocks.invoke.mockResolvedValue({ data: { ok: true, from: 'TEST Broker', to: 'gia@example.com', subject: 'Docs', body: 'Hi Gia,\n\n• Medicare card\n\n{{secure_link}}', held: [], logged: true }, error: null });
    fireEvent.click(within(screen.getByTestId(B)).getByTestId('send-updates')); const dialog = await screen.findByTestId('send-updates-dialog'); expect(within(dialog).getByRole('heading').textContent).toBe('Send updates to Gia Review (Sample)');
    expect((await within(dialog).findByTestId('updates-to')).textContent).toContain('gia@example.com'); expect(mocks.invoke.mock.calls.map(call => call[1].body.action)).toEqual(['update_preview']);
    fireEvent.click(within(dialog).getByTestId('confirm-updates')); await waitFor(() => expect(screen.queryByTestId('send-updates-dialog')).toBeNull());
    expect(mocks.invoke.mock.calls.at(-1)).toEqual(['send-connect-email', { body: { action: 'update_send', fact_find_id: 'sample-6', applicant_id: B, to: 'gia@example.com', body: 'Hi Gia,\n\n• Medicare card\n\n{{secure_link}}' } }]);
  });
});
