// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke: vi.fn() } } }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: null, effectiveBrokerId: null, isPreviewMode: false }) }));
import { CloseOffButton, closeOffPoints, useCloseOff } from '@/components/CloseOff';
import type { CloseTarget } from '@/lib/closeFile';
import type { CloseOffPreview } from '../../supabase/functions/_shared/closeOff';

const target: CloseTarget = { lead: { id: 'd1', status: 'in_progress', wip_status: 'pending_documents', close_history: [] }, name: 'Dana Dummy', stageLabel: 'Pending Documents', hasFactFind: true, links: 2 };
const preview: CloseOffPreview = { name: 'Dana Dummy', to: 'dana.dummy@example.com', from: 'Damian Medici <damian@margin.com.au>', replyTo: 'damian@margin.com.au', subject: 'We Are Closing Off Your File', body: 'Hi Dana,\n\nAs I haven\'t heard back, we\'ll be closing your file for now.', stageLabel: 'Pending Documents', links: 2, portalLinks: 1 };
const entry = { kind: 'closed', at: '2026-12-18T00:00:00Z', reason: 'Closed off, no response', lost_status: 'lost', emailed_to: preview.to };
const api = { preview: vi.fn(), send: vi.fn() }; const onChanged = vi.fn();
const open = async (sample = false) => {
  const hook = renderHook(() => useCloseOff({ sample, api, onChanged }));
  const Host = () => hook.result.current.dialog;
  act(() => hook.result.current.ask(target));
  const view = render(<Host />); const redraw = () => view.rerender(<Host />);
  await waitFor(() => { redraw(); expect(screen.queryByTestId('close-off-loading')).toBeNull(); });
  return { hook, redraw };
};
beforeEach(() => { cleanup(); vi.clearAllMocks(); api.preview.mockResolvedValue({ ok: true, preview }); api.send.mockResolvedValue({ ok: true, entry, sent_to: preview.to }); });

describe('Send close-off email and close file', () => {
  it('the button is labelled, names the client and does nothing but open the confirmation', () => {
    const onClick = vi.fn(); render(<CloseOffButton name="Dana Dummy" onClick={onClick} />);
    const button = screen.getByTestId('close-off');
    expect(button.textContent).toBe('Send close-off email and close file'); expect(button.getAttribute('aria-label')).toBe('Send the close-off email to Dana Dummy and close the file'); expect(button.className).not.toMatch(/destructive/);
    fireEvent.click(button); expect(onClick).toHaveBeenCalledTimes(1);
  });
  it('shows the client, recipient, subject and message, and says exactly what confirming does', async () => {
    await open();
    expect(api.preview).toHaveBeenCalledWith('d1'); expect(api.send).not.toHaveBeenCalled();
    expect(screen.getByTestId('close-off-name').textContent).toBe('Dana Dummy'); expect(screen.getByTestId('close-off-to').textContent).toBe('dana.dummy@example.com'); expect(screen.getByTestId('close-off-from').textContent).toBe('Damian Medici <damian@margin.com.au>'); expect(screen.getByTestId('close-off-reply-to').textContent).toBe('damian@margin.com.au');
    expect(screen.getByTestId('close-off-subject').textContent).toBe('We Are Closing Off Your File'); expect(screen.getByTestId('close-off-body').textContent).toContain("we'll be closing your file for now");
    const points = screen.getByTestId('close-off-points').textContent!;
    expect(closeOffPoints(preview)).toEqual([
      'Confirming emails Dana Dummy at dana.dummy@example.com with the saved “Close-off final” wording shown below.',
      'It cancels their personal links (fact-find and document portal links): 2 working fact-find links and 1 working document portal link stop working.',
      'It moves the file from Onboarding (Pending Documents) to the Lost board with the reason “Closed off, no response”, recorded on the timeline with your name and the time.',
      'Nothing is deleted: the contact, deal, fact find, documents, notes, tasks and timeline are all kept, and the file can be reopened from the Lost board.',
      'The email is sent first. If it cannot be sent, the file stays open and nothing changes.',
      'This is a manual action for this deal only. It works whether the “Close-off final” reminder in Settings is On or Off — this confirmation is the safeguard.',
    ]);
    for (const line of closeOffPoints(preview)) expect(points).toContain(line);
  });
  it('Cancel sends nothing, closes nothing and tells the caller nothing', async () => {
    const { redraw } = await open();
    fireEvent.click(screen.getByTestId('cancel-close-off')); redraw();
    expect(screen.queryByTestId('close-off-dialog')).toBeNull();
    expect(api.send).not.toHaveBeenCalled(); expect(onChanged).not.toHaveBeenCalled(); expect(toasts.success).not.toHaveBeenCalled();
  });
  it('confirm sends exactly what was shown, then reports the closed file', async () => {
    const { redraw } = await open();
    fireEvent.click(screen.getByTestId('confirm-close-off'));
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith('d1', entry));
    expect(api.send).toHaveBeenCalledTimes(1); expect(api.send).toHaveBeenCalledWith('d1', { to: preview.to, subject: preview.subject, body: preview.body });
    expect(toasts.success.mock.calls[0][0]).toBe('Close-off email sent to dana.dummy@example.com — file closed for Dana Dummy');
    redraw(); expect(screen.queryByTestId('close-off-dialog')).toBeNull();
  });
  it('a failed send keeps the dialog open, shows the error and tells the caller nothing', async () => {
    api.send.mockResolvedValueOnce({ ok: false, emailed: false, error: 'The close-off email could not be sent, so the file is still open and nothing was changed.' });
    const { redraw } = await open();
    fireEvent.click(screen.getByTestId('confirm-close-off'));
    await waitFor(() => { redraw(); expect(screen.getByTestId('close-off-failure').textContent).toContain('still open and nothing was changed'); });
    expect(onChanged).not.toHaveBeenCalled(); expect(toasts.success).not.toHaveBeenCalled(); expect(toasts.error.mock.calls[0][0]).toBe('Nothing was sent to Dana Dummy — the file is still open');
    expect(screen.getByTestId('confirm-close-off')).toBeTruthy();
  });
  it('a deal with no client email shows the reason and offers no way to confirm', async () => {
    api.preview.mockResolvedValueOnce({ ok: false, error: 'Dana Dummy has no client email on the deal, so a close-off email cannot be sent.' });
    await open();
    expect(screen.getByTestId('close-off-blocked').textContent).toContain('has no client email'); expect(screen.queryByTestId('confirm-close-off')).toBeNull();
    expect(api.send).not.toHaveBeenCalled(); expect(onChanged).not.toHaveBeenCalled();
  });
  it('after an email that went without the close, the confirm button is gone so it cannot be sent twice', async () => {
    api.send.mockResolvedValueOnce({ ok: false, emailed: true, error: 'The close-off email was sent to dana.dummy@example.com, but the file could not be closed.' });
    const { redraw } = await open();
    fireEvent.click(screen.getByTestId('confirm-close-off'));
    await waitFor(() => { redraw(); expect(screen.queryByTestId('confirm-close-off')).toBeNull(); });
    expect(screen.getByTestId('close-off-failure')).toBeTruthy(); expect(onChanged).not.toHaveBeenCalled();
  });
  it('sample mode calls nothing and changes the screen only', async () => {
    await open(true);
    expect(api.preview).not.toHaveBeenCalled(); expect(screen.getByTestId('close-off-sample')).toBeTruthy(); expect(screen.getByTestId('close-off-to').textContent).toBe('sample.client@example.com');
    fireEvent.click(screen.getByTestId('confirm-close-off'));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(api.send).not.toHaveBeenCalled(); expect(onChanged.mock.calls[0][1]).toMatchObject({ kind: 'closed', reason: 'Closed off, no response' });
  });
});
