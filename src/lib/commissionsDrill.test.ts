// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { drillTrend, isDrillKind, movementOther, needsComparison, type CommissionMonth } from './commissions';

const month = (m: string, over: Partial<CommissionMonth> = {}): CommissionMonth => ({
  month: m, partial: false, partial_note: null, fum: 100, loans: 10, trail: 5, upfront: 2, clawbacks: -1, clawback_count: 1, referrer: 0, net: 6,
  trail_excluded: 0, has_prior: true, new_loans: 3, dropped_loans: 4, ...over,
});

describe('card detail lists', () => {
  it('splits a month’s movement into new, dropped and changes on loans held both months', () => {
    // Before 1,000; 150 arrived, 200 left, and the month ended on 980: the loans held in both months moved by +30.
    const move = { prev_month: '2026-10', prev: 1000, now: 980, new: 150, dropped: 200 };
    expect(movementOther(move)).toBe(30);
    expect(move.prev + move.new - move.dropped + movementOther(move)).toBe(move.now);
  });
  it('only new and dropped lists need two complete months', () => {
    expect(needsComparison('dropped')).toBe(true); expect(needsComparison('new')).toBe(true);
    expect(needsComparison('fum')).toBe(false); expect(needsComparison('clawbacks')).toBe(false);
  });
  it('accepts only known cards from the address', () => {
    expect(isDrillKind('dropped')).toBe(true); expect(isDrillKind('books')).toBe(false); expect(isDrillKind(null)).toBe(false);
  });
  it('leaves new and dropped blank for a partial month and for the first month, and keeps the partial label', () => {
    const months = [month('2026-10', { has_prior: false }), month('2026-11'), month('2026-12', { partial: true })];
    const dropped = drillTrend(months, '2026-12', 'dropped');
    expect(dropped.map(m => m.value)).toEqual([null, 4, null]);
    expect(dropped[2].label).toBe('Dec 2026 (PARTIAL)'); expect(dropped[2].partial).toBe(true);
    expect(drillTrend(months, '2026-11', 'trail').map(m => m.value)).toEqual([5, 5]);
  });
});
