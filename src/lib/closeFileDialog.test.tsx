// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const rpc = vi.hoisted(() => vi.fn());
vi.mock('sonner', () => ({ toast: toasts }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc } }));
import { CloseFileButton, CloseFileDialog, ReopenFileButton, closeFileApi, useCloseFile } from '@/components/CloseFile';
import type { CloseEntry, CloseTarget, ReopenTarget } from '@/lib/closeFile';

const name = 'Close Test Dummy';
const target: CloseTarget = { lead: { id: 'd1', status: 'new', wip_status: 'pending_fact_find', close_history: [] }, name, stageLabel: 'Pending Fact Find', hasFactFind: true, links: 1 };
const closed: CloseEntry = { kind: 'closed', at: '2026-12-15T01:00:00Z', by_name: 'Damian Medici', reason: 'Went elsewhere', from_status: 'new', from_wip_status: 'pending_fact_find', from_label: 'Pending Fact Find', lost_status: 'lost/archived', links_revoked: 1, links_active: 1 };
const reopened: CloseEntry = { kind: 'reopened', at: '2026-12-15T02:00:00Z', by_name: 'Damian Medici', to_status: 'new', to_wip_status: 'pending_fact_find', to_label: 'Pending Fact Find', known: true };
const reopenTarget: ReopenTarget = { lead: { id: 'd1', status: 'lost/archived', wip_status: null, close_history: [closed] }, name, stage: { name: 'pending_fact_find', label: 'Pending Fact Find', known: true } };
const api = { close: vi.fn(), reopen: vi.fn() };
beforeEach(() => { vi.clearAllMocks(); api.close.mockResolvedValue(closed); api.reopen.mockResolvedValue(reopened); });

describe('the buttons', () => {
  it('Close file is labelled, names the client and says nothing is deleted', () => {
    const onClick = vi.fn(); render(<CloseFileButton name={name} onClick={onClick} />);
    const button = screen.getByTestId('close-file');
    expect(button.textContent).toBe('Close file'); expect(button.getAttribute('aria-label')).toBe(`Close the file for ${name} and move it to Lost`);
    expect(button.getAttribute('title')).toContain('Nothing is deleted'); expect(button.className).not.toMatch(/destructive/);
    fireEvent.click(button); expect(onClick).toHaveBeenCalledTimes(1);
  });
  it('Reopen is labelled and names the client', () => { render(<ReopenFileButton name={name} onClick={vi.fn()} />); expect(screen.getByTestId('reopen-file').textContent).toBe('Reopen'); expect(screen.getByTestId('reopen-file').getAttribute('aria-label')).toBe(`Reopen the file for ${name} and move it to Onboarding`); });
});

describe('the close dialog', () => {
  it('names the client, explains the move, has an empty optional reason, Cancel and a button naming the action', () => {
    const onConfirm = vi.fn(); const onCancel = vi.fn();
    render(<CloseFileDialog asked={{ kind: 'close', target }} busy={false} onCancel={onCancel} onConfirm={onConfirm} />);
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.textContent).toContain(`Close the file for ${name} and move it to Lost?`);
    expect(screen.getByTestId('close-file-lead').textContent).toBe('This is not a deletion. Nothing is removed and it can be reopened.');
    expect(screen.getByTestId('close-file-points').children).toHaveLength(5);
    expect((screen.getByTestId('close-file-reason') as HTMLTextAreaElement).value).toBe('');
    expect(screen.getByTestId('confirm-close-file').textContent).toBe('Close file and move to Lost');
    expect(dialog.textContent).not.toContain('cannot be undone');
    fireEvent.change(screen.getByTestId('close-file-reason'), { target: { value: 'Went elsewhere' } });
    fireEvent.click(screen.getByTestId('confirm-close-file'));
    expect(onConfirm).toHaveBeenCalledWith({ kind: 'close', target }, 'Went elsewhere');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' })); expect(onCancel).toHaveBeenCalled();
  });
  it('the reopen dialog has no reason field and names its action', () => {
    render(<CloseFileDialog asked={{ kind: 'reopen', target: reopenTarget }} busy={false} onCancel={vi.fn()} onConfirm={vi.fn()} />);
    expect(screen.getByRole('alertdialog').textContent).toContain(`Reopen the file for ${name}?`);
    expect(screen.queryByTestId('close-file-reason')).toBeNull(); expect(screen.getByTestId('confirm-close-file').textContent).toBe('Reopen and move to Onboarding');
  });
});

describe('the shared flow', () => {
  const start = (sample: boolean) => { const onChanged = vi.fn(); const hook = renderHook(() => useCloseFile({ sample, lostStatus: 'lost', api, onChanged })); return { hook, onChanged }; };
  const confirm = (hook: ReturnType<typeof start>['hook'], reason = '') => { const view = render(hook.result.current.dialog); if (reason) fireEvent.change(screen.getByTestId('close-file-reason'), { target: { value: reason } }); fireEvent.click(screen.getByTestId('confirm-close-file')); view.unmount(); };
  it('closing saves through the one step, tells the caller the saved entry and names the client in the toast', async () => {
    const { hook, onChanged } = start(false); act(() => hook.result.current.askClose(target)); confirm(hook, 'Went elsewhere');
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith('d1', closed));
    expect(api.close).toHaveBeenCalledWith('d1', 'Went elsewhere'); expect(api.reopen).not.toHaveBeenCalled();
    expect(toasts.success).toHaveBeenCalledWith(`File closed for ${name} — moved to Lost`, expect.objectContaining({ description: expect.stringContaining('1 personal link cancelled') }));
  });
  it('a failed close shows an error, tells the caller nothing and leaves the dialog open to try again', async () => {
    api.close.mockRejectedValue(new Error('Could not close this file. Please try again.'));
    const { hook, onChanged } = start(false); act(() => hook.result.current.askClose(target)); confirm(hook);
    await waitFor(() => expect(toasts.error).toHaveBeenCalledWith(`The file for ${name} was not closed`, expect.objectContaining({ description: expect.stringContaining('Nothing was changed') })));
    expect(onChanged).not.toHaveBeenCalled(); expect(toasts.success).not.toHaveBeenCalled();
    render(hook.result.current.dialog); expect(screen.getByTestId('close-file-dialog')).toBeTruthy();
  });
  it('reopening saves through its own step and never calls close', async () => {
    const { hook, onChanged } = start(false); act(() => hook.result.current.askReopen(reopenTarget)); confirm(hook);
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith('d1', reopened));
    expect(api.reopen).toHaveBeenCalledWith('d1'); expect(api.close).not.toHaveBeenCalled();
    expect(toasts.success).toHaveBeenCalledWith(`File reopened for ${name} — back in Onboarding`, expect.anything());
  });
  it('sample mode: close and reopen call nothing and change the screen only', async () => {
    const { hook, onChanged } = start(true); act(() => hook.result.current.askClose(target)); confirm(hook, 'Trying it');
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith('d1', expect.objectContaining({ kind: 'closed', reason: 'Trying it', lost_status: 'lost', by_name: 'Sample Broker' })));
    act(() => hook.result.current.askReopen(reopenTarget)); confirm(hook);
    await waitFor(() => expect(onChanged).toHaveBeenLastCalledWith('d1', expect.objectContaining({ kind: 'reopened', to_wip_status: 'pending_fact_find' })));
    expect(api.close).not.toHaveBeenCalled(); expect(api.reopen).not.toHaveBeenCalled(); expect(rpc).not.toHaveBeenCalled();
    for (const call of toasts.success.mock.calls) expect(call[1].description).toContain('Sample mode');
  });
});

describe('the saved steps', () => {
  it('close calls deal_close_to_lost and reopen calls deal_reopen_to_onboarding, and nothing else', async () => {
    rpc.mockResolvedValueOnce({ data: closed, error: null }).mockResolvedValueOnce({ data: reopened, error: null });
    expect(await closeFileApi.close('d1', 'Went elsewhere')).toEqual(closed); expect(await closeFileApi.reopen('d1')).toEqual(reopened);
    expect(rpc.mock.calls).toEqual([['deal_close_to_lost', { _lead_id: 'd1', _reason: 'Went elsewhere' }], ['deal_reopen_to_onboarding', { _lead_id: 'd1' }]]);
  });
  it('someone without access is refused, in plain words', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'You cannot access this deal.' } });
    await expect(closeFileApi.close('d1', null)).rejects.toThrow('You don’t have access to this deal.');
    await expect(closeFileApi.reopen('d1')).rejects.toThrow('You don’t have access to this deal.');
  });
  it('a deal that is not on the right board is refused with the reason', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '22023', message: 'This deal is not on the Onboarding board.' } });
    await expect(closeFileApi.close('d1', null)).rejects.toThrow('This deal is not on the Onboarding board.');
  });
});
