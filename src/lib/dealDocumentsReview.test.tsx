// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { sampleFactFinds } from './factFindSamples';
import { DealDocumentChecklist } from '@/components/standalone-fact-find/DealDocumentChecklist';
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), find: null as unknown, readError: null as unknown, invoke: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: mocks.find, error: mocks.readError }) }) }) }), rpc: (...args: unknown[]) => mocks.rpc(...args), functions: { invoke: mocks.invoke } } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const show = (sample = false, onSaved = vi.fn()) => render(<QueryClientProvider client={new QueryClient()}><DealDocumentChecklist leadId={sample ? 'sample-lead-ob-6' : 'TEST-deal'} isPreviewMode={sample} onSaved={onSaved} /></QueryClientProvider>);
afterEach(() => { cleanup(); vi.clearAllMocks(); mocks.readError = null; });
async function selectExtra() {
  const panel = await screen.findByTestId('request-panel');
  fireEvent.click(within(panel).getByTestId('request-documents'));
  const dialog = await screen.findByRole('dialog');
  const person = within(dialog).getAllByTestId('request-applicant')[0];
  fireEvent.click(within(person).getByTestId('preset-basic'));
  fireEvent.change(within(person).getByRole('textbox', { name: 'Add another document for Frankie Review (Sample)' }), { target: { value: 'TEST gift letter' } });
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
  it('cancel never writes or sends', async () => {
    mocks.find = sampleFactFinds()[5]; show(false);
    const dialog = await selectExtra(); fireEvent.click(within(dialog).getByRole('button', { name: /^Cancel$/ }));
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
