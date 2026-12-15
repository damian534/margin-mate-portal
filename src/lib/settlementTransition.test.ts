// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { settlementTransition } from './settlementTransition';

describe('one settlement lifecycle per deal', () => {
  it('records the actual date when marking status settled', () => {
    expect(settlementTransition('status', 'settled', null, '2026-10-07'))
      .toEqual({ status: 'settled', settled_date: '2026-10-07' });
  });
  it('keeps Alex’s original date when WIP is also marked settled later', () => {
    expect(settlementTransition('wip_status', 'settled', '2026-10-07', '2026-10-13'))
      .toEqual({ wip_status: 'settled', settled_date: '2026-10-07' });
  });
  it('does not clear settlement history on other stage changes', () => {
    expect(settlementTransition('status', 'approved', '2026-10-07'))
      .toEqual({ status: 'approved' });
  });
  it('TNLD: the processing board also records a settled date when a deal is moved to Settled', () => {
    const board = readFileSync('src/components/WIPDashboard.tsx', 'utf8');
    expect(board).toContain("settlementTransition('wip_status', wip_status");
    expect(board).not.toMatch(/update\(\{ wip_status \}/);
  });
});
