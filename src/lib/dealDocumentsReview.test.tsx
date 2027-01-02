// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { sampleFactFinds } from './factFindSamples';
import { DealDocumentChecklist } from '@/components/standalone-fact-find/DealDocumentChecklist';
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), find: null as unknown, readError: null as unknown, invoke: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: () => ({ select: () => ({ eq: () => Object.assign(Promise.resolve({ data: (mocks.find as { fact_find_applicants?: unknown[] } | null)?.fact_find_applicants ?? [], error: null }), { maybeSingle: async () => ({ data: mocks.find, error: mocks.readError }) }) }) }), rpc: (...args: unknown[]) => mocks.rpc(...args), functions: { invoke: mocks.invoke } } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
const show = (sample = false, onSaved = vi.fn()) => render(<QueryClientProvider client={new QueryClient()}><DealDocumentChecklist leadId={sample ? 'sample-lead-ob-6' : 'TEST-deal'} isPreviewMode={sample} onSaved={onSaved} /></QueryClientProvider>);
afterEach(() => { cleanup(); vi.clearAllMocks(); mocks.readError = null; });
async function selectExtra() {
  const panel = await screen.findByTestId('request-panel');
  fireEvent.click(within(panel).getByTestId('edit-request'));
  const dialog = await screen.findByRole('dialog');
  const person = within(dialog).getAllByTestId('request-applicant')[0];
  fireEvent.click(within(person).getByTestId('preset-basic'));
  fireEvent.click(within(person).getByRole('button', { name: 'Add a document under Additional for Frankie Review (Sample)' }));
  fireEvent.change(within(person).getByLabelText('Document name'), { target: { value: 'TEST gift letter' } });
  fireEvent.click(within(person).getByTestId('add-custom'));
  expect(within(person).getByRole('checkbox', { name: /TEST gift letter/ })).toHaveAttribute('aria-checked', 'true');
  return dialog;
}
describe('editing the saved list, under Other tools', () => {
  it('selects paired applicant templates, ticks and adds a custom item on screen without sending or saving in sample mode', async () => {
    show(true);
    const dialog = await selectExtra();
    expect(within(dialog).getAllByTestId('request-applicant')).toHaveLength(2);
    fireEvent.click(within(dialog).getByTestId('confirm-request'));
    await waitFor(() => expect(screen.getByTestId('request-panel')).toHaveAttribute('data-requested', 'true'));
    expect(screen.getByTestId('deal-document-checklist').textContent).toContain('TEST gift letter');
    expect(mocks.rpc).not.toHaveBeenCalled(); expect(mocks.invoke).not.toHaveBeenCalled();
  });
  it('saves only the manual request through the existing checked action and refreshes the deal; never sends an email', async () => {
    mocks.find = sampleFactFinds()[5]; mocks.rpc.mockResolvedValue({ data: { changed: true, first: true, deal_moved: true }, error: null });
    const onSaved = vi.fn(); show(false, onSaved);
    const dialog = await selectExtra();
    fireEvent.click(within(dialog).getByTestId('confirm-request'));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith('fact_find_request_documents', expect.objectContaining({ _fact_find_id: 'sample-6', _requests: expect.arrayContaining([expect.objectContaining({ applicant_id: 'sample-a6', custom: expect.arrayContaining([expect.objectContaining({ name: 'TEST gift letter' })]) })]) }));
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
  it('adds one document under Identity for both applicants, with its note, and keeps it after saving and reopening', async () => {
    show(true); fireEvent.click(await screen.findByTestId('edit-request')); let dialog = await screen.findByRole('dialog');
    const people = () => within(dialog).getAllByTestId('request-applicant'); const extras = () => people().map(person => within(person).queryAllByRole('checkbox', { name: /TEST passport/ }).length);
    fireEvent.click(within(people()[0]).getByRole('button', { name: 'Add a document under Identity for Frankie Review (Sample)' }));
    fireEvent.click(within(people()[0]).getByTestId('add-custom')); expect(within(people()[0]).getByRole('alert').textContent).toBe('Give the document a name.');
    fireEvent.change(within(people()[0]).getByLabelText('Document name'), { target: { value: 'TEST passport' } }); fireEvent.change(within(people()[0]).getByLabelText('Note for the client (optional)'), { target: { value: 'Certified copy' } });
    fireEvent.click(within(people()[0]).getByRole('radio', { name: 'Both applicants' })); fireEvent.click(within(people()[0]).getByTestId('add-custom')); expect(extras()).toEqual([1, 1]);
    expect(within(people()[0]).getByText('Ticked on this list for Frankie Review (Sample) and Gia Review (Sample) — not saved yet.')).toBeTruthy();
    fireEvent.click(within(dialog).getByTestId('confirm-request')); await waitFor(() => expect(screen.getByTestId('request-panel')).toHaveAttribute('data-requested', 'true'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByTestId('edit-request')); dialog = await screen.findByRole('dialog'); expect(extras()).toEqual([1, 1]); expect(within(people()[1]).getByTestId('request-note').textContent).toBe('Note: Certified copy');
    expect(mocks.rpc).not.toHaveBeenCalled(); expect(mocks.invoke).not.toHaveBeenCalled();
  });
  it('cancel never writes or sends', async () => {
    mocks.find = sampleFactFinds()[5]; show(false);
    const dialog = await selectExtra(); fireEvent.click(within(dialog).getByRole('button', { name: /^Cancel$/ }));
    // Closing with unsaved changes asks first, and going back keeps them.
    expect((await screen.findByTestId('unsaved-request')).textContent).toContain('have not been saved'); fireEvent.click(screen.getByRole('button', { name: 'Go back' }));
    await waitFor(() => expect(screen.queryByTestId('unsaved-request')).toBeNull()); expect(within(screen.getByTestId('request-dialog')).getByRole('checkbox', { name: /TEST gift letter/ })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(within(dialog).getByRole('button', { name: /^Cancel$/ })); fireEvent.click(await screen.findByTestId('discard-request'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull()); expect(mocks.rpc).not.toHaveBeenCalled(); expect(mocks.invoke).not.toHaveBeenCalled();
  });
  it('a failed checklist read cannot look empty or expose request actions', async () => {
    mocks.readError = { message: 'TEST unavailable' }; show(false);
    await screen.findByRole('alert'); expect(screen.queryByTestId('request-panel')).toBeNull(); expect(screen.queryByTestId('deal-documents-empty')).toBeNull();
  });
  it('failed saves never publish a changed deal or send', async () => {
    mocks.find = sampleFactFinds()[5]; mocks.rpc.mockResolvedValue({ error: { code: '42501' }, data: null });
    const onSaved = vi.fn(); show(false, onSaved); const dialog = await selectExtra();
    fireEvent.click(within(dialog).getByTestId('confirm-request'));
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledTimes(1)); expect(onSaved).not.toHaveBeenCalled(); expect(mocks.invoke).not.toHaveBeenCalled();
  });
});
describe('Request documents — the one flow, before the fact find is completed too', () => {
  const email = () => mocks.invoke.mockImplementation(async (_name: string, { body }: { body: { action: string } }) => ({ error: null, data: body.action === 'prepare' ? { ok: true, from: 'TEST Staff <test@margin.com.au>', reply_to: 'test@margin.com.au', client_email: 'test-dummy@example.com', broker_name: 'TEST Staff', recipients: [{ applicant_id: 'sample-a1', name: 'Alex', first_name: 'Alex', email: 'test-dummy@example.com' }] } : { ok: true, sent: true, logged: true } }));
  const sends = () => mocks.invoke.mock.calls.filter(call => (call[1] as { body: { action: string } }).body.action === 'update_send').map(call => (call[1] as { body: Record<string, unknown> }).body);
  const choose = async () => {
    mocks.find = sampleFactFinds()[0]; email(); show(false); const button = await screen.findByTestId('header-request'); await waitFor(() => expect(button).toBeEnabled()); fireEvent.click(button);
    const flow = await screen.findByTestId('request-flow'); expect(within(flow).getByTestId('flow-review')).toBeDisabled(); // nothing ticked for staff
    fireEvent.click(within(flow).getByRole('checkbox', { name: /^Medicare card/ }));
    fireEvent.change(within(flow).getByLabelText('Document name'), { target: { value: 'TEST gift letter' } }); fireEvent.change(within(flow).getByLabelText('What should they send?'), { target: { value: 'Signed by both parents' } });
    fireEvent.click(within(flow).getByTestId('flow-review')); expect(within(flow).getByRole('alert').textContent).toContain('Press Add to include'); fireEvent.click(within(flow).getByTestId('flow-add-button'));
    fireEvent.click(within(flow).getByTestId('flow-review')); const review = await screen.findByTestId('re-request-dialog'); await waitFor(() => expect(within(review).getByTestId('re-request-send')).toBeEnabled()); return review;
  };
  it('reviews one template and one added document as Not sent yet with the exact email; Back keeps them and Cancel saves and sends nothing', async () => {
    const review = await choose(); expect(within(review).getAllByTestId('re-request-item').map(row => row.textContent)).toEqual(['Medicare cardNot sent yet', 'TEST gift letterNot sent yetSigned by both parents']);
    expect(within(review).getByTestId('re-request-preview').textContent).toContain('test-dummy@example.com'); expect(within(review).getByTestId('re-request-preview').textContent).toContain('TEST gift letter — Signed by both parents');
    fireEvent.click(within(review).getByTestId('review-back')); const flow = await screen.findByTestId('request-flow'); expect(within(flow).getByTestId('flow-total').textContent).toBe('2 chosen · not sent yet');
    fireEvent.click(within(flow).getByRole('button', { name: 'Cancel' })); await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull()); expect(mocks.rpc).not.toHaveBeenCalled(); expect(sends()).toEqual([]); expect(screen.queryByText('TEST gift letter')).toBeNull();
  });
  it('saves once and then sends exactly the reviewed email; a failed save sends nothing and can be retried', async () => {
    mocks.rpc.mockResolvedValueOnce({ error: { code: '42501' }, data: null }).mockResolvedValue({ data: { changed: true, first: true }, error: null }); const review = await choose();
    fireEvent.click(within(review).getByTestId('re-request-send')); expect((await within(review).findByRole('alert')).textContent).toContain('Nobody was emailed'); expect(sends()).toEqual([]);
    fireEvent.click(within(review).getByTestId('re-request-send')); await waitFor(() => expect(sends()).toHaveLength(1)); expect(mocks.rpc).toHaveBeenCalledTimes(2);
    const saved = mocks.rpc.mock.calls[1][1]._requests; expect(saved).toHaveLength(1); expect(saved[0]).toMatchObject({ applicant_id: 'sample-a1', items: ['medicare', expect.stringMatching(/^custom_/)], custom: [{ name: 'TEST gift letter', note: 'Signed by both parents' }] });
    expect(sends()[0]).toMatchObject({ applicant_id: 'sample-a1', to: 'test-dummy@example.com', items: saved[0].items }); expect(String(sends()[0].body)).toContain('• TEST gift letter — Signed by both parents'); await waitFor(() => expect(screen.queryByTestId('re-request-dialog')).toBeNull());
  });
});
