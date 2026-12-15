// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
const auth = vi.hoisted(() => ({ value: { effectiveBrokerId: 'dm-user' as string | null, isPreviewMode: false } }));
const db = vi.hoisted(() => ({ targetRows: [] as unknown[], calls: [] as { table: string; op: string; payload?: unknown; filters: [string, unknown][] }[], result: { data: [{ id: 'x' }] as unknown[] | null, error: null as unknown } }));
vi.mock('sonner', () => ({ toast: toasts }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => auth.value }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: (table: string) => {
  const call = { table, op: 'select', payload: undefined as unknown, filters: [] as [string, unknown][] }; db.calls.push(call);
  const chain: any = { select: () => chain, update: (p: unknown) => { call.op = 'update'; call.payload = p; return chain; }, insert: (p: unknown) => { call.op = 'insert'; call.payload = p; return chain; }, delete: () => { call.op = 'delete'; return chain; }, eq: (k: string, v: unknown) => { call.filters.push([k, v]); return chain; }, is: (k: string, v: unknown) => { call.filters.push([`${k} is`, v]); return chain; }, limit: () => chain, then: (ok: (r: unknown) => unknown) => Promise.resolve(call.op === 'select' && table === 'settlement_targets' ? { data: db.targetRows, error: null } : db.result).then(ok) };
  return chain;
} } }));
import { Whiteboard } from '@/components/settlements/Whiteboard';
import { whiteboardApi, type WhiteboardData } from '@/lib/whiteboardApi';
import type { WbSettlement } from '@/lib/whiteboard';

const TODAY = '2026-12-15';
const settlement = (id: string, patch: Partial<WbSettlement> = {}): WbSettlement => ({
  id, broker_id: 'dm-user', lead_id: null, client_name: `Client ${id}`, settlement_date: '2026-12-18', status: 'booked', loan_amount: 500_000, lender: 'CBA', application_type: 'Purchase', lead_source: 'google', security_address: '1 A St', contact_name: null,
  lending_assistant_id: null, pre_settlement_check_completed: false, discharge_completed: false, discharge_submitted_date: null, referrer_paid: false, commission_paid: false, ...patch,
});
const data = (): WhiteboardData => ({
  settlements: [
    settlement('a', { client_name: 'Alex Pilot', lead_id: 'lead-a' }), settlement('b', { client_name: 'Bianca Trial', status: 'settled', settlement_date: '2026-12-03', loan_amount: 900_000, lender: 'ANZ' }),
    settlement('c', { client_name: 'Not Mine', broker_id: 'other-broker' }), settlement('d', { client_name: 'Dana January', settlement_date: '2027-01-10', loan_amount: 250_000 }),
  ],
  lookups: { leads: { 'lead-a': { id: 'lead-a', status: 'in_progress', wip_status: 'pending_settlement', source: 'google', loan_purpose: null, assigned_to: null, referral_partner_id: null, referred_by_contact_id: null, settled_date: null } }, splits: [], people: { 'dm-user': 'Damian Medici' }, contacts: {} },
  targets: [{ target_period: 'quarterly', target_year: 2026, target_month: 10, target_amount: 2_800_000 }],
});
const api = { load: vi.fn(), saveTick: vi.fn(), saveQuarterTarget: vi.fn(), clearQuarterTarget: vi.fn(), saveManual: vi.fn() };
const block = (kind: 'current' | 'upcoming') => within(screen.getByTestId(`target-${kind}`));
function Where() { const location = useLocation(); return <p data-testid="where">{location.pathname}{location.search}</p>; }
const show = (path = '/admin/settlements') => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[path]}><Routes><Route path="/admin/settlements" element={<><Whiteboard api={api as unknown as typeof whiteboardApi} today={TODAY} /><Where /></>} /><Route path="/admin" element={<Where />} /></Routes></MemoryRouter></QueryClientProvider>);
const rowFor = async (name: string) => (await screen.findByText(name, { selector: '[data-testid="row-name"]' })).closest('tr')!;
const rowNames = () => screen.getAllByTestId('row-name').map(n => n.textContent);

beforeEach(() => { vi.clearAllMocks(); db.calls.length = 0; db.targetRows = []; db.result = { data: [{ id: 'x' }], error: null }; auth.value = { effectiveBrokerId: 'dm-user', isPreviewMode: false }; api.load.mockImplementation(async () => data()); api.saveTick.mockResolvedValue(undefined); api.saveQuarterTarget.mockResolvedValue(undefined); api.clearQuarterTarget.mockResolvedValue(undefined); api.saveManual.mockResolvedValue(undefined); });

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
    expect(screen.queryByTestId('total-target')).toBeNull(); expect(screen.getByTestId('totals').children).toHaveLength(4);
  });
  it('period toggle and next / previous move the grid and the label', async () => {
    show(); await rowFor('Alex Pilot');
    fireEvent.click(screen.getByLabelText('Next period')); expect(screen.getByTestId('period-label').textContent).toBe('January 2027'); expect(rowNames()).toEqual(['Dana January']);
    fireEvent.click(screen.getByLabelText('Previous period')); fireEvent.click(screen.getByTestId('period-quarter'));
    expect(screen.getByTestId('period-label').textContent).toBe('FY27 Q2 (Oct – Dec 2026)');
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
    show(); const row = await rowFor('Alex Pilot'); fireEvent.click(within(row).getByTestId('tick-commission_paid'));
    await waitFor(() => expect(screen.getByTestId('tick-feedback').textContent).toBe('Not saved — Commission paid for Alex Pilot. Please try again.'));
    expect(toasts.error).toHaveBeenCalledTimes(1);
    expect(within(await rowFor('Alex Pilot')).getByTestId('tick-commission_paid').getAttribute('aria-checked')).toBe('false');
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
  it('lead sources break the period down', async () => {
    show(); await rowFor('Alex Pilot'); expect(screen.getAllByTestId('source-row').map(r => r.textContent)).toEqual(['Google2 · $1,400,000']);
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
    await whiteboardApi.saveTick('s1', { referrer_paid: true, status: 'settled', loan_amount: 1, settlement_date: '2030-01-01', photo_gift: true } as never);
    expect(db.calls).toEqual([{ table: 'settlements', op: 'update', payload: { referrer_paid: true }, filters: [['id', 's1']] }]);
  });
  it('refuses to save when nothing allowed is left, and reports a save the database rejected', async () => {
    await expect(whiteboardApi.saveTick('s1', { loan_amount: 5 } as never)).rejects.toThrow('Nothing to save'); expect(db.calls).toHaveLength(0);
    db.result = { data: null, error: new Error('denied') }; await expect(whiteboardApi.saveTick('s1', { referrer_paid: true })).rejects.toThrow('denied');
    db.result = { data: [], error: null }; await expect(whiteboardApi.saveTick('s1', { referrer_paid: true })).rejects.toThrow('could not be updated');
    await expect(whiteboardApi.saveTick('s1', { photo_gift: true } as never)).rejects.toThrow('Nothing to save');
  });
  it('a correction is limited by the database filter to a settlement with no deal, and sends only its own columns', async () => {
    await whiteboardApi.saveManual('s1', { client_name: 'A', settlement_date: '2026-12-01', loan_amount: 5, status: 'booked', lender: null, application_type: null, lead_source: null, contact_name: null, security_address: null, lead_id: 'x', broker_id: 'y' } as never);
    expect(db.calls).toHaveLength(1); expect(db.calls[0].filters).toEqual([['id', 's1'], ['lead_id is', null]]);
    expect(Object.keys(db.calls[0].payload as object).sort()).toEqual(['application_type', 'client_name', 'contact_name', 'lead_source', 'lender', 'loan_amount', 'security_address', 'settlement_date', 'status']);
    db.result = { data: [], error: null }; await expect(whiteboardApi.saveManual('s1', { client_name: 'A' } as never)).rejects.toThrow('has a deal behind it');
  });
  const quarterFilters = [['broker_id', 'dm-user'], ['target_period', 'quarterly'], ['target_year', 2027], ['target_month', 1]];
  it('a new quarterly target is added for the brokerage, keyed by the quarter’s year and first month', async () => {
    await whiteboardApi.saveQuarterTarget('dm-user', 2027, 1, 3_000_000);
    expect(db.calls.map(c => `${c.table}:${c.op}`)).toEqual(['settlement_targets:select', 'settlement_targets:insert']); expect(db.calls[0].filters).toEqual(quarterFilters);
    expect(db.calls[1].payload).toEqual({ broker_id: 'dm-user', target_period: 'quarterly', target_year: 2027, target_month: 1, target_amount: 3_000_000 });
  });
  it('an existing quarterly target is changed in place, never doubled', async () => {
    db.targetRows = [{ id: 't1' }]; await whiteboardApi.saveQuarterTarget('dm-user', 2027, 1, 4_000_000);
    expect(db.calls.map(c => `${c.table}:${c.op}`)).toEqual(['settlement_targets:select', 'settlement_targets:update']);
    expect(db.calls[1]).toMatchObject({ payload: { target_amount: 4_000_000 }, filters: [['id', 't1']] });
  });
  it('never saves a $0 target or one that is not for a quarter', async () => {
    await expect(whiteboardApi.saveQuarterTarget('dm-user', 2027, 1, 0)).rejects.toThrow('above $0'); await expect(whiteboardApi.saveQuarterTarget('dm-user', 2026, 12, 5)).rejects.toThrow(); expect(db.calls).toHaveLength(0);
  });
  it('clearing removes only that brokerage’s quarterly target for that quarter, then checks it is gone', async () => {
    await whiteboardApi.clearQuarterTarget('dm-user', 2027, 1);
    expect(db.calls.map(c => `${c.table}:${c.op}`)).toEqual(['settlement_targets:delete', 'settlement_targets:select']); expect(db.calls[0].filters).toEqual(quarterFilters);
    db.targetRows = [{ id: 't1' }]; await expect(whiteboardApi.clearQuarterTarget('dm-user', 2027, 1)).rejects.toThrow('could not be cleared');
    db.result = { data: null, error: new Error('denied') }; await expect(whiteboardApi.clearQuarterTarget('dm-user', 2027, 1)).rejects.toThrow('denied');
  });
});

describe('coming up, from today', () => {
  it('shows this month and the upcoming quarter side by side above the grid, each with its count, total and every loan', async () => {
    show(); await rowFor('Alex Pilot');
    const month = screen.getByTestId('coming-month'); const quarter = screen.getByTestId('coming-quarter');
    expect(month.textContent).toContain('Coming up this month · December 2026'); expect(screen.getByTestId('coming-month-count').textContent).toBe('1'); expect(screen.getByTestId('coming-month-value').textContent).toBe('$500,000');
    expect(within(month).getAllByTestId('coming-month-row').map(r => [...r.children].map(c => c.textContent))).toEqual([['18/12/2026', 'Alex Pilot', 'CBA', 'Booked', '$500,000']]);
    expect(quarter.textContent).toContain('Upcoming quarter · Jan–Mar 2027'); expect(screen.getByTestId('coming-quarter-count').textContent).toBe('1'); expect(screen.getByTestId('coming-quarter-value').textContent).toBe('$250,000');
    expect(within(quarter).getAllByTestId('coming-quarter-row').map(r => [...r.children].map(c => c.textContent))).toEqual([['10/01/2027', 'Dana January', 'CBA', 'Booked', '$250,000']]);
    expect(month.textContent).not.toContain('Bianca Trial'); expect(screen.getByTestId('coming-panels').textContent).not.toContain('Not Mine');
    const order = (a: Element, b: Element) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
    expect(order(screen.getByTestId('coming-panels'), screen.getByTestId('grid'))).toBeTruthy(); expect(order(screen.getByTestId('target-section'), screen.getByTestId('grid'))).toBeTruthy();
  });
  it('is not changed by the period toggle, the filters or the search', async () => {
    show(); await rowFor('Alex Pilot'); const before = screen.getByTestId('coming-panels').textContent; const target = screen.getByTestId('target-section').textContent;
    fireEvent.click(screen.getByTestId('period-fy')); fireEvent.click(screen.getByLabelText('Previous period')); fireEvent.click(screen.getByTestId('filter-settled'));
    fireEvent.change(screen.getByLabelText('Search by client, lender or address'), { target: { value: 'zzz' } });
    expect(screen.queryAllByTestId('row-name')).toHaveLength(0); expect(screen.getByTestId('coming-panels').textContent).toBe(before); expect(screen.getByTestId('target-section').textContent).toBe(target);
  });
  it('shows a clean empty state with zero totals', async () => {
    api.load.mockResolvedValue({ ...data(), settlements: [settlement('b', { client_name: 'Bianca Trial', status: 'settled', settlement_date: '2026-12-03' })] });
    show(); await rowFor('Bianca Trial');
    expect(screen.getByTestId('coming-month-empty').textContent).toBe('Nothing else is booked to settle in December 2026.'); expect(screen.getByTestId('coming-quarter-empty').textContent).toBe('Nothing is booked for Jan–Mar 2027 yet.');
    expect(screen.getByTestId('coming-month-value').textContent).toBe('$0'); expect(screen.getByTestId('coming-quarter-count').textContent).toBe('0');
  });
  it('clicking a loan shows it in the grid', async () => {
    show(); await rowFor('Alex Pilot'); fireEvent.click(within(screen.getByTestId('coming-quarter')).getByText('Dana January'));
    await waitFor(() => expect(screen.getByTestId('period-label').textContent).toBe('January 2027')); expect(rowNames()).toEqual(['Dana January']);
  });
});

describe('the quarterly Target section', () => {
  it('this quarter: target, settled, booked, pipeline, % of target and what remains', async () => {
    show(); await rowFor('Alex Pilot'); const now = block('current');
    expect(now.getByTestId('target-quarter').textContent).toBe('Oct–Dec 2026'); expect(now.getByTestId('target-amount').textContent).toBe('$2,800,000');
    expect(now.getByTestId('target-settled').textContent).toContain('$900,000'); expect(now.getByTestId('target-settled').textContent).toContain('1 loan');
    expect(now.getByTestId('target-booked').textContent).toContain('$500,000'); expect(now.getByTestId('target-pipeline').textContent).toContain('$1,400,000'); expect(now.getByTestId('target-pipeline').textContent).toContain('2 loans');
    expect(now.getByTestId('target-pct').textContent).toBe('50%'); expect(now.getByTestId('target-remaining').textContent).toBe('$1,400,000 to go'); expect(now.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('50');
  });
  it('the upcoming quarter with no target shows its figures, a Set quarterly target action and no percentage; its booked figure matches the panel', async () => {
    show(); await rowFor('Alex Pilot'); const next = block('upcoming');
    expect(next.getByTestId('target-quarter').textContent).toBe('Jan–Mar 2027'); expect(next.getByTestId('target-amount').textContent).toBe('Not set');
    expect(next.getByTestId('set-target').textContent).toBe('Set quarterly target'); expect(next.queryByTestId('target-pct')).toBeNull(); expect(next.queryByTestId('target-remaining')).toBeNull(); expect(next.queryByRole('progressbar')).toBeNull();
    expect(next.getByTestId('target-none').textContent).not.toContain('%');
    expect(next.getByTestId('target-booked').textContent).toContain(screen.getByTestId('coming-quarter-value').textContent!); expect(next.getByTestId('target-booked').textContent).toContain('1 loan');
  });
  it('sets the upcoming quarter’s target on its own', async () => {
    show(); await rowFor('Alex Pilot'); fireEvent.click(block('upcoming').getByTestId('set-target'));
    fireEvent.change(screen.getByLabelText('Quarterly target for Jan–Mar 2027'), { target: { value: '1000000' } }); fireEvent.click(block('upcoming').getByTestId('save-target'));
    await waitFor(() => expect(api.saveQuarterTarget).toHaveBeenCalledWith('dm-user', 2027, 1, 1_000_000));
    await waitFor(() => expect(block('upcoming').getByTestId('target-amount').textContent).toBe('$1,000,000'));
    expect(block('upcoming').getByTestId('target-pct').textContent).toBe('25%'); expect(block('upcoming').getByTestId('target-remaining').textContent).toBe('$750,000 to go');
    expect(block('current').getByTestId('target-amount').textContent).toBe('$2,800,000'); expect(toasts.success).toHaveBeenCalledWith('Target for Jan–Mar 2027 set to $1,000,000'); expect(api.clearQuarterTarget).not.toHaveBeenCalled();
  });
  it('edits this quarter’s target, and shows the amount over once it is beaten', async () => {
    show(); await rowFor('Alex Pilot'); fireEvent.click(block('current').getByTestId('edit-target'));
    const box = screen.getByLabelText('Quarterly target for Oct–Dec 2026') as HTMLInputElement; expect(box.value).toBe('$2,800,000');
    fireEvent.change(box, { target: { value: '$1,000,000' } }); fireEvent.click(block('current').getByTestId('save-target'));
    await waitFor(() => expect(api.saveQuarterTarget).toHaveBeenCalledWith('dm-user', 2026, 10, 1_000_000));
    await waitFor(() => expect(block('current').getByTestId('target-pct').textContent).toBe('140%')); expect(block('current').getByTestId('target-remaining').textContent).toBe('$400,000 over target');
    expect(block('upcoming').getByTestId('target-amount').textContent).toBe('Not set');
  });
  it('clears a target from the page after a confirmation', async () => {
    show(); await rowFor('Alex Pilot'); fireEvent.click(block('current').getByTestId('clear-target')); expect(api.clearQuarterTarget).not.toHaveBeenCalled();
    fireEvent.click(block('current').getByTestId('confirm-clear-target'));
    await waitFor(() => expect(api.clearQuarterTarget).toHaveBeenCalledWith('dm-user', 2026, 10));
    await waitFor(() => expect(block('current').getByTestId('target-amount').textContent).toBe('Not set'));
    expect(block('current').queryByTestId('target-pct')).toBeNull(); expect(block('current').getByTestId('set-target')).toBeTruthy(); expect(block('current').getByTestId('target-pipeline').textContent).toContain('$1,400,000');
    expect(toasts.success).toHaveBeenCalledWith('Target for Oct–Dec 2026 cleared'); expect(api.saveQuarterTarget).not.toHaveBeenCalled();
  });
  it('a blank or zero amount is not saved', async () => {
    show(); await rowFor('Alex Pilot'); fireEvent.click(block('upcoming').getByTestId('set-target')); fireEvent.click(block('upcoming').getByTestId('save-target'));
    expect(block('upcoming').getByTestId('target-error').textContent).toBe('Enter a target above $0.'); expect(api.saveQuarterTarget).not.toHaveBeenCalled();
  });
  it('a failed save or clear leaves the target as it was and says so', async () => {
    api.saveQuarterTarget.mockRejectedValue(new Error('offline')); api.clearQuarterTarget.mockRejectedValue(new Error('offline')); vi.spyOn(console, 'error').mockImplementation(() => {});
    show(); await rowFor('Alex Pilot'); fireEvent.click(block('current').getByTestId('edit-target'));
    fireEvent.change(screen.getByLabelText('Quarterly target for Oct–Dec 2026'), { target: { value: '9' } }); fireEvent.click(block('current').getByTestId('save-target'));
    await waitFor(() => expect(toasts.error).toHaveBeenCalledWith('Couldn’t save the target for Oct–Dec 2026', expect.anything()));
    fireEvent.click(screen.getByText('Cancel')); expect(block('current').getByTestId('target-amount').textContent).toBe('$2,800,000');
    fireEvent.click(block('current').getByTestId('clear-target')); fireEvent.click(block('current').getByTestId('confirm-clear-target'));
    await waitFor(() => expect(toasts.error).toHaveBeenCalledWith('Couldn’t clear the target for Oct–Dec 2026', expect.anything()));
    fireEvent.click(screen.getByText('Keep it')); expect(block('current').getByTestId('target-amount').textContent).toBe('$2,800,000');
  });
  it('targets persist: what is saved or cleared is what a fresh load shows', async () => {
    let stored = data().targets;
    api.load.mockImplementation(async () => ({ ...data(), targets: stored }));
    api.saveQuarterTarget.mockImplementation(async (_b: string, year: number, month: number, amount: number) => { stored = [...stored.filter(t => !(t.target_year === year && t.target_month === month)), { target_period: 'quarterly', target_year: year, target_month: month, target_amount: amount }]; });
    api.clearQuarterTarget.mockImplementation(async (_b: string, year: number, month: number) => { stored = stored.filter(t => !(t.target_year === year && t.target_month === month)); });
    let view = show(); await rowFor('Alex Pilot'); fireEvent.click(block('upcoming').getByTestId('set-target'));
    fireEvent.change(screen.getByLabelText('Quarterly target for Jan–Mar 2027'), { target: { value: '500000' } }); fireEvent.click(block('upcoming').getByTestId('save-target'));
    await waitFor(() => expect(block('upcoming').getByTestId('target-amount').textContent).toBe('$500,000'));
    fireEvent.click(block('current').getByTestId('clear-target')); fireEvent.click(block('current').getByTestId('confirm-clear-target'));
    await waitFor(() => expect(block('current').getByTestId('target-amount').textContent).toBe('Not set'));
    view.unmount(); view = show(); await rowFor('Alex Pilot');
    expect(block('upcoming').getByTestId('target-amount').textContent).toBe('$500,000'); expect(block('upcoming').getByTestId('target-pct').textContent).toBe('50%'); expect(block('current').getByTestId('target-amount').textContent).toBe('Not set');
  });
  it('sample mode changes a target on screen only', async () => {
    auth.value = { effectiveBrokerId: null, isPreviewMode: true };
    show('/admin/settlements?preview=true'); await rowFor('Tara Thisweek (Sample)');
    expect(block('current').getByTestId('target-amount').textContent).toBe('$6,000,000'); fireEvent.click(block('upcoming').getByTestId('set-target'));
    fireEvent.change(screen.getByLabelText('Quarterly target for Jan–Mar 2027'), { target: { value: '2000000' } }); fireEvent.click(block('upcoming').getByTestId('save-target'));
    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith('Target for Jan–Mar 2027 set to $2,000,000 (sample — not saved)'));
    expect(api.saveQuarterTarget).not.toHaveBeenCalled(); expect(block('upcoming').getByTestId('target-amount').textContent).toBe('$2,000,000');
  });
});

describe('what is no longer on the page', () => {
  it('has no Photo / Gift tick, column or wording, and keeps the other four ticks', async () => {
    show(); const row = await rowFor('Alex Pilot');
    expect(document.body.textContent).not.toMatch(/photo|gift/i); expect(document.querySelector('[data-testid*="photo"]')).toBeNull();
    expect(within(row).getAllByRole('checkbox').map(box => box.getAttribute('data-testid'))).toEqual(['tick-pre_settlement_check_completed', 'tick-discharge_completed', 'tick-referrer_paid', 'tick-commission_paid']);
    expect([...screen.getByTestId('grid').querySelectorAll('thead th')].map(th => th.textContent)).toEqual(['Name', 'Settlement date', 'Status', 'Loan amount', 'Pending approval', 'Pre-settle check', 'Lender', 'Application type', 'Lead source', 'Contact', 'Discharge & date to OFI', 'Security address', 'Referrer paid', 'Commission paid', 'Broker', 'Lending assistant']);
    expect(screen.getAllByRole('button').filter(b => b.getAttribute('data-testid')?.startsWith('filter-')).map(b => b.getAttribute('data-testid'))).toEqual(['filter-all', 'filter-booked', 'filter-settled', 'filter-missing']);
  });
  it('has no monthly target anywhere, on any period', async () => {
    show(); await rowFor('Alex Pilot');
    for (const mode of ['month', 'quarter', 'fy']) { fireEvent.click(screen.getByTestId(`period-${mode}`)); expect(document.body.textContent).not.toMatch(/month(ly)? target|monthly targets/i); expect(screen.queryByTestId('total-target')).toBeNull(); }
    expect(screen.getAllByText('Quarterly target')).toHaveLength(2);
  });
  it('a settled row is not reported as missing a tick that no longer exists', async () => {
    api.load.mockResolvedValue({ ...data(), settlements: [settlement('b', { client_name: 'Bianca Trial', status: 'settled', settlement_date: '2026-12-03', pre_settlement_check_completed: true, commission_paid: true })] });
    show(); await rowFor('Bianca Trial'); fireEvent.click(screen.getByTestId('filter-missing')); expect(screen.queryAllByTestId('row-name')).toHaveLength(0);
  });
});
