// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useSearchParams } from 'react-router-dom';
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
import { TargetsTab } from '@/components/settlements/TargetsTab';
import { PerformanceTab } from '@/components/settlements/PerformanceTab';
import { AttentionTab } from '@/components/settlements/AttentionTab';
import { DealPanel } from '@/components/settlements/DealPanel';
import type { DealPanelData } from '@/lib/dealPanel';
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
    settlement('e', { client_name: 'Erin Estimate', lead_id: 'lead-e', settlement_date: '2026-12-29', loan_amount: 350_000, pre_settlement_check_completed: true }),
  ],
  lookups: { leads: { 'lead-a': { id: 'lead-a', status: 'in_progress', wip_status: 'pending_settlement', source: 'google', loan_purpose: null, assigned_to: null, referral_partner_id: null, referred_by_contact_id: null, settled_date: null }, 'lead-e': { id: 'lead-e', status: 'in_progress', wip_status: 'formal_approval', source: 'google', loan_purpose: null, assigned_to: null, referral_partner_id: null, referred_by_contact_id: null, settled_date: null } }, stageLabel: lead => ({ pending_settlement: 'Pending Settlement', formal_approval: 'Formal Approval' } as Record<string, string>)[lead.wip_status || ''] ?? null, splits: [], people: { 'dm-user': 'Damian Medici' }, contacts: {} },
  targets: [{ target_period: 'quarterly', target_year: 2026, target_month: 10, target_amount: 2_800_000 }],
});
const api = { load: vi.fn(), saveTick: vi.fn(), saveQuarterTarget: vi.fn(), clearQuarterTarget: vi.fn(), saveManual: vi.fn(), setProjectedDate: vi.fn(), markSettled: vi.fn(), setStage: vi.fn(), setSettledDate: vi.fn(), setAmount: vi.fn(), markLost: vi.fn(), reopen: vi.fn() };
const block = (kind: 'current' | 'upcoming') => within(screen.getByTestId(kind === 'current' ? 'quarter-2026-10' : 'quarter-2027-1'));
/** The Settlements tabs as the page switches them: by the view in the address. */
function Tabs() { const [params] = useSearchParams(); const view = params.get('view'); const props = { api: api as unknown as typeof whiteboardApi, today: TODAY }; return view === 'targets' ? <TargetsTab {...props} /> : view === 'performance' ? <PerformanceTab {...props} /> : view === 'attention' ? <AttentionTab {...props} /> : <Whiteboard {...props} />; }
const dealData = (): DealPanelData => ({
  lead: { id: 'lead-a', first_name: 'Alex', last_name: 'Pilot', opportunity_name: null, email: 'alex@example.com', phone: '0400 000 000', loan_amount: 500_000, loan_purpose: 'purchase', application_reference: 'APP-1', estimated_settlement_date: '2026-12-18', settled_date: null, lodged_date: '2026-11-01', approved_date: null, co_applicant_contact_id: null, co_applicant_contact_id_2: null, co_applicant_contact_id_3: null },
  splits: [{ id: 's1', amount: 300_000, lender: 'CBA', security_address: '1 A St', application_id: 'X1', settled: false, settled_date: null }, { id: 's2', amount: 200_000, lender: 'CBA', security_address: '1 A St', application_id: 'X2', settled: false, settled_date: null }],
  notes: [{ id: 'n1', content: '📅 Projected settlement date changed from Settlements: 2026-12-10 → 2026-12-18', created_at: '2026-12-14T01:00:00Z', author_id: 'dm-user' }],
  tasks: [{ id: 't1', title: 'Chase discharge', due_date: '2026-12-10T00:00:00Z', completed: false }, { id: 't2', title: 'Old', due_date: null, completed: true }],
  docs: [{ status: 'approved', superseded_at: null }, { status: 'pending', superseded_at: null }, { status: 'pending', superseded_at: '2026-12-01' }], authors: { 'dm-user': 'Damian Medici' }, coApplicants: ['Casey Pilot'],
});
const loadDeal = vi.fn();
function Where() { const location = useLocation(); return <p data-testid="where">{location.pathname}{location.search}</p>; }
const show = (path = '/admin/settlements') => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[path]}><Routes><Route path="/admin/settlements" element={<><Tabs /><DealPanel api={api as unknown as typeof whiteboardApi} today={TODAY} load={loadDeal} /><Where /></>} /><Route path="/admin" element={<Where />} /></Routes></MemoryRouter></QueryClientProvider>);
const rowFor = async (name: string) => (await screen.findByText(name, { selector: '[data-testid="row-name"]' })).closest('tr')!;
const rowNames = () => screen.getAllByTestId('row-name').map(n => n.textContent);

beforeEach(() => { vi.clearAllMocks(); db.calls.length = 0; db.targetRows = []; db.result = { data: [{ id: 'x' }], error: null }; auth.value = { effectiveBrokerId: 'dm-user', isPreviewMode: false }; api.load.mockImplementation(async () => data()); api.saveTick.mockResolvedValue(undefined); api.saveQuarterTarget.mockResolvedValue(undefined); api.clearQuarterTarget.mockResolvedValue(undefined); api.saveManual.mockResolvedValue(undefined); api.setProjectedDate.mockResolvedValue(undefined); loadDeal.mockImplementation(async () => dealData()); });
const targetsPath = '/admin/settlements?view=targets';
const showTargets = async () => { const view = show(targetsPath); await screen.findByTestId('quarter-cards'); return view; };

describe('the Whiteboard', () => {
  it('loads the signed-in brokerage only, titles the view, defaults to the current month and never shows another broker', async () => {
    show(); await rowFor('Alex Pilot');
    expect(api.load).toHaveBeenCalledWith('dm-user');
    expect(screen.getByTestId('whiteboard-title').textContent).toBe('Damian’s settlements'); expect(screen.getByTestId('period-label').textContent).toBe('December 2026');
    expect(rowNames()).toEqual(['Bianca Trial', 'Alex Pilot', 'Erin Estimate']); expect(screen.queryByText('Not Mine')).toBeNull();
    expect(within(screen.getByTestId('grid')).getAllByTestId('status-chip').map(c => c.textContent)).toEqual(['Settled', 'Booked', 'Estimated']);
  });
  it('the totals come from the period’s rows and reconcile', async () => {
    show(); await rowFor('Alex Pilot');
    expect(screen.getByTestId('total-loans').textContent).toContain('3'); expect(screen.getByTestId('total-value').textContent).toContain('$1,750,000');
    expect(screen.getByTestId('total-settled').textContent).toContain('$900,000'); expect(screen.getByTestId('total-to-settle').textContent).toContain('$850,000');
    expect(screen.queryByTestId('total-target')).toBeNull(); expect(screen.getByTestId('totals').children).toHaveLength(4);
  });
  it('period toggle and next / previous move the grid and the label', async () => {
    show(); await rowFor('Alex Pilot');
    fireEvent.click(screen.getByLabelText('Next period')); expect(screen.getByTestId('period-label').textContent).toBe('January 2027'); expect(rowNames()).toEqual(['Dana January']);
    fireEvent.click(screen.getByLabelText('Previous period')); fireEvent.click(screen.getByTestId('period-quarter'));
    expect(screen.getByTestId('period-label').textContent).toBe('FY27 Q2 (Oct – Dec 2026)');
    fireEvent.click(screen.getByTestId('period-fy')); expect(screen.getByTestId('period-label').textContent).toBe('FY27 (Jul 2026 – Jun 2027)'); expect(rowNames()).toHaveLength(4);
  });
  it('search and filters narrow the grid, say so, and leave the totals alone', async () => {
    show(); await rowFor('Alex Pilot');
    expect(screen.getByTestId('narrow-note').textContent).toContain('the totals above match this grid');
    fireEvent.click(screen.getByTestId('filter-settled')); expect(rowNames()).toEqual(['Bianca Trial']);
    expect(screen.getByTestId('narrow-note').textContent).toContain('Showing 1 of 3'); expect(screen.getByTestId('narrow-note').textContent).toContain('The totals above still cover all of December 2026');
    expect(screen.getByTestId('total-value').textContent).toContain('$1,750,000');
    fireEvent.click(screen.getByTestId('filter-booked')); expect(rowNames()).toEqual(['Alex Pilot', 'Erin Estimate']);
    fireEvent.click(screen.getByTestId('filter-missing')); expect(rowNames()).toEqual(['Bianca Trial', 'Alex Pilot']);
    fireEvent.click(screen.getByTestId('filter-all')); fireEvent.change(screen.getByLabelText('Search by client, lender or address'), { target: { value: 'anz' } }); expect(rowNames()).toEqual(['Bianca Trial']);
  });
  it('sorts by amount as well as date', async () => {
    show(); await rowFor('Alex Pilot');
    fireEvent.click(screen.getByTestId('sort-amount')); expect(rowNames()).toEqual(['Bianca Trial', 'Alex Pilot', 'Erin Estimate']);
    fireEvent.click(screen.getByTestId('sort-amount')); expect(rowNames()).toEqual(['Erin Estimate', 'Alex Pilot', 'Bianca Trial']);
    fireEvent.click(screen.getByTestId('sort-date')); expect(rowNames()).toEqual(['Bianca Trial', 'Alex Pilot', 'Erin Estimate']);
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
  it('lead sources break the period down', async () => {
    show(); await rowFor('Alex Pilot'); expect(screen.getAllByTestId('source-row').map(r => r.textContent)).toEqual(['Google3 · $1,750,000']);
  });
  it('only a hand-entered row has an Edit button, and its details can be corrected', async () => {
    show(); const manual = await rowFor('Bianca Trial'); expect(within(await rowFor('Alex Pilot')).queryByTestId('edit-manual')).toBeNull();
    fireEvent.click(within(manual).getByTestId('edit-manual'));
    const dialog = await screen.findByTestId('manual-dialog'); expect(dialog.textContent).toContain('Edit the settlement for Bianca Trial'); expect(dialog.textContent).toContain('entered by hand'); expect(dialog.textContent).not.toMatch(/delete/i);
    fireEvent.change(screen.getByLabelText('Client name'), { target: { value: ' ' } }); fireEvent.click(screen.getByTestId('save-manual'));
    expect((await screen.findByTestId('manual-error')).textContent).toBe('Enter the client name.'); expect(api.saveManual).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Client name'), { target: { value: 'Bianca Trial-Smith' } }); fireEvent.change(screen.getByLabelText('Loan amount'), { target: { value: '950000' } }); fireEvent.click(screen.getByTestId('save-manual'));
    await waitFor(() => expect(api.saveManual).toHaveBeenCalledWith('b', { client_name: 'Bianca Trial-Smith', settlement_date: '2026-12-03', loan_amount: 950_000, status: 'settled', lender: 'ANZ', application_type: 'Purchase', lead_source: 'google', contact_name: null, security_address: '1 A St' }));
    expect(within(await rowFor('Bianca Trial-Smith')).getByText('$950,000')).toBeTruthy(); expect(screen.getByTestId('total-value').textContent).toContain('$1,800,000');
    expect(toasts.success).toHaveBeenCalledWith('Settlement for Bianca Trial-Smith updated');
  });
  it('a failed correction changes nothing on screen and says so', async () => {
    api.saveManual.mockRejectedValue(new Error('offline')); vi.spyOn(console, 'error').mockImplementation(() => {});
    show(); fireEvent.click(within(await rowFor('Bianca Trial')).getByTestId('edit-manual')); await screen.findByTestId('manual-dialog');
    fireEvent.change(screen.getByLabelText('Client name'), { target: { value: 'Changed' } }); fireEvent.click(screen.getByTestId('save-manual'));
    expect((await screen.findByTestId('manual-error')).textContent).toBe('Not saved. Nothing was changed — please try again.'); expect(screen.queryByText('Changed', { selector: '[data-testid="row-name"]' })).toBeNull();
  });
  it('a row with a deal opens the deal panel without leaving Settlements, and never the edit form', async () => {
    show(); fireEvent.click(await rowFor('Alex Pilot')); expect(screen.getByTestId('where').textContent).toBe('/admin/settlements?deal=lead-a'); expect(await screen.findByTestId('deal-panel')).toBeTruthy(); expect(screen.queryByTestId('manual-dialog')).toBeNull(); expect(api.saveManual).not.toHaveBeenCalled();
  });
  it('sample mode shows made-up rows and saves nothing', async () => {
    auth.value = { effectiveBrokerId: null, isPreviewMode: true };
    show('/admin/settlements?preview=true'); const row = await rowFor('Tara Thisweek (Sample)');
    expect(api.load).not.toHaveBeenCalled(); expect(screen.queryByText('Other Broker (Sample)')).toBeNull();
    fireEvent.click(within(row).getByTestId('tick-pre_settlement_check_completed'));
    await waitFor(() => expect(screen.getByTestId('tick-feedback').textContent).toContain('(sample — not saved)'));
    expect(api.saveTick).not.toHaveBeenCalled(); expect(within(await rowFor('Tara Thisweek (Sample)')).getByTestId('tick-pre_settlement_check_completed').getAttribute('aria-checked')).toBe('true');
    fireEvent.click(await rowFor('Rosa Settled (Sample)')); expect(await screen.findByTestId('deal-panel-sample')).toBeTruthy(); expect(loadDeal).not.toHaveBeenCalled(); expect(screen.getByTestId('open-full-deal').getAttribute('href')).toBe('/admin?lead=sample-lead-st-7&preview=true');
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
  const cells = (testId: string) => screen.getAllByTestId(testId).map(r => [...r.children].map(c => c.textContent));
  it('this month shows what remains first, then what has settled, then the full month, with totals that add up', async () => {
    show(); await rowFor('Alex Pilot'); const month = screen.getByTestId('coming-month');
    expect(month.textContent).toContain('Coming up this month · December 2026'); expect(screen.getByTestId('coming-month-count').textContent).toBe('3');
    expect(screen.getByTestId('coming-month-remaining').textContent).toBe('Remaining to settle$850,0002 loans'); expect(screen.getByTestId('coming-month-settled').textContent).toBe('Settled this month$900,0001 loan'); expect(screen.getByTestId('coming-month-total').textContent).toBe('Month total$1,750,0003 loans');
    expect(screen.getByTestId('coming-month-split').textContent).toBe('Remaining is 1 loan booked · $500,000 and 1 loan estimated · $350,000.');
    expect(cells('coming-month-remaining-row')).toEqual([['18/12/2026', 'Alex Pilot', 'CBA', 'BookedPending Settlement', '$500,000'], ['29/12/2026', 'Erin Estimate', 'CBA', 'EstimatedFormal Approval', '$350,000']]);
    expect(cells('coming-month-settled-row')).toEqual([['03/12/2026', 'Bianca Trial', 'ANZ', 'Settled', '$900,000']]);
    expect(cells('coming-month-all-row').map(c => c[1])).toEqual(['Bianca Trial', 'Alex Pilot', 'Erin Estimate']);
    const order = (a: Element, b: Element) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
    expect(order(screen.getByTestId('coming-month-remaining-list'), screen.getByTestId('coming-month-settled-list'))).toBeTruthy(); expect(order(screen.getByTestId('coming-month-settled-list'), screen.getByTestId('coming-month-all-list'))).toBeTruthy();
    expect(order(screen.getByTestId('coming-panels'), screen.getByTestId('grid'))).toBeTruthy(); expect(screen.getByTestId('coming-panels').textContent).not.toContain('Not Mine');
    expect(screen.getByTestId('total-loans').textContent).toContain('3'); expect(screen.getByTestId('total-value').textContent).toContain('$1,750,000'); expect(screen.getByTestId('total-settled').textContent).toContain('$900,000'); expect(screen.getByTestId('total-to-settle').textContent).toContain('$850,000');
  });
  it('an earlier date this month that has not settled is listed as overdue', async () => {
    api.load.mockResolvedValue({ ...data(), settlements: [settlement('late', { client_name: 'Larry Late', settlement_date: '2026-12-08' })] });
    show(); await rowFor('Larry Late'); const row = within(screen.getByTestId('coming-month-remaining-list')).getByTestId('coming-month-remaining-row');
    expect(within(row).getByTestId('overdue').textContent).toBe('Overdue'); expect(screen.getByTestId('coming-month-remaining').textContent).toContain('$500,000');
  });
  it('the upcoming quarter lists every deal with a projected date, booked or estimated, with subtotals that add up', async () => {
    api.load.mockResolvedValue({ ...data(), settlements: [...data().settlements, settlement('f', { client_name: 'Faye February', lead_id: 'lead-e', settlement_date: '2027-02-20', loan_amount: 400_000, lender: 'NAB' })] });
    show(); await rowFor('Alex Pilot'); const quarter = screen.getByTestId('coming-quarter');
    expect(quarter.textContent).toContain('Upcoming quarter · Jan–Mar 2027'); expect(screen.getByTestId('coming-quarter-count').textContent).toBe('2');
    expect(screen.getByTestId('coming-quarter-booked').textContent).toBe('Booked$250,0001 loan'); expect(screen.getByTestId('coming-quarter-estimated').textContent).toBe('Estimated (not booked)$400,0001 loan'); expect(screen.getByTestId('coming-quarter-total').textContent).toBe('Total pipeline$650,0002 loans');
    expect(cells('coming-quarter-row')).toEqual([['10/01/2027', 'Dana January', 'CBA', 'Booked', '$250,000'], ['20/02/2027', 'Faye February', 'NAB', 'EstimatedFormal Approval', '$400,000']]);
  });
  it('is not changed by the period toggle, the filters or the search', async () => {
    show(); await rowFor('Alex Pilot'); const before = screen.getByTestId('coming-panels').textContent;
    fireEvent.click(screen.getByTestId('period-fy')); fireEvent.click(screen.getByLabelText('Previous period')); fireEvent.click(screen.getByTestId('filter-settled'));
    fireEvent.change(screen.getByLabelText('Search by client, lender or address'), { target: { value: 'zzz' } });
    expect(screen.queryAllByTestId('row-name')).toHaveLength(0); expect(screen.getByTestId('coming-panels').textContent).toBe(before);
  });
  it('shows a clean empty state with zero totals', async () => {
    api.load.mockResolvedValue({ ...data(), settlements: [settlement('b', { client_name: 'Bianca Trial', status: 'settled', settlement_date: '2026-12-03' })] });
    show(); await rowFor('Bianca Trial');
    expect(screen.getByTestId('coming-month-empty').textContent).toBe('Nothing else is due to settle in December 2026.'); expect(screen.getByTestId('coming-quarter-empty').textContent).toBe('No deal has a projected settlement date in Jan–Mar 2027 yet.');
    expect(screen.getByTestId('coming-month-remaining').textContent).toContain('$0'); expect(screen.getByTestId('coming-quarter-count').textContent).toBe('0'); expect(screen.queryByTestId('coming-month-split')).toBeNull();
  });
  it('clicking a loan opens its panel, and the panel can show it in the grid', async () => {
    show(); await rowFor('Alex Pilot'); fireEvent.click(within(screen.getByTestId('coming-quarter')).getByText('Dana January'));
    expect((await screen.findByTestId('deal-panel-name')).textContent).toBe('Dana January'); expect(screen.getByTestId('period-label').textContent).toBe('December 2026');
    fireEvent.click(screen.getByTestId('panel-show-in-grid'));
    await waitFor(() => expect(screen.getByTestId('period-label').textContent).toBe('January 2027')); expect(rowNames()).toEqual(['Dana January']); expect(screen.queryByTestId('deal-panel')).toBeNull();
  });
});

describe('changing a projected settlement date from Settlements', () => {
  /** A stand-in for the database: the deal's date and its settlement row move together, and a fresh load reads them back. */
  const stored = () => { let list = data().settlements; api.load.mockImplementation(async () => ({ ...data(), settlements: list })); api.setProjectedDate.mockImplementation(async (target: { settlementId: string | null }, date: string) => { list = list.map(s => s.id === target.settlementId ? { ...s, settlement_date: date } : s); }); };
  const pick = async (scope: HTMLElement, date: string) => { fireEvent.click(within(scope).getByTestId('date-edit')); const input = await screen.findByTestId('date-input'); fireEvent.change(input, { target: { value: date } }); };
  it('a settled loan shows its actual date and cannot be changed; an unsettled one has a deliberate edit control', async () => {
    show(); const settled = await rowFor('Bianca Trial'); expect(within(settled).queryByTestId('date-edit')).toBeNull(); expect(within(settled).getByTestId('date-settled').textContent).toBe('03/12/2026');
    expect(within(await rowFor('Alex Pilot')).getByTestId('date-edit').getAttribute('aria-label')).toBe('Change the projected settlement date for Alex Pilot, now 18/12/2026');
    expect(within(screen.getByTestId('coming-month-settled-list')).queryByTestId('date-edit')).toBeNull(); expect(within(screen.getByTestId('coming-month-remaining-list')).getAllByTestId('date-edit')).toHaveLength(2); expect(within(screen.getByTestId('coming-quarter')).getAllByTestId('date-edit')).toHaveLength(1);
    expect(screen.queryByTestId('date-popover')).toBeNull();
  });
  it('opening the picker and cancelling changes nothing, and Save is off until a different date is chosen', async () => {
    show(); const row = await rowFor('Alex Pilot'); fireEvent.click(within(row).getByTestId('date-edit'));
    expect((await screen.findByTestId('date-save')).hasAttribute('disabled')).toBe(true); expect(screen.getByTestId('where').textContent).toBe('/admin/settlements');
    fireEvent.change(screen.getByTestId('date-input'), { target: { value: '2027-01-20' } }); expect(screen.getByTestId('date-change').textContent).toBe('18/12/2026 → 20/01/2027'); expect(screen.getByTestId('date-save').hasAttribute('disabled')).toBe(false);
    fireEvent.click(screen.getByTestId('date-cancel')); await waitFor(() => expect(screen.queryByTestId('date-popover')).toBeNull());
    expect(api.setProjectedDate).not.toHaveBeenCalled(); expect(within(await rowFor('Alex Pilot')).getByTestId('date-edit').textContent).toBe('18/12/2026');
  });
  it('saving from the grid writes the deal, moves the loan out of December into January and Jan–Mar, and every total follows', async () => {
    stored(); show(); await pick(await rowFor('Alex Pilot'), '2027-01-20'); fireEvent.click(screen.getByTestId('date-save'));
    await waitFor(() => expect(api.setProjectedDate).toHaveBeenCalledWith({ settlementId: 'a', leadId: 'lead-a' }, '2027-01-20'));
    await waitFor(() => expect(rowNames()).toEqual(['Bianca Trial', 'Erin Estimate']));
    expect(screen.getByTestId('total-value').textContent).toContain('$1,250,000'); expect(screen.getByTestId('total-to-settle').textContent).toContain('$350,000');
    expect(screen.getByTestId('coming-month-total').textContent).toBe('Month total$1,250,0002 loans'); expect(screen.getByTestId('coming-month-remaining').textContent).toBe('Remaining to settle$350,0001 loan');
    expect(screen.getByTestId('coming-quarter-total').textContent).toBe('Total pipeline$750,0002 loans'); expect(screen.getByTestId('coming-quarter-booked').textContent).toBe('Booked$750,0002 loans');
    expect(screen.getAllByTestId('coming-quarter-row').map(r => r.children[1].textContent)).toEqual(['Dana January', 'Alex Pilot']);
    expect(toasts.success).toHaveBeenCalledWith('Alex Pilot: projected settlement 18/12/2026 → 20/01/2027', { description: 'Moved from December 2026 to January 2027 (Jan–Mar 2027). The deal’s estimated settlement date and timeline are updated.' });
    await waitFor(() => expect(api.load).toHaveBeenCalledTimes(2));
  });
  it('saving from the Upcoming quarter list moves the loan too, and the targets and Performance tabs agree afterwards', async () => {
    stored(); const view = show(); await rowFor('Alex Pilot'); await pick(screen.getByTestId('coming-quarter'), '2026-12-22'); fireEvent.click(screen.getByTestId('date-save'));
    await waitFor(() => expect(api.setProjectedDate).toHaveBeenCalledWith({ settlementId: 'd', leadId: null }, '2026-12-22'));
    await waitFor(() => expect(screen.getByTestId('coming-quarter-count').textContent).toBe('0')); expect(screen.getByTestId('coming-month-total').textContent).toBe('Month total$2,000,0004 loans');
    view.unmount(); await showTargets(); expect(block('current').getByTestId('target-total').textContent).toContain('4 loans · $2,000,000'); expect(block('upcoming').getByTestId('target-total').textContent).toContain('0 loans · $0');
  });
  it('a failed save leaves the old date on screen everywhere and says so', async () => {
    api.setProjectedDate.mockRejectedValue(new Error('offline')); vi.spyOn(console, 'error').mockImplementation(() => {});
    show(); await pick(await rowFor('Alex Pilot'), '2027-01-20'); fireEvent.click(screen.getByTestId('date-save'));
    await waitFor(() => expect(toasts.error).toHaveBeenCalledWith('Couldn’t change the date for Alex Pilot', { description: 'It is still 18/12/2026 — nothing was changed. Please try again.' }));
    fireEvent.click(screen.getByTestId('date-cancel')); expect(within(await rowFor('Alex Pilot')).getByTestId('date-edit').textContent).toBe('18/12/2026');
    expect(rowNames()).toEqual(['Bianca Trial', 'Alex Pilot', 'Erin Estimate']); expect(screen.getByTestId('coming-month-total').textContent).toBe('Month total$1,750,0003 loans'); expect(toasts.success).not.toHaveBeenCalled();
  });
  it('sample mode moves the date on screen only', async () => {
    auth.value = { effectiveBrokerId: null, isPreviewMode: true };
    show('/admin/settlements?preview=true'); await pick(await rowFor('Tara Thisweek (Sample)'), '2026-12-30'); fireEvent.click(screen.getByTestId('date-save'));
    await waitFor(() => expect(within(screen.getAllByText('Tara Thisweek (Sample)', { selector: '[data-testid="row-name"]' })[0].closest('tr')!).getByTestId('date-edit').textContent).toBe('30/12/2026'));
    expect(api.setProjectedDate).not.toHaveBeenCalled(); expect(toasts.success.mock.calls[0][0]).toContain('(sample — not saved)');
  });
  it('the save sends the settlement, its deal and the new date to the one database action, and rejects a bad date', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { changed: true }, error: null }); const { supabase } = await import('@/integrations/supabase/client'); (supabase as unknown as { rpc: unknown }).rpc = rpc;
    await whiteboardApi.setProjectedDate({ settlementId: 's1', leadId: 'l1' }, '2027-01-20');
    expect(rpc).toHaveBeenCalledWith('settlement_set_projected_date', { _settlement_id: 's1', _lead_id: 'l1', _new_date: '2027-01-20' }); expect(db.calls).toHaveLength(0);
    await expect(whiteboardApi.setProjectedDate({ settlementId: 's1', leadId: null }, 'soon')).rejects.toThrow('Choose a date'); await expect(whiteboardApi.setProjectedDate({ settlementId: null, leadId: null }, '2027-01-20')).rejects.toThrow('Nothing to change');
    rpc.mockResolvedValue({ data: null, error: new Error('This loan has settled') }); await expect(whiteboardApi.setProjectedDate({ settlementId: 's1', leadId: 'l1' }, '2027-01-20')).rejects.toThrow('This loan has settled'); expect(rpc).toHaveBeenCalledTimes(2);
  });
});

describe('the Needs attention tab', () => {
  it('lists the client, date and what is missing, away from the Whiteboard, and its arrow shows the loan in the grid', async () => {
    show('/admin/settlements?view=attention&p=fy&f=settled'); const items = await screen.findAllByTestId('attention-item');
    expect(screen.getByTestId('attention-total').textContent).toBe('1'); expect(items.map(i => i.textContent)).toEqual(['Alex Pilot']);
    expect(screen.getByTestId('attention').textContent).toContain('18/12/2026'); expect(screen.getByTestId('attention').textContent).toContain('no pre-settle check'); expect(screen.queryByTestId('grid')).toBeNull();
    fireEvent.click(screen.getByTestId('attention-jump'));
    await waitFor(() => expect((document.getElementById('wb-row-a') as HTMLElement).getAttribute('data-highlight')).toBe('true'));
    expect(screen.getByTestId('period-label').textContent).toBe('December 2026'); expect(screen.getByTestId('where').textContent).not.toMatch(/view=|hl=|f=/);
  });
  it('its missing-ticks button opens the Whiteboard grid on the Missing ticks filter', async () => {
    show('/admin/settlements?view=attention'); fireEvent.click(await screen.findByTestId('attention-missing'));
    await rowFor('Alex Pilot'); expect(screen.getByTestId('filter-missing').getAttribute('aria-pressed')).toBe('true'); expect(screen.getByTestId('where').textContent).toBe('/admin/settlements?f=missing');
  });
  it('shows a calm all clear when nothing needs attention', async () => {
    api.load.mockResolvedValue({ ...data(), settlements: [settlement('a', { client_name: 'Alex Pilot', pre_settlement_check_completed: true })] });
    show('/admin/settlements?view=attention'); expect((await screen.findByTestId('attention-clear')).textContent).toContain('All clear.'); expect(screen.queryByTestId('attention-item')).toBeNull();
  });
});

describe('Performance by period', () => {
  const fig = (id: string) => screen.getByTestId(`perf-${id}`).textContent;
  it('defaults to the current month, with no target invented for a month', async () => {
    show('/admin/settlements?view=performance'); await screen.findByTestId('performance-figures');
    expect(screen.getByTestId('period-label').textContent).toBe('December 2026');
    expect(fig('settled')).toBe('Settled$900,0001 loan'); expect(fig('booked')).toBe('Booked$500,0001 loan'); expect(fig('estimated')).toBe('Estimated (not booked)$350,0001 loan'); expect(fig('total')).toBe('Total (settled + pipeline)$1,750,0003 loans');
    expect(fig('target')).toContain('No target'); expect(fig('target')).toContain('Targets are quarterly'); expect(fig('target')).not.toContain('%');
  });
  it('a quarter uses that quarter’s target and a financial year the set quarter targets added up', async () => {
    show('/admin/settlements?view=performance'); await screen.findByTestId('performance-figures'); fireEvent.click(screen.getByTestId('period-quarter'));
    expect(screen.getByTestId('period-label').textContent).toBe('FY27 Q2 (Oct – Dec 2026)'); expect(fig('total')).toContain('$1,750,000'); expect(fig('target')).toContain('62% of $2,800,000'); expect(fig('target')).toContain('$1,050,000 to go');
    fireEvent.click(screen.getByLabelText('Next period')); expect(screen.getByTestId('period-label').textContent).toBe('FY27 Q3 (Jan – Mar 2027)'); expect(fig('settled')).toContain('$0'); expect(fig('booked')).toBe('Booked$250,0001 loan'); expect(fig('target')).toContain('No target is set for Jan–Mar 2027');
    expect(screen.getByTestId('performance-empty').textContent).toContain('Nothing settled in FY27 Q3');
    fireEvent.click(screen.getByTestId('period-fy')); expect(screen.getByTestId('period-label').textContent).toBe('FY27 (Jul 2026 – Jun 2027)'); expect(fig('total')).toBe('Total (settled + pipeline)$2,000,0004 loans'); expect(fig('target')).toContain('71% of $2,800,000'); expect(fig('target')).toContain('1 of 4 quarters');
  });
});

describe('the Quarterly Targets tab', () => {
  it('shows all four quarters of the current financial year, with the current quarter highlighted', async () => {
    await showTargets();
    expect(screen.getByTestId('fy-label').textContent).toBe('FY27 (Jul 2026 – Jun 2027)');
    expect([...screen.getByTestId('quarter-cards').children].map(card => within(card as HTMLElement).getByTestId('target-quarter').textContent)).toEqual(['Jul–Sep 2026', 'Oct–Dec 2026', 'Jan–Mar 2027', 'Apr–Jun 2027']);
    expect([...screen.getByTestId('quarter-cards').children].map(card => card.getAttribute('data-current'))).toEqual(['false', 'true', 'false', 'false']); expect(screen.getAllByTestId('current-quarter')).toHaveLength(1);
  });
  it('this quarter: target, settled, booked, estimated, total, % of target and what remains', async () => {
    await showTargets(); const now = block('current');
    expect(now.getByTestId('target-amount').textContent).toBe('$2,800,000');
    expect(now.getByTestId('target-settled').textContent).toContain('1 loan · $900,000'); expect(now.getByTestId('target-booked').textContent).toContain('1 loan · $500,000'); expect(now.getByTestId('target-estimated').textContent).toContain('1 loan · $350,000');
    expect(now.getByTestId('target-pipeline').textContent).toContain('2 loans · $850,000'); expect(now.getByTestId('target-total').textContent).toContain('3 loans · $1,750,000');
    expect(now.getByTestId('target-pct').textContent).toBe('62%'); expect(now.getByTestId('target-remaining').textContent).toBe('$1,050,000 to go'); expect(now.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('62');
  });
  it('a quarter with no target shows its figures, a Set quarterly target action and no percentage', async () => {
    await showTargets(); const next = block('upcoming');
    expect(next.getByTestId('target-amount').textContent).toBe('Not set'); expect(next.getByTestId('set-target').textContent).toBe('Set quarterly target');
    expect(next.queryByTestId('target-pct')).toBeNull(); expect(next.queryByTestId('target-remaining')).toBeNull(); expect(next.queryByRole('progressbar')).toBeNull(); expect(next.getByTestId('target-none').textContent).not.toContain('%');
    expect(next.getByTestId('target-booked').textContent).toContain('1 loan · $250,000'); expect(next.getByTestId('target-total').textContent).toContain('1 loan · $250,000');
  });
  it('the year row adds the four quarters up against the targets that are set, and says how many are set', async () => {
    await showTargets(); const year = within(screen.getByTestId('year-total'));
    expect(year.getByTestId('year-target').textContent).toBe('$2,800,000'); expect(screen.getByTestId('year-note').textContent).toContain('1 of 4 quarters');
    expect(year.getByTestId('target-settled').textContent).toContain('1 loan · $900,000'); expect(year.getByTestId('target-booked').textContent).toContain('2 loans · $750,000'); expect(year.getByTestId('target-estimated').textContent).toContain('1 loan · $350,000');
    expect(year.getByTestId('target-total').textContent).toContain('4 loans · $2,000,000'); expect(year.getByTestId('target-pct').textContent).toBe('71%'); expect(year.getByTestId('target-remaining').textContent).toBe('$800,000 to go');
  });
  it('previous and next show other financial years, each with its own four quarters and targets', async () => {
    await showTargets(); fireEvent.click(screen.getByLabelText('Next financial year'));
    expect(screen.getByTestId('fy-label').textContent).toBe('FY28 (Jul 2027 – Jun 2028)'); expect(screen.getAllByTestId('target-quarter').map(n => n.textContent)).toEqual(['Jul–Sep 2027', 'Oct–Dec 2027', 'Jan–Mar 2028', 'Apr–Jun 2028']);
    expect(screen.queryByTestId('current-quarter')).toBeNull(); expect(screen.getByTestId('year-target').textContent).toBe('Not set'); expect(screen.getByTestId('where').textContent).toContain('fy=2028');
    fireEvent.click(within(screen.getByTestId('quarter-2027-7')).getByTestId('set-target')); fireEvent.change(screen.getByLabelText('Quarterly target for Jul–Sep 2027'), { target: { value: '750000' } }); fireEvent.click(screen.getByTestId('save-target'));
    await waitFor(() => expect(api.saveQuarterTarget).toHaveBeenCalledWith('dm-user', 2027, 7, 750_000));
    fireEvent.click(screen.getByText('This year')); expect(screen.getByTestId('fy-label').textContent).toBe('FY27 (Jul 2026 – Jun 2027)'); expect(block('current').getByTestId('target-amount').textContent).toBe('$2,800,000');
  });
  it('sets the upcoming quarter’s target on its own', async () => {
    await showTargets(); fireEvent.click(block('upcoming').getByTestId('set-target'));
    fireEvent.change(screen.getByLabelText('Quarterly target for Jan–Mar 2027'), { target: { value: '1000000' } }); fireEvent.click(block('upcoming').getByTestId('save-target'));
    await waitFor(() => expect(api.saveQuarterTarget).toHaveBeenCalledWith('dm-user', 2027, 1, 1_000_000));
    await waitFor(() => expect(block('upcoming').getByTestId('target-amount').textContent).toBe('$1,000,000'));
    expect(block('upcoming').getByTestId('target-pct').textContent).toBe('25%'); expect(block('upcoming').getByTestId('target-remaining').textContent).toBe('$750,000 to go'); expect(screen.getByTestId('year-target').textContent).toBe('$3,800,000');
    expect(block('current').getByTestId('target-amount').textContent).toBe('$2,800,000'); expect(toasts.success).toHaveBeenCalledWith('Target for Jan–Mar 2027 set to $1,000,000'); expect(api.clearQuarterTarget).not.toHaveBeenCalled();
  });
  it('edits this quarter’s target, and shows the amount over once it is beaten', async () => {
    await showTargets(); fireEvent.click(block('current').getByTestId('edit-target'));
    const box = screen.getByLabelText('Quarterly target for Oct–Dec 2026') as HTMLInputElement; expect(box.value).toBe('$2,800,000');
    fireEvent.change(box, { target: { value: '$1,000,000' } }); fireEvent.click(block('current').getByTestId('save-target'));
    await waitFor(() => expect(api.saveQuarterTarget).toHaveBeenCalledWith('dm-user', 2026, 10, 1_000_000));
    await waitFor(() => expect(block('current').getByTestId('target-pct').textContent).toBe('175%')); expect(block('current').getByTestId('target-remaining').textContent).toBe('$750,000 over target');
    expect(block('upcoming').getByTestId('target-amount').textContent).toBe('Not set');
  });
  it('clears a target from the page after a confirmation', async () => {
    await showTargets(); fireEvent.click(block('current').getByTestId('clear-target')); expect(api.clearQuarterTarget).not.toHaveBeenCalled();
    fireEvent.click(block('current').getByTestId('confirm-clear-target'));
    await waitFor(() => expect(api.clearQuarterTarget).toHaveBeenCalledWith('dm-user', 2026, 10));
    await waitFor(() => expect(block('current').getByTestId('target-amount').textContent).toBe('Not set'));
    expect(block('current').queryByTestId('target-pct')).toBeNull(); expect(block('current').getByTestId('set-target')).toBeTruthy(); expect(block('current').getByTestId('target-total').textContent).toContain('$1,750,000');
    expect(toasts.success).toHaveBeenCalledWith('Target for Oct–Dec 2026 cleared'); expect(api.saveQuarterTarget).not.toHaveBeenCalled();
  });
  it('a blank or zero amount is not saved', async () => {
    await showTargets(); fireEvent.click(block('upcoming').getByTestId('set-target')); fireEvent.click(block('upcoming').getByTestId('save-target'));
    expect(block('upcoming').getByTestId('target-error').textContent).toBe('Enter a target above $0.'); expect(api.saveQuarterTarget).not.toHaveBeenCalled();
  });
  it('a failed save or clear leaves the target as it was and says so', async () => {
    api.saveQuarterTarget.mockRejectedValue(new Error('offline')); api.clearQuarterTarget.mockRejectedValue(new Error('offline')); vi.spyOn(console, 'error').mockImplementation(() => {});
    await showTargets(); fireEvent.click(block('current').getByTestId('edit-target'));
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
    let view = await showTargets(); fireEvent.click(block('upcoming').getByTestId('set-target'));
    fireEvent.change(screen.getByLabelText('Quarterly target for Jan–Mar 2027'), { target: { value: '500000' } }); fireEvent.click(block('upcoming').getByTestId('save-target'));
    await waitFor(() => expect(block('upcoming').getByTestId('target-amount').textContent).toBe('$500,000'));
    fireEvent.click(block('current').getByTestId('clear-target')); fireEvent.click(block('current').getByTestId('confirm-clear-target'));
    await waitFor(() => expect(block('current').getByTestId('target-amount').textContent).toBe('Not set'));
    view.unmount(); view = await showTargets();
    expect(block('upcoming').getByTestId('target-amount').textContent).toBe('$500,000'); expect(block('upcoming').getByTestId('target-pct').textContent).toBe('50%'); expect(block('current').getByTestId('target-amount').textContent).toBe('Not set');
  });
  it('sample mode changes a target on screen only', async () => {
    auth.value = { effectiveBrokerId: null, isPreviewMode: true };
    show('/admin/settlements?view=targets&preview=true'); await screen.findByTestId('quarter-cards');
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
  it('the Whiteboard no longer shows the needs-attention strip or the quarterly targets', async () => {
    show(); await rowFor('Alex Pilot');
    expect(screen.queryByTestId('attention')).toBeNull(); expect(screen.queryByTestId('attention-item')).toBeNull(); expect(document.body.textContent).not.toMatch(/needs attention/i);
    expect(screen.queryByTestId('target-section')).toBeNull(); expect(screen.queryByTestId('quarter-cards')).toBeNull(); expect(screen.queryByTestId('set-target')).toBeNull(); expect(screen.queryByText('Quarterly target')).toBeNull();
  });
  it('has no monthly target anywhere, on any tab or period', async () => {
    show(); await rowFor('Alex Pilot');
    for (const mode of ['month', 'quarter', 'fy']) { fireEvent.click(screen.getByTestId(`period-${mode}`)); expect(document.body.textContent).not.toMatch(/month(ly)? target|monthly targets/i); expect(screen.queryByTestId('total-target')).toBeNull(); }
    cleanup(); await showTargets(); expect(document.body.textContent).not.toMatch(/month(ly)? target|monthly targets/i); expect(screen.getAllByText('Quarterly target')).toHaveLength(4);
  });
  it('a settled row is not reported as missing a tick that no longer exists', async () => {
    api.load.mockResolvedValue({ ...data(), settlements: [settlement('b', { client_name: 'Bianca Trial', status: 'settled', settlement_date: '2026-12-03', pre_settlement_check_completed: true, commission_paid: true })] });
    show(); await rowFor('Bianca Trial'); fireEvent.click(screen.getByTestId('filter-missing')); expect(screen.queryAllByTestId('row-name')).toHaveLength(0);
  });
});

describe('the deal side panel', () => {
  const open = async (name = 'Alex Pilot', path = '/admin/settlements?p=quarter&f=booked&q=a') => { show(path); fireEvent.click(within(await rowFor(name)).getByTestId('row-name')); return within(await screen.findByTestId('deal-panel')); };
  const kept = () => { expect(screen.queryByTestId('deal-panel')).toBeNull(); expect(screen.getByTestId('where').textContent).toBe('/admin/settlements?p=quarter&f=booked&q=a'); expect(screen.getByTestId('filter-booked').getAttribute('aria-pressed')).toBe('true'); expect(screen.getByTestId('period-label').textContent).toBe('FY27 Q2 (Oct – Dec 2026)'); };
  it('opens over Settlements with the deal’s details, read through one load for that deal', async () => {
    const panel = await open();
    expect(screen.getByTestId('where').textContent).toBe('/admin/settlements?p=quarter&f=booked&q=a&deal=lead-a'); expect(screen.getByTestId('grid')).toBeTruthy();
    expect(panel.getByTestId('deal-panel-name').textContent).toBe('Alex Pilot'); expect(panel.getByTestId('deal-panel-amount').textContent).toBe('$500,000'); expect(panel.getByTestId('status-chip').textContent).toBe('Booked');
    await panel.findByTestId('panel-loan'); expect(loadDeal).toHaveBeenCalledWith('lead-a');
    expect(panel.getAllByTestId('panel-split')).toHaveLength(2); expect(panel.getByTestId('panel-client').textContent).toContain('alex@example.com'); expect(panel.getByTestId('panel-client').textContent).toContain('Casey Pilot');
    expect(panel.getByTestId('panel-doc-summary').textContent).toContain('1 approved'); expect(panel.getByTestId('panel-doc-summary').textContent).toContain('of 2 requested');
    expect(panel.getAllByTestId('panel-task')).toHaveLength(1); expect(panel.getByTestId('panel-task').textContent).toContain('Overdue'); expect(panel.getByTestId('panel-tasks').textContent).toContain('1 completed task');
    expect(panel.getByTestId('panel-note').textContent).toContain('Damian Medici'); expect(panel.getByTestId('send-client-email')).toBeTruthy();
  });
  it('closes by the X, by Escape and by a click outside, each leaving the tab, period, filter and search as they were', async () => {
    let panel = await open(); fireEvent.click(panel.getByTestId('deal-panel-close')); await waitFor(kept); cleanup();
    panel = await open(); fireEvent.keyDown(screen.getByTestId('deal-panel'), { key: 'Escape' }); await waitFor(kept); cleanup();
    await open(); fireEvent.pointerDown(screen.getByTestId('deal-panel-backdrop'), { button: 0 }); await waitFor(kept);
  });
  it('Open full deal goes to that deal’s full view', async () => {
    const panel = await open(); expect(panel.getByTestId('open-full-deal').getAttribute('href')).toBe('/admin?lead=lead-a');
    fireEvent.click(panel.getByTestId('open-full-deal')); await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/admin?lead=lead-a'));
  });
  it('a name is a real link to the full deal, so a Ctrl, Cmd or middle click is left to the browser and opens no panel', async () => {
    show(); const name = within(await rowFor('Alex Pilot')).getByTestId('row-name');
    expect(name.tagName).toBe('A'); expect(name.getAttribute('href')).toBe('/admin?lead=lead-a');
    for (const how of [{ ctrlKey: true }, { metaKey: true }, { button: 1 }]) { const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...how }); name.dispatchEvent(event); expect(event.defaultPrevented).toBe(false); }
    expect(screen.queryByTestId('deal-panel')).toBeNull(); expect(screen.getByTestId('where').textContent).toBe('/admin/settlements');
  });
  it('the date is changed in the panel through the same save as the grid, and the panel, grid and panels all follow', async () => {
    let list = data().settlements; api.load.mockImplementation(async () => ({ ...data(), settlements: list })); api.setProjectedDate.mockImplementation(async (target: { settlementId: string | null }, date: string) => { list = list.map(row => row.id === target.settlementId ? { ...row, settlement_date: date } : row); });
    const panel = await open('Alex Pilot', '/admin/settlements'); await panel.findByTestId('panel-loan');
    fireEvent.click(within(panel.getByTestId('panel-date')).getByTestId('date-edit')); fireEvent.change(await screen.findByTestId('date-input'), { target: { value: '2027-01-20' } }); fireEvent.click(screen.getByTestId('date-save'));
    await waitFor(() => expect(api.setProjectedDate).toHaveBeenCalledWith({ settlementId: 'a', leadId: 'lead-a' }, '2027-01-20'));
    await waitFor(() => expect(within(screen.getByTestId('panel-date')).getByTestId('date-edit').textContent).toContain('20/01/2027'));
    expect(screen.getByTestId('deal-panel-name').textContent).toBe('Alex Pilot'); expect(rowNames()).not.toContain('Alex Pilot'); expect(within(screen.getByTestId('coming-quarter')).getByText('Alex Pilot')).toBeTruthy();
    await waitFor(() => expect(loadDeal).toHaveBeenCalledTimes(2));
  });
  it('a settled loan’s date is read-only in the panel', async () => {
    api.load.mockResolvedValue({ ...data(), settlements: [settlement('b', { client_name: 'Bianca Trial', lead_id: 'lead-b', status: 'settled', settlement_date: '2026-12-03' })] });
    const panel = await open('Bianca Trial', '/admin/settlements'); expect(within(panel.getByTestId('panel-date')).getByTestId('date-settled').textContent).toBe('03/12/2026'); expect(panel.queryByTestId('date-edit')).toBeNull();
  });
  it('a hand-entered settlement opens a small panel that says there is no linked deal, loads no deal and offers no full deal', async () => {
    const panel = await open('Bianca Trial', '/admin/settlements');
    expect(screen.getByTestId('where').textContent).toBe('/admin/settlements?row=b'); expect(panel.getByTestId('no-linked-deal').textContent).toContain('No linked deal');
    expect(panel.getByTestId('panel-settlement').textContent).toContain('ANZ'); expect(panel.queryByTestId('open-full-deal')).toBeNull(); expect(panel.queryByTestId('panel-loan')).toBeNull(); expect(loadDeal).not.toHaveBeenCalled(); expect(screen.queryByTestId('manual-dialog')).toBeNull();
  });
  it('opens from the coming-up month list and from Needs attention, staying on that tab', async () => {
    show(); await rowFor('Alex Pilot'); fireEvent.click(within(screen.getByTestId('coming-month-remaining-list')).getByText('Erin Estimate'));
    expect((await screen.findByTestId('deal-panel-name')).textContent).toBe('Erin Estimate'); cleanup();
    show('/admin/settlements?view=attention'); fireEvent.click((await screen.findAllByTestId('attention-item'))[0]);
    expect((await screen.findByTestId('deal-panel-name')).textContent).toBe('Alex Pilot'); expect(screen.getByTestId('where').textContent).toBe('/admin/settlements?view=attention&deal=lead-a'); expect(screen.getByTestId('attention-tab')).toBeTruthy();
  });
  it('a failed read of the deal says so and keeps the settlement details', async () => {
    loadDeal.mockRejectedValue(new Error('offline')); const panel = await open('Alex Pilot', '/admin/settlements');
    expect((await panel.findByTestId('deal-panel-error')).textContent).toContain('couldn’t be loaded'); expect(panel.getByTestId('panel-settlement')).toBeTruthy();
  });
});

describe('editing a deal from the side panel', () => {
  const STAGES = [{ name: 'formal_approval', label: 'Formal Approval' }, { name: 'pending_settlement', label: 'Pending Settlement' }, { name: 'settled', label: 'Settled' }];
  const withStages = (patch: Partial<WhiteboardData> = {}) => { const d = data(); api.load.mockImplementation(async () => ({ ...d, lookups: { ...d.lookups, stages: STAGES, lostStatus: 'lost/archived' }, ...patch })); };
  const open = async (deal = 'lead-a') => { show(`/admin/settlements?q=a&deal=${deal}`); const panel = within(await screen.findByTestId('deal-panel')); await panel.findByTestId('panel-loan'); return panel; };
  beforeEach(() => { withStages(); for (const save of [api.markSettled, api.setStage, api.setSettledDate, api.setAmount, api.markLost, api.reopen]) save.mockResolvedValue(undefined); });
  it('lender and broker are shown as plain text, with no edit control', async () => {
    const panel = await open();
    for (const [card, label] of [['panel-settlement', 'Broker'], ['panel-loan', 'Lender']]) { const dd = within(panel.getByTestId(card)).getByText(label, { selector: 'dt' }).nextElementSibling!; expect(dd.textContent).toBe(label === 'Broker' ? 'Damian Medici' : 'CBA'); expect(dd.querySelector('button, input, select, [role="combobox"]')).toBeNull(); }
  });
  it('the amount is locked with the reason when the deal has loan splits, and editable when it has none', async () => {
    const panel = await open(); expect(panel.getByTestId('amount-locked').textContent).toBe('Set by its loan splits — change it on the full deal.'); expect(panel.queryByTestId('edit-amount')).toBeNull(); cleanup();
    loadDeal.mockImplementation(async () => ({ ...dealData(), splits: [] })); const free = await open();
    fireEvent.click(await free.findByTestId('edit-amount')); const box = free.getByTestId('amount-input') as HTMLInputElement;
    fireEvent.change(box, { target: { value: '0' } }); fireEvent.click(free.getByTestId('amount-save')); expect(free.getByTestId('amount-error').textContent).toBe('Enter a loan amount above $0.'); expect(api.setAmount).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: '612345' } }); expect(box.value).toBe('612,345'); fireEvent.click(free.getByTestId('amount-cancel')); expect(free.getByTestId('panel-amount').textContent).toContain('$500,000'); expect(api.setAmount).not.toHaveBeenCalled();
    fireEvent.click(free.getByTestId('edit-amount')); fireEvent.change(free.getByTestId('amount-input'), { target: { value: '612345' } }); fireEvent.click(free.getByTestId('amount-save'));
    await waitFor(() => expect(api.setAmount).toHaveBeenCalledWith('lead-a', 612345)); await waitFor(() => expect(free.queryByTestId('amount-input')).toBeNull()); expect(api.setAmount).toHaveBeenCalledTimes(1);
  });
  it('Mark lost asks first: Cancel saves nothing, and a double click on Confirm saves once', async () => {
    const panel = await open(); fireEvent.click(panel.getByTestId('mark-lost'));
    const text = (await screen.findByTestId('lost-dialog')).textContent!; expect(text).toContain('Alex Pilot'); expect(text).toContain('$500,000'); expect(text).toContain('Pending Settlement');
    fireEvent.click(screen.getByTestId('lost-dialog-cancel')); expect(screen.queryByTestId('lost-dialog')).toBeNull(); expect(api.markLost).not.toHaveBeenCalled();
    fireEvent.click(panel.getByTestId('mark-lost')); const confirm = await screen.findByTestId('lost-dialog-confirm'); fireEvent.click(confirm); fireEvent.click(confirm);
    await waitFor(() => expect(screen.queryByTestId('lost-dialog')).toBeNull()); expect(api.markLost).toHaveBeenCalledTimes(1); expect(api.markLost).toHaveBeenCalledWith('lead-a', 'lost/archived');
  });
  it('a settled deal offers Change for its date and no Mark settled or Mark lost; a future date is refused', async () => {
    const d = data(); withStages({ settlements: [settlement('b', { client_name: 'Bianca Trial', lead_id: 'lead-b', status: 'settled', settlement_date: '2026-12-03' })], lookups: { ...d.lookups, stages: STAGES, lostStatus: 'lost/archived', leads: { 'lead-b': { ...d.lookups.leads['lead-a'], id: 'lead-b', wip_status: 'settled', settled_date: '2026-12-03' } } } });
    const panel = await open('lead-b'); expect(panel.queryByTestId('mark-settled')).toBeNull(); expect(panel.queryByTestId('mark-lost')).toBeNull(); expect(panel.getByTestId('panel-settled-state').textContent).toContain('03/12/2026');
    fireEvent.click(panel.getByTestId('change-settled-date')); fireEvent.change(await screen.findByTestId('mark-settled-date'), { target: { value: '2099-01-01' } });
    expect(screen.getByTestId('mark-settled-problem').textContent).toContain('cannot be in the future'); expect((screen.getByTestId('mark-settled-confirm') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByTestId('mark-settled-date'), { target: { value: '2026-11-20' } }); fireEvent.click(screen.getByTestId('mark-settled-confirm'));
    await waitFor(() => expect(api.setSettledDate).toHaveBeenCalledWith('lead-b', '2026-11-20')); expect(api.setSettledDate).toHaveBeenCalledTimes(1);
  });
  it('a typed note is saved to the deal once and warns before the panel closes or leaves while it is unsaved', async () => {
    auth.value = { ...auth.value, user: { id: 'dm-user' } } as typeof auth.value; const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const panel = await open(); fireEvent.change(panel.getByTestId('note-input'), { target: { value: 'Rang the lender' } });
    fireEvent.click(panel.getByTestId('deal-panel-close')); fireEvent.click(panel.getByTestId('panel-show-in-grid')); fireEvent.click(panel.getByTestId('open-full-deal'));
    expect(ask).toHaveBeenCalledTimes(3); expect(screen.getByTestId('where').textContent).toBe('/admin/settlements?q=a&deal=lead-a'); expect((panel.getByTestId('note-input') as HTMLTextAreaElement).value).toBe('Rang the lender');
    fireEvent.click(panel.getByTestId('note-add')); await waitFor(() => expect((panel.getByTestId('note-input') as HTMLTextAreaElement).value).toBe(''));
    expect(db.calls.filter(c => c.table === 'notes' && c.op === 'insert').map(c => c.payload)).toEqual([{ lead_id: 'lead-a', content: 'Rang the lender', author_id: 'dm-user' }]);
    fireEvent.click(panel.getByTestId('deal-panel-close')); expect(ask).toHaveBeenCalledTimes(3); await waitFor(() => expect(screen.queryByTestId('deal-panel')).toBeNull()); ask.mockRestore();
  });
  it('a task is added to the deal and an open task is marked done', async () => {
    auth.value = { ...auth.value, user: { id: 'dm-user' } } as typeof auth.value; const panel = await open();
    fireEvent.change(panel.getByTestId('task-input'), { target: { value: 'Book settlement' } }); fireEvent.click(panel.getByTestId('task-add'));
    await waitFor(() => expect(db.calls.some(c => c.table === 'tasks' && c.op === 'insert')).toBe(true));
    expect(db.calls.find(c => c.table === 'tasks' && c.op === 'insert')!.payload).toMatchObject({ lead_id: 'lead-a', title: 'Book settlement', due_date: null, created_by: 'dm-user', assigned_to: 'dm-user' });
    fireEvent.click(panel.getByTestId('task-done')); await waitFor(() => expect(db.calls.some(c => c.table === 'tasks' && c.op === 'update')).toBe(true));
    const done = db.calls.find(c => c.table === 'tasks' && c.op === 'update')!; expect(done.payload).toMatchObject({ completed: true }); expect(done.filters).toEqual([['id', 't1'], ['completed', false]]);
  });
});
