// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
import { docSummary, fullDealPath, isPlainClick, panelRow, panelTarget, plainNote, taskSummary } from '@/lib/dealPanel';
import type { WbRow } from '@/lib/whiteboard';

const row = (id: string, leadId: string | null) => ({ id, leadId }) as WbRow;
describe('the deal panel rules', () => {
  it('a deal opens by its deal id and a hand-entered settlement by its own id, never both', () => {
    expect(panelTarget(row('s1', 'lead-1'))).toEqual({ deal: 'lead-1', row: null }); expect(panelTarget(row('s2', null))).toEqual({ deal: null, row: 's2' });
  });
  it('finds the open loan from the address, and a deal stays found when its settlement row changes', () => {
    const rows = [row('s1', 'lead-1'), row('s2', null)];
    expect(panelRow(rows, new URLSearchParams('deal=lead-1'))?.id).toBe('s1'); expect(panelRow([row('deal-lead-1', 'lead-1')], new URLSearchParams('deal=lead-1'))?.id).toBe('deal-lead-1');
    expect(panelRow(rows, new URLSearchParams('row=s2'))?.id).toBe('s2'); expect(panelRow(rows, new URLSearchParams('row=s1'))).toBeNull(); expect(panelRow(rows, new URLSearchParams(''))).toBeNull();
  });
  it('only a plain left click opens the panel', () => {
    expect(isPlainClick({ button: 0 })).toBe(true);
    for (const other of [{ button: 1 }, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }]) expect(isPlainClick(other)).toBe(false);
  });
  it('the full deal link carries sample mode', () => { expect(fullDealPath('x')).toBe('/admin?lead=x'); expect(fullDealPath('x', true)).toBe('/admin?lead=x&preview=true'); });
  it('documents are counted by where they stand, leaving out replaced requests', () => {
    expect(docSummary([{ status: 'approved', superseded_at: null }, { status: 'uploaded', superseded_at: null }, { status: 'pending', superseded_at: null }, { status: 'rejected', superseded_at: null }, { status: 'pending', superseded_at: '2026-12-01' }])).toEqual({ total: 4, approved: 1, uploaded: 1, pending: 1, rejected: 1 });
  });
  it('open tasks come soonest first, undated last, overdue by the Melbourne date, with done counted apart', () => {
    const out = taskSummary([{ id: 'a', title: 'A', due_date: null, completed: false }, { id: 'b', title: 'B', due_date: '2026-12-15T13:30:00Z', completed: false }, { id: 'c', title: 'C', due_date: '2026-12-14T02:00:00Z', completed: false }, { id: 'd', title: 'D', due_date: '2026-12-01T00:00:00Z', completed: true }], '2026-12-16');
    expect(out.open.map(t => t.id)).toEqual(['c', 'b', 'a']); expect(out.open.map(t => t.overdue)).toEqual([true, false, false]); expect(out.open[1].day).toBe('2026-12-16'); expect(out.done).toBe(1); expect(out.overdue).toBe(1);
  });
  it('a timeline entry is shown as plain words', () => { expect(plainNote('<p>Called   client</p>')).toBe('Called client'); expect(plainNote(null)).toBe(''); });
});
