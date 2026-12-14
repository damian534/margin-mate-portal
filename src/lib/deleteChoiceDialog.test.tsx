// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';

const api = vi.hoisted(() => ({ deleteFactFind: vi.fn(), deleteLead: vi.fn() }));
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts }));
vi.mock('@/lib/deleteLead', () => ({ deleteLeadRecords: api.deleteLead }));
vi.mock('@/components/standalone-fact-find/FactFindStage', () => ({ deleteFactFind: api.deleteFactFind }));
import { DeleteChoiceDialog, useDeleteChoice } from '@/components/standalone-fact-find/DeleteChoice';
import { sampleFactFinds } from '@/lib/factFindSamples';

const find = { ...sampleFactFinds()[0], deal_id: 'deal-1' }; const name = 'Alex Pilot (Sample)';
beforeEach(() => { vi.clearAllMocks(); api.deleteFactFind.mockResolvedValue({ ok: true, files_left: 0 }); api.deleteLead.mockResolvedValue(undefined); });

describe('the delete dialog', () => {
  const open = () => { const onConfirm = vi.fn(); const onCancel = vi.fn(); render(<DeleteChoiceDialog find={find} busy={false} onCancel={onCancel} onConfirm={onConfirm} />); return { onConfirm, onCancel }; };
  it('opens on the three options, titled for the client, and deletes nothing by choosing one', () => {
    const { onConfirm } = open();
    expect(screen.getByRole('alertdialog').textContent).toContain(`What do you want to delete for ${name}?`);
    expect(['fact_find', 'lead', 'both'].map(key => screen.getByTestId(`delete-option-${key}`).textContent?.slice(0, 21).trim())).toEqual(['Delete fact find only', 'Delete lead onlyDelet', 'Delete bothDeletes th']);
    fireEvent.click(screen.getByTestId('delete-option-lead'));
    expect(onConfirm).not.toHaveBeenCalled();
  });
  it.each([['fact_find', 'Delete fact find only', `Delete the fact find for ${name}?`], ['lead', 'Delete lead only', `Delete the lead for ${name}?`], ['both', 'Delete both', `Delete the fact find and the lead for ${name}?`]] as const)('%s: its own confirmation, with Back, Cancel and a button naming the action', (choice, action, title) => {
    const { onConfirm, onCancel } = open();
    fireEvent.click(screen.getByTestId(`delete-option-${choice}`));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.textContent).toContain(title); expect(dialog.textContent).toContain('This cannot be undone.');
    expect(screen.getByTestId('delete-removes').children.length).toBeGreaterThan(0); expect(screen.getByTestId('delete-keeps').children.length).toBeGreaterThan(0);
    expect(screen.getByTestId('confirm-delete').textContent).toBe(action);
    fireEvent.click(screen.getByTestId('delete-back'));
    expect(screen.getByTestId('delete-option-both')).toBeTruthy(); expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId(`delete-option-${choice}`)); fireEvent.click(screen.getByTestId('confirm-delete'));
    expect(onConfirm).toHaveBeenCalledWith(find, choice);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' })); expect(onCancel).toHaveBeenCalled();
  });
  it('lead only tells the broker the fact find goes too before they confirm', () => {
    open(); fireEvent.click(screen.getByTestId('delete-option-lead'));
    expect(screen.getByTestId('delete-removes').textContent).toContain('the fact find as well, because a fact find cannot exist without its lead');
    expect(screen.getByTestId('delete-keeps').textContent).toContain('contact record in Contacts');
  });
});

describe('the shared delete flow', () => {
  const start = (sample: boolean) => { const onDeleted = vi.fn(); const hook = renderHook(() => useDeleteChoice({ sample, onDeleted })); return { hook, onDeleted }; };
  const run = async (hook: ReturnType<typeof start>['hook'], choice: string) => {
    act(() => hook.result.current.ask(find)); const view = render(hook.result.current.dialog);
    fireEvent.click(screen.getByTestId(`delete-option-${choice}`)); fireEvent.click(screen.getByTestId('confirm-delete')); view.unmount();
  };
  it('sample mode: all three options call nothing and say it is sample mode', async () => {
    for (const [choice, lead] of [['fact_find', false], ['lead', true], ['both', true]] as const) {
      const { hook, onDeleted } = start(true); await run(hook, choice);
      await waitFor(() => expect(onDeleted).toHaveBeenCalledWith(find, { factFindDeleted: true, leadDeleted: lead, filesLeft: 0, error: null }));
    }
    expect(api.deleteFactFind).not.toHaveBeenCalled(); expect(api.deleteLead).not.toHaveBeenCalled();
    expect(toasts.success).toHaveBeenCalledTimes(3);
    for (const call of toasts.success.mock.calls) expect(call[1].description).toContain('Sample mode');
  });
  it('fact find only uses the existing fact-find deletion and keeps the lead', async () => {
    const { hook, onDeleted } = start(false); await run(hook, 'fact_find');
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
    expect(api.deleteFactFind).toHaveBeenCalledWith(find); expect(api.deleteLead).not.toHaveBeenCalled();
    expect(toasts.success).toHaveBeenCalledWith(`Fact find for ${name} deleted`, { description: 'The lead was kept.' });
  });
  it('both: a failed lead step shows an error, never a success, and still hands back the true state', async () => {
    api.deleteLead.mockRejectedValue(new Error('The lead could not be deleted. Please try again.'));
    const { hook, onDeleted } = start(false); await run(hook, 'both');
    await waitFor(() => expect(onDeleted).toHaveBeenCalledWith(find, expect.objectContaining({ factFindDeleted: true, leadDeleted: false })));
    expect(api.deleteLead).toHaveBeenCalledWith('deal-1'); expect(toasts.success).not.toHaveBeenCalled();
    expect(toasts.error).toHaveBeenCalledWith(`Only the fact find for ${name} was deleted`, expect.anything());
  });
});
