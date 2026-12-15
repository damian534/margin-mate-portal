// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { NO_LENDER, activity, change, elapsed, fyTrend, leadsBehind, lenderBreakdown, pace, previousPeriod, quarterActual, quartersOf, reportTarget, withReportTarget, type ReportLead, type ReportTarget } from './reports';
import { periodFor, quarterOf, type WbRow } from './whiteboard';

const lead = (id: string, patch: Partial<ReportLead> = {}): ReportLead => ({ id, created_at: '2026-12-05T02:00:00', status: 'new', source: 'google', loan_amount: 500_000, ...patch });
const row = (id: string, date: string, status: WbRow['status'], amount: number) => ({ id, date, status, amount } as WbRow);
const DEC = periodFor('month', '2026-12-16'); const Q2 = quarterOf('2026-12-16');

describe('what happened in a period', () => {
  const leads = [
    lead('a'), lead('b', { created_at: '2026-11-30T10:00:00', lodged_date: '2026-12-02', loan_amount: 800_000 }),
    lead('c', { created_at: '2026-06-01T10:00:00', proposal_sent_date: '2026-12-10', lodged_date: '2026-12-31', loan_amount: null }),
    lead('d', { created_at: '2026-12-31T22:00:00', approved_date: '2026-12-20', settled_date: '2026-12-22' }),
  ];
  it('counts a lead when it was created, an option when it was presented and a lodgement on its lodged date only', () => {
    expect(activity(leads, DEC)).toEqual({ leads: 2, leadVolume: 1_000_000, presented: 1, lodged: 2, lodgedVolume: 800_000 });
  });
  it('does not count an approved or settled deal as lodged without a lodged date', () => {
    expect(leadsBehind(leads, 'lodged', DEC).map(l => l.id)).toEqual(['b', 'c']);
    expect(leadsBehind(leads, 'leads', DEC).map(l => l.id)).toEqual(['a', 'd']);
  });
  it('compares with the period before, and has no percentage when that period was empty', () => {
    expect(previousPeriod(DEC).label).toBe('November 2026');
    expect(previousPeriod(periodFor('quarter', '2026-12-16')).from).toBe('2026-07-01');
    expect(change(15, 10)).toBe(50); expect(change(5, 10)).toBe(-50); expect(change(5, 0)).toBeNull();
  });
  it('groups lodgements by lender, largest first, naming deals with no lender', () => {
    expect(lenderBreakdown(leads, { b: 'ANZ' }, DEC)).toEqual([{ lender: 'ANZ', count: 1, volume: 800_000, share: 50 }, { lender: NO_LENDER, count: 1, volume: 0, share: 50 }]);
  });
  it('lays the financial year out month by month and marks the months of the chosen period', () => {
    const trend = fyTrend(leads, [row('s', '2026-12-03', 'settled', 900_000), row('t', '2026-12-20', 'booked', 400_000), row('u', '2027-01-05', 'estimated', 100_000)], DEC);
    expect(trend.map(m => m.label)).toEqual(['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun']);
    expect(trend[5]).toMatchObject({ key: '2026-12', leads: 2, lodged: 2, lodgedValue: 800_000, settled: 1, settledValue: 900_000, pipelineValue: 400_000, selected: true });
    expect(trend[6]).toMatchObject({ settled: 0, pipelineValue: 100_000, selected: false });
    expect(fyTrend(leads, [], periodFor('quarter', '2026-12-16')).filter(m => m.selected).map(m => m.label)).toEqual(['Oct', 'Nov', 'Dec']);
  });
});

describe('quarterly lead and lodgement targets', () => {
  const targets: ReportTarget[] = [{ metric: 'leads', target_year: 2026, target_month: 10, target_amount: '120' }];
  it('reads a target only for its own measure and quarter; unset is null, never zero', () => {
    expect(reportTarget(targets, 'leads', Q2)).toBe(120);
    expect(reportTarget(targets, 'lodgements', Q2)).toBeNull();
    expect(reportTarget(targets, 'leads', quarterOf('2027-01-10'))).toBeNull();
    expect(reportTarget([{ metric: 'leads', target_year: 2026, target_month: 10, target_amount: 0 }], 'leads', Q2)).toBeNull();
  });
  it('sets and clears one target without touching the others', () => {
    const set = withReportTarget(targets, 'lodgement_value', Q2, 20_000_000);
    expect(reportTarget(set, 'lodgement_value', Q2)).toBe(20_000_000); expect(reportTarget(set, 'leads', Q2)).toBe(120);
    const cleared = withReportTarget(set, 'leads', Q2, null);
    expect(reportTarget(cleared, 'leads', Q2)).toBeNull(); expect(reportTarget(cleared, 'lodgement_value', Q2)).toBe(20_000_000);
  });
  it('measures each target against what happened in that quarter', () => {
    const leads = [lead('a'), lead('b', { created_at: '2026-09-30T10:00:00', lodged_date: '2026-10-01', loan_amount: 700_000 }), lead('c', { created_at: '2027-01-01T10:00:00' })];
    expect(quarterActual(leads, 'leads', Q2)).toBe(1); expect(quarterActual(leads, 'lodgements', Q2)).toBe(1); expect(quarterActual(leads, 'lodgement_value', Q2)).toBe(700_000);
  });
  it('lists the four quarters of the financial year the period is in', () => {
    expect(quartersOf(DEC).map(q => q.label)).toEqual(['Jul–Sep 2026', 'Oct–Dec 2026', 'Jan–Mar 2027', 'Apr–Jun 2027']);
  });
});

describe('progress and pace against a target', () => {
  it('works out the share of the quarter gone by the end of today', () => {
    expect(elapsed(Q2, '2026-09-30')).toBe(0); expect(elapsed(Q2, '2026-10-01')).toBeCloseTo(1 / 92); expect(elapsed(Q2, '2026-10-23')).toBeCloseTo(23 / 92);
    expect(elapsed(Q2, '2026-12-31')).toBe(1); expect(elapsed(Q2, '2027-02-01')).toBe(1);
  });
  it('is behind when below target × share of the quarter gone, and ahead at or above it', () => {
    // 92-day quarter, day 23: a target of 92 expects 23 by today.
    expect(pace(20, 92, Q2, '2026-10-23')).toMatchObject({ pct: 21, remaining: 72, over: 0, elapsedPct: 25, expected: 23, gap: -3, state: 'behind' });
    expect(pace(23, 92, Q2, '2026-10-23')).toMatchObject({ pct: 25, gap: 0, state: 'ahead' });
    expect(pace(30, 92, Q2, '2026-10-23')).toMatchObject({ pct: 32, remaining: 62, gap: 7, state: 'ahead' });
  });
  it('reads 100% only once the target is reached, and reports what is over', () => {
    expect(pace(91.9, 92, Q2, '2026-12-16').pct).toBe(99);
    expect(pace(115, 92, Q2, '2026-12-16')).toMatchObject({ pct: 125, remaining: 0, over: 23 });
  });
  it('calls a finished quarter met or missed and a future one upcoming', () => {
    expect(pace(92, 92, Q2, '2027-01-02').state).toBe('met'); expect(pace(91, 92, Q2, '2027-01-02').state).toBe('missed'); expect(pace(0, 92, Q2, '2026-09-01').state).toBe('upcoming');
  });
  it('shows no percentage, remaining figure or pace when no target is set', () => {
    expect(pace(40, null, Q2, '2026-12-16')).toMatchObject({ target: null, pct: null, remaining: null, over: null, expected: null, gap: null, state: 'none', actual: 40 });
  });
});
