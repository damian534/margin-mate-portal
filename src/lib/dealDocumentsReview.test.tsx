// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { sampleFactFinds } from './factFindSamples';
import { DealDocumentChecklist } from '@/components/standalone-fact-find/DealDocumentChecklist';
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), find: null as unknown, readError: null as unknown, invoke: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: mocks.find, error: mocks.readError }) }) }) }), rpc: (...args: unknown[]) => mocks.rpc(...args), functions: { invoke: mocks.invoke } } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
const show = (sample = false, onSaved = vi.fn()) => render(<QueryClientProvider client={new QueryClient()}><DealDocumentChecklist leadId={sample ? 'sample-lead-ob-6' : 'TEST-deal'} isPreviewMode={sample} onSaved={onSaved} /></QueryClientProvider>);
afterEach(() => { cleanup(); vi.clearAllMocks(); mocks.readError = null; });
async function selectExtra() {
  const panel = await screen.findByTestId('request-panel');
  fireEvent.click(within(panel).getByTestId('request-documents'));
  const dialog = await screen.findByRole('dialog');
  const person = within(dialog).getAllByTestId('request-applicant')[0];
  fireEvent.click(within(person).getByTestId('preset-basic'));
  fireEvent.click(within(person).getByRole('button', { name: 'Add a document under Additional for Frankie Review (Sample)' }));
  fireEvent.change(within(person).getByLabelText('Document name'), { target: { value: 'TEST gift letter' } });
  fireEvent.click(within(person).getByTestId('add-custom'));
  expect(within(person).getByRole('checkbox', { name: /TEST gift letter/ })).toHaveAttribute('aria-checked', 'true');
  return dialog;
}
describe('shared Documents review manual checklist', () => {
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
    show(true); fireEvent.click(await screen.findByTestId('request-documents')); let dialog = await screen.findByRole('dialog');
    const people = () => within(dialog).getAllByTestId('request-applicant'); const extras = () => people().map(person => within(person).queryAllByRole('checkbox', { name: /TEST passport/ }).length);
    fireEvent.click(within(people()[0]).getByRole('button', { name: 'Add a document under Identity for Frankie Review (Sample)' }));
    fireEvent.click(within(people()[0]).getByTestId('add-custom')); expect(within(people()[0]).getByRole('alert').textContent).toBe('Give the document a name.');
    fireEvent.change(within(people()[0]).getByLabelText('Document name'), { target: { value: 'TEST passport' } }); fireEvent.change(within(people()[0]).getByLabelText('Note for the client (optional)'), { target: { value: 'Certified copy' } });
    fireEvent.click(within(people()[0]).getByRole('radio', { name: 'Both applicants' })); fireEvent.click(within(people()[0]).getByTestId('add-custom')); expect(extras()).toEqual([1, 1]);
    expect(within(people()[0]).getByText('Ticked on this list for Frankie Review (Sample) and Gia Review (Sample) — not saved yet.')).toBeTruthy();
    fireEvent.click(within(dialog).getByTestId('confirm-request')); await waitFor(() => expect(screen.getByTestId('request-panel')).toHaveAttribute('data-requested', 'true'));
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' })[0]); await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByTestId('request-documents')); dialog = await screen.findByRole('dialog'); expect(extras()).toEqual([1, 1]); expect(within(people()[1]).getByTestId('request-note').textContent).toBe('Note: Certified copy');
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
describe('requesting before the fact find is completed — the same Documents review section', () => {
  const email = () => mocks.invoke.mockImplementation(async (_name: string, { body }: { body: { action: string } }) => ({ error: null, data: body.action === 'prepare' ? { ok: true, from: 'TEST Staff <test@margin.com.au>', reply_to: 'test@margin.com.au', client_email: 'test-dummy@example.com', client_first_name: 'Test', broker_name: 'TEST Staff', link_available: true } : { ok: true, sent: true, logged: true, link_included: true } }));
  const sends = () => mocks.invoke.mock.calls.filter(call => (call[1] as { body: { action: string } }).body.action === 'send');
  async function tick() {
    const panel = await screen.findByTestId('request-panel');
    const button = within(panel).getByTestId('request-documents'); expect(button).not.toBeDisabled();
    expect(within(panel).getByTestId('request-before-completion')).toBeTruthy();
    fireEvent.click(button);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByTestId('request-total').textContent).toContain('0 documents'); // nothing ticked for staff
    return dialog;
  }
  it('offers the request with an incomplete fact find, explains an empty selection, and Save only never emails', async () => {
    mocks.find = sampleFactFinds()[0]; mocks.rpc.mockResolvedValue({ data: { changed: true, first: true, stage_moved: false, deal_moved: false }, error: null }); email(); show(false);
    const dialog = await tick();
    fireEvent.click(within(dialog).getByTestId('review-request'));
    expect(within(dialog).getByTestId('request-problem').textContent).toContain('Tick at least one document');
    fireEvent.click(within(dialog).getByTestId('preset-basic'));
    fireEvent.click(within(dialog).getByTestId('confirm-request'));
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledTimes(1));
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
  it('needs the preview and Confirm send before anything is saved or sent; closing the preview returns to the selection unchanged', async () => {
    mocks.find = sampleFactFinds()[0]; mocks.rpc.mockResolvedValue({ data: { changed: true, first: true }, error: null }); email(); show(false);
    const dialog = await tick();
    fireEvent.click(within(dialog).getByTestId('preset-basic'));
    fireEvent.click(within(dialog).getByTestId('review-request'));
    const composer = await screen.findByTestId('email-composer');
    await waitFor(() => expect(within(composer).getByLabelText('To')).toHaveValue('test-dummy@example.com'));
    expect(composer.textContent).toContain('Documents in this request'); expect(composer.textContent).toContain('Medicare card');
    fireEvent.click(within(composer).getByRole('button', { name: /^Cancel$/ }));
    const back = await screen.findByTestId('request-dialog');
    expect(within(back).getByTestId('request-total').textContent).not.toContain('0 documents'); // selection kept for editing
    expect(mocks.rpc).not.toHaveBeenCalled(); expect(sends()).toHaveLength(0);
    fireEvent.click(within(back).getByRole('button', { name: /^Cancel$/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(mocks.rpc).not.toHaveBeenCalled(); expect(sends()).toHaveLength(0);
  });
  it('Confirm send saves the request first and then sends exactly one email; a failed save sends nothing', async () => {
    mocks.find = sampleFactFinds()[0]; mocks.rpc.mockResolvedValueOnce({ error: { code: '42501' }, data: null }).mockResolvedValue({ data: { changed: true, first: true }, error: null }); email(); show(false);
    const dialog = await tick();
    fireEvent.click(within(dialog).getByTestId('preset-basic')); fireEvent.click(within(dialog).getByTestId('review-request'));
    const composer = await screen.findByTestId('email-composer');
    fireEvent.click(await within(composer).findByTestId('review-send'));
    expect((await within(composer).findByTestId('confirm-to')).textContent).toBe('test-dummy@example.com');
    expect(mocks.rpc).not.toHaveBeenCalled(); expect(sends()).toHaveLength(0);
    fireEvent.click(within(composer).getByTestId('confirm-send'));
    expect((await within(composer).findByTestId('send-failure')).textContent).toContain('no email was sent'); expect(sends()).toHaveLength(0);
    fireEvent.click(within(composer).getByTestId('confirm-send'));
    await waitFor(() => expect(sends()).toHaveLength(1));
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
    expect((sends()[0][1] as { body: { kind: string; to: string } }).body).toMatchObject({ kind: 'document_request', to: 'test-dummy@example.com', fact_find_id: 'sample-1' });
  });
});
