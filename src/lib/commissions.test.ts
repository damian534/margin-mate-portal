// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { change, comparable, fyLabel, fyOf, fySummary, latestCompleted, monthLabel, toCsv, type CommissionMonth } from './commissions';

const month = (m: string, over: Partial<CommissionMonth> = {}): CommissionMonth => ({
  month: m, partial: false, partial_note: null, fum: 0, loans: 0, trail: 0, upfront: 0, clawbacks: 0, clawback_count: 0, referrer: 0, net: 0,
  trail_excluded: 0, has_prior: true, new_loans: 0, dropped_loans: 0, ...over,
});
// FY27 clawbacks as reconciled on 21 Dec 2026 (unrounded, as the database returns them).
const FY27 = [
  month('2026-06', { clawbacks: -15870.9091, clawback_count: 3 }),
  month('2026-07', { clawbacks: -6762.5819, clawback_count: 3, new_loans: 48, dropped_loans: 68 }),
  month('2026-08', { clawbacks: -1233.83, clawback_count: 2, new_loans: 54, dropped_loans: 38 }),
  month('2026-09', { clawbacks: -8409.7147, clawback_count: 3 }),
  month('2026-10', { clawbacks: -11459.7545, clawback_count: 3 }),
  month('2026-11', { clawbacks: -7157.7709, clawback_count: 4, fum: 494070636.46, loans: 1357, net: 98747.39 }),
  month('2026-12', { partial: true, clawbacks: -3231.9272, clawback_count: 3, fum: 150098695.65, loans: 492, net: 19266.55, new_loans: 4, dropped_loans: 869 }),
];

describe('financial years', () => {
  it('runs July to June', () => {
    expect(fyOf('2026-06')).toBe(2026); expect(fyOf('2026-07')).toBe(2027); expect(fyOf('2026-12')).toBe(2027); expect(fyLabel(2027)).toBe('FY27');
  });
});

describe('partial months', () => {
  it('always says PARTIAL in the label', () => {
    expect(monthLabel('2026-12', true)).toBe('Dec 2026 (PARTIAL)'); expect(monthLabel('2026-11')).toBe('Nov 2026');
  });
  it('opens on the newest completed month, never the partial one', () => expect(latestCompleted(FY27)?.month).toBe('2026-11'));
  it('counts FY27 clawbacks as -$38,255.58 across 18, including the partial month', () => {
    const s = fySummary(FY27, 2027);
    expect(s.totals.clawbacks).toBe(-38255.58); expect(s.totals.clawback_count).toBe(18);
  });
  it('averages completed months only: -$7,004.73 over July to November', () => {
    const s = fySummary(FY27, 2027);
    expect(s.completed).toHaveLength(5); expect(s.partial.map(m => m.month)).toEqual(['2026-12']); expect(s.averages?.clawbacks).toBe(-7004.73);
  });
  it('has no average for a year with no completed month', () => expect(fySummary([month('2026-12', { partial: true })], 2027).averages).toBeNull());
  it('leaves the partial month out of new and dropped loan totals', () => {
    const s = fySummary(FY27, 2027);
    expect(comparable(FY27, '2026-12')).toBe(false); expect(s.totals.dropped_loans).toBe(106); expect(s.totals.new_loans).toBe(102);
  });
  it('never compares a partial month with the month before', () => {
    expect(change(FY27, '2026-12', 'fum')).toBeNull(); expect(change(FY27, '2026-11', 'clawbacks')?.diff).toBe(4301.98);
  });
});

describe('export file', () => {
  it('quotes commas and neutralises formulas', () => {
    expect(toCsv([{ a: 'Smith, J', b: '=SUM(A1)', c: -12.5 }], [{ key: 'a', label: 'Name' }, { key: 'b', label: 'Note' }, { key: 'c', label: 'Net' }]))
      .toBe('Name,Note,Net\n"Smith, J",\'=SUM(A1),-12.5');
  });
});
