// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
const auth = vi.hoisted(() => ({ value: { effectiveBrokerId: 'dm-user' as string | null, isPreviewMode: false } }));
const db = vi.hoisted(() => ({ calls: [] as { table: string; op: string; payload?: unknown; filters: [string, unknown][] }[], result: { data: [{ id: 'x' }] as unknown[] | null, error: null as unknown } }));
vi.mock('sonner', () => ({ toast: toasts }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => auth.value }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: (table: string) => {
  const call = { table, op: 'select', payload: undefined as unknown, filters: [] as [string, unknown][] }; db.calls.push(call);
  const chain: any = { select: () => chain, update: (p: unknown) => { call.op = 'update'; call.payload = p; return chain; }, insert: (p: unknown) => { call.op = 'insert'; call.payload = p; return chain; }, eq: (k: string, v: unknown) => { call.filters.push([k, v]); return chain; }, is: (k: string, v: unknown) => { call.filters.push([`${k} is`, v]); return chain; }, limit: () => chain, then: (ok: (r: unknown) => unknown) => Promise.resolve(call.op === 'select' && table === 'settlement_targets' ? { data: [], error: null } : db.result).then(ok) };
  return chain;
} } }));
import { Whiteboard } from '@/components/settlements/Whiteboard';
import { whiteboardApi, type WhiteboardData } from '@/lib/whiteboardApi';
import type { WbSettlement } from '@/lib/whiteboard';

const TODAY = '2026-12-15';
const settlement = (id: string, patch: Partial<WbSettlement> = {}): WbSettlement => ({
  id, broker_id: 'dm-user', lead_id: null, client_name: `Client ${id}`, settlement_date: '2026-12-18', status: 'booked', loan_amount: 500_000, lender: 'CBA', application_type: 'Purchase', lead_source: 'google', security_address: '1 A St', contact_name: null,
  lending_assistant_id: null, pre_settlement_check_completed: false, discharge_completed: false, discharge_submitted_date: null, photo_gift: false, referrer_paid: false, commission_paid: false, ...patch,
});
const data = (): WhiteboardData => ({
  settlements: [
    settlement('a', { client_name: 'Alex Pilot', lead_id: 'lead-a' }), settlement('b', { client_name: 'Bianca Trial', status: 'settled', settlement_date: '2026-12-03', loan_amount: 900_000, lender: 'ANZ' }),
    settlement('c', { client_name: 'Not Mine', broker_id: 'other-broker' }), settlement('d', { client_name: 'Dana January', settlement_date: '2027-01-10', loan_amount: 250_000 }),
  ],
  lookups: { leads: { 'lead-a': { id: 'lead-a', status: 'in_progress', wip_status: 'pending_settlement', source: 'google', loan_purpose: null, assigned_to: null, referral_partner_id: null, referred_by_contact_id: null, settled_date: null } }, splits: [], people: { 'dm-user': 'Damian Medici' }, contacts: {} },
  targets: [{ target_year: 2026, target_month: 12, target_amount: 2_800_000 }],
});
const api = { load: vi.fn(), saveTick: vi.fn(), saveTarget: vi.fn(), saveManual: vi.fn() };
function Where() { const location = useLocation(); return <p data-testid="where">{location.pathname}{location.search}</p>; }
const show = (path = '/admin/settlements') => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[path]}><Routes><Route path="/admin/settlements" element={<><Whiteboard api={api as unknown as typeof whiteboardApi} today={TODAY} /><Where /></>} /><Route path="/admin" element={<Where />} /></Routes></MemoryRouter></QueryClientProvider>);
const rowFor = async (name: string) => (await screen.findByText(name, { selector: '[data-testid="row-name"]' })).closest('tr')!;
const rowNames = () => screen.getAllByTestId('row-name').map(n => n.textContent);

beforeEach(() => { vi.clearAllMocks(); db.calls.length = 0; db.result = { data: [{ id: 'x' }], error: null }; auth.value = { effectiveBrokerId: 'dm-user', isPreviewMode: false }; api.load.mockImplementation(async () => data()); api.saveTick.mockResolvedValue(undefined); api.saveTarget.mockResolvedValue(undefined); api.saveManual.mockResolvedValue(undefined); });

describe('the Whiteboard', () => {
  it('loads the signed-in brokerage only, titles the view, defaults to the current month and never shows another broker', async () => {
    show(); await rowFor('Alex Pilot');
    expect(api.load).toHaveBeenCalledWith('dm-user');
    expect(screen.getByTestId('whiteboard-title').textContent).toBe('Damian’s settlements'); expect(screen.getByTestId('period-label').textContent).toBe('December 2026');
    expect(rowNames()).toEqual(['Bianca Trial', 'Alex Pilot']); expect(screen.queryByText('Not Mine')).toBeNull();
    expect(screen.getAllByTestId('status-chip').map(c => c.textContent)).toEqual(['Settled', 'Booked']);
  });
  it('the totals come from the period’s rows and reconcile', async () => {
    show(); await rowFor('Alex Pilot');
    expect(screen.getByTestId('total-loans').textContent).toContain('2'); expect(screen.getByTestId('total-value').textContent).toContain('$1,400,000');
    expect(screen.getByTestId('total-settled').textContent).toContain('$900,000'); expect(screen.getByTestId('total-to-settle').textContent).toContain('$500,000');
    expect(screen.getByTestId('target-amount').textContent).toBe('$2,800,000'); expect(screen.getByTestId('target-note').textContent).toContain('32% settled · 50% with booked');
  });
  it('period toggle and next / previous move the grid and the label', async () => {
    show(); await rowFor('Alex Pilot');
    fireEvent.click(screen.getByLabelText('Next period')); expect(screen.getByTestId('period-label').textContent).toBe('January 2027'); expect(rowNames()).toEqual(['Dana January']);
    fireEvent.click(screen.getByLabelText('Previous period')); fireEvent.click(screen.getByTestId('period-quarter'));
    expect(screen.getByTestId('period-label').textContent).toBe('FY27 Q2 (Oct – Dec 2026)'); expect(screen.getByTestId('target-note').textContent).toContain('sum of monthly targets (1 of 3 months set)'); expect(screen.queryByTestId('edit-target')).toBeNull();
    fireEvent.click(screen.getByTestId('period-fy')); expect(screen.getByTestId('period-label').textContent).toBe('FY27 (Jul 2026 – Jun 2027)'); expect(rowNames()).toHaveLength(3);
  });
  it('search and filters narrow the grid, say so, and leave the totals alone', async () => {
    show(); await rowFor('Alex Pilot');
    expect(screen.getByTestId('narrow-note').textContent).toContain('the totals above match this grid');
    fireEvent.click(screen.getByTestId('filter-settled')); expect(rowNames()).toEqual(['Bianca Trial']);
    expect(screen.getByTestId('narrow-note').textContent).toContain('Showing 1 of 2'); expect(screen.getByTestId('narrow-note').textContent).toContain('The totals above still cover all of December 2026');
    expect(screen.getByTestId('total-value').textContent).toContain('$1,400,000');
    fireEvent.click(screen.getByTestId('filter-booked')); expect(rowNames()).toEqual(['Alex Pilot']);
    fireEvent.click(screen.getByTestId('filter-missing')); expect(rowNames()).toEqual(['Bianca Trial', 'Alex Pilot']);
    fireEvent.click(screen.getByTestId('filter-all')); fireEvent.change(screen.getByLabelText('Search by client, lender or address'), { target: { value: 'anz' } }); expect(rowNames()).toEqual(['Bianca Trial']);
  });
  it('sorts by amount as well as date', async () => {
    show(); await rowFor('Alex Pilot');
    fireEvent.click(screen.getByTestId('sort-amount')); expect(rowNames()).toEqual(['Bianca Trial', 'Alex Pilot']);
    fireEvent.click(screen.getByTestId('sort-amount')); expect(rowNames()).toEqual(['Alex Pilot', 'Bianca Trial']);
    fireEvent.click(screen.getByTestId('sort-date')); expect(rowNames()).toEqual(['Bianca Trial', 'Alex Pilot']);
  });
  it('a tick saves at once with only its own column, shows on screen and says Saved', async () => {
    show(); const row = await rowFor('Alex Pilot'); const tick = within(row).getByTestId('tick-pre_settlement_check_completed');
    expect(tick.getAttribute('aria-checked')).toBe('false'); fireEvent.click(tick);
    await waitFor(() => expect(api.saveTick).toHaveBeenCalledWith('a', { pre_settlement_check_completed: true }));
    await waitFor(() => expect(screen.getByTestId('tick-feedback').textContent).toBe('Saved — Pre-settlement check completed ticked for Alex Pilot'));
    expect(within(await rowFor('Alex Pilot')).getByTestId('tick-pre_settlement_check_completed').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('where').textContent).toBe('/admin/settlements');
  });
  it('the discharge tick stamps today, its date can be changed, and unticking clears it', async () => {
    show(); let row = await rowFor('Alex Pilot'); fireEvent.click(within(row).getByTestId('tick-discharge_completed'));
    await waitFor(() => expect(api.saveTick).toHaveBeenLastCalledWith('a', { discharge_completed: true, discharge_submitted_date: TODAY }));
    row = await rowFor('Alex Pilot'); fireEvent.change(within(row).getByTestId('discharge-date'), { target: { value: '2026-12-09' } });
    await waitFor(() => expect(api.saveTick).toHaveBeenLastCalledWith('a', { discharge_completed: true, discharge_submitted_date: '2026-12-09' }));
    row = await rowFor('Alex Pilot'); await waitFor(() => expect(within(row).getByTestId('tick-discharge_completed').hasAttribute('disabled')).toBe(false)); fireEvent.click(within(row).getByTestId('tick-discharge_completed'));
    await waitFor(() => expect(api.saveTick).toHaveBeenLastCalledWith('a', { discharge_completed: false, discharge_submitted_date: null }));
  });
  it('a failed save puts the tick back and says it was not saved', async () => {
    api.saveTick.mockRejectedValue(new Error('offline')); vi.spyOn(console, 'error').mockImplementation(() => {});
    show(); const row = await rowFor('Alex Pilot'); fireEvent.click(within(row).getByTestId('tick-photo_gift'));
    await waitFor(() => expect(screen.getByTestId('tick-feedback').textContent).toBe('Not saved — Photo / Gift for Alex Pilot. Please try again.'));
    expect(toasts.error).toHaveBeenCalledTimes(1);
    expect(within(await rowFor('Alex Pilot')).getByTestId('tick-photo_gift').getAttribute('aria-checked')).toBe('false');
  });
  it('the month target can be edited and is saved for that month', async () => {
    show(); await rowFor('Alex Pilot'); fireEvent.click(screen.getByTestId('edit-target'));
    fireEvent.change(screen.getByLabelText('Target for December 2026'), { target: { value: '$3,500,000' } }); fireEvent.click(screen.getByTestId('save-target'));
    await waitFor(() => expect(api.saveTarget).toHaveBeenCalledWith('dm-user', 2026, 12, 3_500_000));
    expect(screen.getByTestId('target-amount').textContent).toBe('$3,500,000'); expect(toasts.success).toHaveBeenCalledWith('Target for December 2026 set to $3,500,000');
  });
  it('needs attention names the client, date and what is missing, and a click highlights its row', async () => {
    show(); await rowFor('Alex Pilot');
    const item = screen.getByTestId('attention-item'); expect(item.textContent).toContain('Alex Pilot'); expect(item.textContent).toContain('18/12/2026'); expect(item.textContent).toContain('no pre-settle check');
    fireEvent.click(screen.getByTestId('filter-settled')); fireEvent.click(item);
    await waitFor(() => expect((document.getElementById('wb-row-a') as HTMLElement).getAttribute('data-highlight')).toBe('true'));
  });
  it('shows a calm all clear when nothing needs attention', async () => {
    api.load.mockResolvedValue({ ...data(), settlements: [settlement('a', { client_name: 'Alex Pilot', pre_settlement_check_completed: true })] });
    show(); await rowFor('Alex Pilot'); expect(screen.getByTestId('attention').textContent).toContain('All clear.'); expect(screen.queryByTestId('attention-item')).toBeNull();
  });
  it('coming up lists next month’s booked settlements and lead sources break the period down', async () => {
    show(); await rowFor('Alex Pilot');
    const next = screen.getByTestId('coming-up'); expect(next.textContent).toContain('Coming up — January 2027'); expect(next.textContent).toContain('$250,000'); expect(next.textContent).toContain('Dana January');
    expect(screen.getAllByTestId('source-row').map(r => r.textContent)).toEqual(['Google2 · $1,400,000']);
  });
  it('only a hand-entered row has an Edit button, and its details can be corrected', async () => {
    show(); const manual = await rowFor('Bianca Trial'); expect(within(await rowFor('Alex Pilot')).queryByTestId('edit-manual')).toBeNull();
    fireEvent.click(within(manual).getByTestId('edit-manual'));
    const dialog = await screen.findByTestId('manual-dialog'); expect(dialog.textContent).toContain('Edit the settlement for Bianca Trial'); expect(dialog.textContent).toContain('entered by hand'); expect(dialog.textContent).not.toMatch(/delete/i);
    fireEvent.change(screen.getByLabelText('Client name'), { target: { value: ' ' } }); fireEvent.click(screen.getByTestId('save-manual'));
    expect((await screen.findByTestId('manual-error')).textContent).toBe('Enter the client name.'); expect(api.saveManual).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Client name'), { target: { value: 'Bianca Trial-Smith' } }); fireEvent.change(screen.getByLabelText('Loan amount'), { target: { value: '950000' } }); fireEvent.click(screen.getByTestId('save-manual'));
    await waitFor(() => expect(api.saveManual).toHaveBeenCalledWith('b', { client_name: 'Bianca Trial-Smith', settlement_date: '2026-12-03', loan_amount: 950_000, status: 'settled', lender: 'ANZ', application_type: 'Purchase', lead_source: 'google', contact_name: null, security_address: '1 A St' }));
    expect(within(await rowFor('Bianca Trial-Smith')).getByText('$950,000')).toBeTruthy(); expect(screen.getByTestId('total-value').textContent).toContain('$1,450,000');
    expect(toasts.success).toHaveBeenCalledWith('Settlement for Bianca Trial-Smith updated');
  });
  it('a failed correction changes nothing on screen and says so', async () => {
    api.saveManual.mockRejectedValue(new Error('offline')); vi.spyOn(console, 'error').mockImplementation(() => {});
    show(); fireEvent.click(await rowFor('Bianca Trial')); await screen.findByTestId('manual-dialog');
    fireEvent.change(screen.getByLabelText('Client name'), { target: { value: 'Changed' } }); fireEvent.click(screen.getByTestId('save-manual'));
    expect((await screen.findByTestId('manual-error')).textContent).toBe('Not saved. Nothing was changed — please try again.'); expect(screen.queryByText('Changed', { selector: '[data-testid="row-name"]' })).toBeNull();
  });
  it('a row with a deal opens the existing deal view and never the edit form', async () => {
    show(); fireEvent.click(await rowFor('Alex Pilot')); expect(screen.getByTestId('where').textContent).toBe('/admin?lead=lead-a'); expect(screen.queryByTestId('manual-dialog')).toBeNull(); expect(api.saveManual).not.toHaveBeenCalled();
  });
  it('sample mode shows made-up rows and saves nothing', async () => {
    auth.value = { effectiveBrokerId: null, isPreviewMode: true };
    show('/admin/settlements?preview=true'); const row = await rowFor('Tara Thisweek (Sample)');
    expect(api.load).not.toHaveBeenCalled(); expect(screen.queryByText('Other Broker (Sample)')).toBeNull();
    fireEvent.click(within(row).getByTestId('tick-pre_settlement_check_completed'));
    await waitFor(() => expect(screen.getByTestId('tick-feedback').textContent).toContain('(sample — not saved)'));
    expect(api.saveTick).not.toHaveBeenCalled(); expect(within(await rowFor('Tara Thisweek (Sample)')).getByTestId('tick-pre_settlement_check_completed').getAttribute('aria-checked')).toBe('true');
    fireEvent.click(await rowFor('Rosa Settled (Sample)')); expect(screen.getByTestId('where').textContent).toBe('/admin?lead=sample-lead-st-7&preview=true');
  });
});

describe('what is sent to the database', () => {
  it('a tick updates that one settlement with checklist columns only, even if more is passed', async () => {
    await whiteboardApi.saveTick('s1', { photo_gift: true, status: 'settled', loan_amount: 1, settlement_date: '2030-01-01' } as never);
    expect(db.calls).toEqual([{ table: 'settlements', op: 'update', payload: { photo_gift: true }, filters: [['id', 's1']] }]);
  });
  it('refuses to save when nothing allowed is left, and reports a save the database rejected', async () => {
    await expect(whiteboardApi.saveTick('s1', { loan_amount: 5 } as never)).rejects.toThrow('Nothing to save'); expect(db.calls).toHaveLength(0);
    db.result = { data: null, error: new Error('denied') }; await expect(whiteboardApi.saveTick('s1', { photo_gift: true })).rejects.toThrow('denied');
    db.result = { data: [], error: null }; await expect(whiteboardApi.saveTick('s1', { photo_gift: true })).rejects.toThrow('could not be updated');
  });
  it('a correction is limited by the database filter to a settlement with no deal, and sends only its own columns', async () => {
    await whiteboardApi.saveManual('s1', { client_name: 'A', settlement_date: '2026-12-01', loan_amount: 5, status: 'booked', lender: null, application_type: null, lead_source: null, contact_name: null, security_address: null, lead_id: 'x', broker_id: 'y' } as never);
    expect(db.calls).toHaveLength(1); expect(db.calls[0].filters).toEqual([['id', 's1'], ['lead_id is', null]]);
    expect(Object.keys(db.calls[0].payload as object).sort()).toEqual(['application_type', 'client_name', 'contact_name', 'lead_source', 'lender', 'loan_amount', 'security_address', 'settlement_date', 'status']);
    db.result = { data: [], error: null }; await expect(whiteboardApi.saveManual('s1', { client_name: 'A' } as never)).rejects.toThrow('has a deal behind it');
  });
  it('a new month target is added for the brokerage as a monthly target', async () => {
    await whiteboardApi.saveTarget('dm-user', 2026, 12, 3_000_000);
    expect(db.calls.map(c => `${c.table}:${c.op}`)).toEqual(['settlement_targets:select', 'settlement_targets:insert']);
    expect(db.calls[1].payload).toEqual({ broker_id: 'dm-user', target_period: 'monthly', target_year: 2026, target_month: 12, target_amount: 3_000_000 });
  });
});
