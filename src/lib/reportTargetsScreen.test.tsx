// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ReportTargets } from '@/components/reports/ReportTargets';
import type { ReportLead, ReportTarget } from '@/lib/reports';
import { fyQuarters, type WbRow, type WbTarget } from '@/lib/whiteboard';

const TODAY = '2026-10-23';
const leads: ReportLead[] = Array.from({ length: 20 }, (_, i) => ({ id: `l${i}`, created_at: '2026-10-05T03:00:00', status: 'new', source: null, loan_amount: 500_000, lodged_date: i < 4 ? '2026-10-20' : null }));
const rows = [{ id: 's', date: '2026-10-10', status: 'settled', amount: 5_000_000 }, { id: 'b', date: '2026-11-10', status: 'booked', amount: 2_000_000 }, { id: 'e', date: '2026-12-10', status: 'estimated', amount: 1_000_000 }] as WbRow[];
const settlementTargets: WbTarget[] = [{ target_period: 'quarterly', target_year: 2026, target_month: 10, target_amount: 25_000_000 }];
const onChange = vi.fn(); const onSettlementChange = vi.fn();
const show = (targets: ReportTarget[] = []) => render(<MemoryRouter><ReportTargets leads={leads} rows={rows} settlementTargets={settlementTargets} targets={targets} quarters={fyQuarters(2027)} fyLabel="FY27" today={TODAY} onChange={onChange} onSettlementChange={onSettlementChange} /></MemoryRouter>);
const measure = (id: string) => within(screen.getByTestId(`rt-2026-10-${id}`));

beforeEach(() => { cleanup(); onChange.mockReset().mockResolvedValue(true); onSettlementChange.mockReset().mockResolvedValue(true); });

describe('Reports targets', () => {
  it('shows the current quarter first and the other three quarters below it', () => {
    show();
    const cards = screen.getAllByTestId(/^rt-quarter-/).map(c => c.getAttribute('data-testid'));
    expect(cards).toEqual(['rt-quarter-2026-10', 'rt-quarter-2026-7', 'rt-quarter-2027-1', 'rt-quarter-2027-4']);
    expect(within(screen.getByTestId('rt-quarter-2026-10')).getByTestId('rt-current')).toBeTruthy();
  });
  it('shows lead and lodgement targets as unset, with the actual figure and no invented progress', () => {
    show();
    for (const id of ['leads', 'lodgements', 'lodgement_value']) {
      expect(measure(id).getByTestId('rt-amount').textContent).toBe('No target');
      expect(measure(id).queryByTestId('rt-pct')).toBeNull(); expect(measure(id).queryByTestId('rt-pace')).toBeNull(); expect(measure(id).queryByRole('progressbar')).toBeNull();
    }
    expect(measure('leads').getByTestId('rt-empty').textContent).toContain('20 new leads in Oct–Dec 2026');
    expect(measure('lodgement_value').getByTestId('rt-empty').textContent).toContain('$2,000,000 lodged');
  });
  it('shows the Settlements quarterly target with the Settlements percentage: settled plus pipeline', () => {
    show();
    expect(measure('settlements').getByTestId('rt-amount').textContent).toBe('$25,000,000');
    expect(measure('settlements').getByTestId('rt-pct').textContent).toBe('32%');
    expect(measure('settlements').getByTestId('rt-remaining').textContent).toBe('$17,000,000 to go');
    // Pace is on settled only: $5,000,000 against 25% of $25,000,000.
    expect(measure('settlements').getByTestId('rt-pace').textContent).toBe('Behind pace');
    expect(within(screen.getByTestId('rt-2027-1-settlements')).getByTestId('rt-amount').textContent).toBe('No target');
  });
  it('works out progress and pace once a lead target is set', () => {
    show([{ metric: 'leads', target_year: 2026, target_month: 10, target_amount: 92 }, { metric: 'lodgements', target_year: 2026, target_month: 10, target_amount: 10 }]);
    expect(measure('leads').getByTestId('rt-pct').textContent).toBe('21%');
    expect(measure('leads').getByTestId('rt-remaining').textContent).toBe('72 to go');
    expect(measure('leads').getByTestId('rt-pace').textContent).toBe('Behind pace');
    expect(measure('leads').getByTestId('rt-pace-text').textContent).toContain('20 leads against 23 expected by today (25% of the quarter gone) — 3 behind');
    expect(measure('lodgements').getByTestId('rt-pace').textContent).toBe('Ahead of pace');
  });
  it('saves a typed lead target for that measure and quarter only', async () => {
    show();
    fireEvent.click(measure('leads').getByTestId('rt-set'));
    fireEvent.change(screen.getByLabelText('New leads target for Oct–Dec 2026'), { target: { value: '1,50' } });
    fireEvent.click(measure('leads').getByTestId('rt-save'));
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(onChange.mock.calls[0][0]).toBe('leads'); expect(onChange.mock.calls[0][1]).toMatchObject({ year: 2026, startMonth: 10 }); expect(onChange.mock.calls[0][2]).toBe(150);
    expect(onSettlementChange).not.toHaveBeenCalled();
  });
  it('refuses a blank or zero target', () => {
    show();
    fireEvent.click(measure('lodgements').getByTestId('rt-set'));
    fireEvent.click(measure('lodgements').getByTestId('rt-save'));
    expect(measure('lodgements').getByTestId('rt-error').textContent).toContain('above 0');
    expect(onChange).not.toHaveBeenCalled();
  });
  it('clears a target only after confirming', async () => {
    show([{ metric: 'leads', target_year: 2026, target_month: 10, target_amount: 92 }]);
    fireEvent.click(measure('leads').getByTestId('rt-clear'));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(measure('leads').getByTestId('rt-confirm-clear'));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith('leads', expect.objectContaining({ year: 2026, startMonth: 10 }), null));
  });
  it('edits the settlement target through the Settlements save, never the report targets', async () => {
    show();
    fireEvent.click(measure('settlements').getByTestId('rt-edit'));
    fireEvent.change(screen.getByLabelText('Settlements ($) target for Oct–Dec 2026'), { target: { value: '$26,000,000' } });
    fireEvent.click(measure('settlements').getByTestId('rt-save'));
    await waitFor(() => expect(onSettlementChange).toHaveBeenCalledWith(expect.objectContaining({ year: 2026, startMonth: 10 }), 26_000_000));
    expect(onChange).not.toHaveBeenCalled();
  });
  it('gives staff read-only lead and lodgement targets but keeps settlement editing', () => {
    render(<MemoryRouter><ReportTargets leads={leads} rows={rows} settlementTargets={settlementTargets} targets={[{ metric: 'leads', target_year: 2026, target_month: 10, target_amount: 92 }]} quarters={fyQuarters(2027)} fyLabel="FY27" today={TODAY} editable={false} onChange={onChange} onSettlementChange={onSettlementChange} /></MemoryRouter>);
    expect(screen.getByTestId('rt-read-only').textContent).toBe('Lead and lodgement targets are read-only for staff. Settlement targets can still be edited.');
    for (const id of ['leads', 'lodgements', 'lodgement_value']) {
      expect(measure(id).queryByTestId('rt-set')).toBeNull();
      expect(measure(id).queryByTestId('rt-edit')).toBeNull();
      expect(measure(id).queryByTestId('rt-clear')).toBeNull();
    }
    expect(measure('settlements').getByTestId('rt-edit')).toBeTruthy();
    expect(measure('settlements').getByTestId('rt-clear')).toBeTruthy();
  });
});
