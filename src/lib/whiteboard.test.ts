// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  PENDING_APPROVAL_STAGES, TICK_COLUMNS, WHITEBOARD_COLUMNS, TICKS, FILTERS, BOOKED_STAGES, against, applyView, buildRows, fyEndYear, fyQuarters, isOverdue, monthView, performance, split, targetFor, yearProgress, fyQuarter, inPeriod, matchesFilter, missingTicks, money, needsAttention, parseTarget, periodFor, quarterOf, quarterProgress, quarterTarget,
  requiredTicks, todayIso, upcomingQuarter, withQuarterTarget, manualForm, manualPatch, MANUAL_COLUMNS, sampleWhiteboard, settledDateProblem, withSettled, applyDealChange, dealChangeProblem, shiftPeriod, sourceBreakdown, statusFor, tickPatch, toCsv, totals, viewTitle,
  type WbLead, type WbLookups, type WbSettlement, type WbTarget,
} from './whiteboard';

const DM = 'dm-user'; const OTHER = 'other-broker'; const TODAY = '2026-12-15';
const settlement = (id: string, patch: Partial<WbSettlement> = {}): WbSettlement => ({
  id, broker_id: DM, lead_id: null, client_name: `Client ${id}`, settlement_date: '2026-12-18', status: 'booked', loan_amount: 500_000, lender: null, application_type: null, lead_source: null, security_address: null, contact_name: null,
  lending_assistant_id: null, pre_settlement_check_completed: false, discharge_completed: false, discharge_submitted_date: null, referrer_paid: false, commission_paid: false, ...patch,
});
const lead = (id: string, patch: Partial<WbLead> = {}): WbLead => ({ id, status: 'in_progress', wip_status: 'pending_settlement', source: 'google', loan_purpose: null, assigned_to: null, referral_partner_id: null, referred_by_contact_id: null, settled_date: null, ...patch });
const lookups = (patch: Partial<WbLookups> = {}): WbLookups => ({ leads: {}, splits: [], people: { [DM]: 'Damian Medici', la: 'Simmon Sleiman', ref: 'Riley Agent' }, contacts: { c1: 'Pat Client' }, ...patch });
const rowsOf = (list: WbSettlement[], look = lookups(), broker: string | null = DM) => buildRows(list, look, broker).rows;

describe('periods', () => {
  it('a month runs from its first to its last day, leap years included', () => {
    expect(periodFor('month', '2026-12-15')).toMatchObject({ from: '2026-12-01', to: '2026-12-31', label: 'December 2026', months: [{ year: 2026, month: 12 }] });
    expect(periodFor('month', '2028-02-10').to).toBe('2028-02-29');
    expect(periodFor('month', '2027-02-10').to).toBe('2027-02-28');
  });
  it('the financial year is 1 Jul – 30 Jun and FY27 is Jul 2026 – Jun 2027', () => {
    expect(periodFor('fy', '2026-12-15')).toMatchObject({ from: '2026-07-01', to: '2027-06-30', label: 'FY27 (Jul 2026 – Jun 2027)' });
    expect(periodFor('fy', '2026-12-15').months).toHaveLength(12);
    expect(fyEndYear('2027-06-30')).toBe(2027); expect(fyEndYear('2027-07-01')).toBe(2028); expect(fyEndYear('2026-07-01')).toBe(2027); expect(fyEndYear('2026-06-30')).toBe(2026);
  });
  it('30 June and 1 July fall in different financial years and quarters', () => {
    const fy27 = periodFor('fy', '2027-06-30'); const fy28 = periodFor('fy', '2027-07-01');
    expect(inPeriod('2027-06-30', fy27)).toBe(true); expect(inPeriod('2027-07-01', fy27)).toBe(false);
    expect(inPeriod('2027-07-01', fy28)).toBe(true); expect(inPeriod('2027-06-30', fy28)).toBe(false);
    expect(periodFor('quarter', '2027-06-30')).toMatchObject({ from: '2027-04-01', to: '2027-06-30', label: 'FY27 Q4 (Apr – Jun 2027)' });
    expect(periodFor('quarter', '2027-07-01')).toMatchObject({ from: '2027-07-01', to: '2027-09-30', label: 'FY28 Q1 (Jul – Sep 2027)' });
  });
  it('quarters are the financial-year quarters', () => {
    expect([['2026-07-01', 1], ['2026-09-30', 1], ['2026-10-01', 2], ['2026-12-31', 2], ['2027-01-01', 3], ['2027-03-31', 3], ['2027-04-01', 4], ['2027-06-30', 4]].map(([d]) => fyQuarter(d as string))).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
    expect(periodFor('quarter', '2026-12-15')).toMatchObject({ from: '2026-10-01', to: '2026-12-31', label: 'FY27 Q2 (Oct – Dec 2026)' });
    expect(periodFor('quarter', '2027-01-20')).toMatchObject({ from: '2027-01-01', to: '2027-03-31', label: 'FY27 Q3 (Jan – Mar 2027)' });
  });
  it('previous and next move one whole period, across year ends', () => {
    expect(shiftPeriod('month', '2026-12-15', 1)).toBe('2027-01-01'); expect(shiftPeriod('month', '2027-01-31', -1)).toBe('2026-12-01');
    expect(shiftPeriod('quarter', '2026-12-15', 1)).toBe('2027-01-01'); expect(shiftPeriod('quarter', '2026-08-15', -1)).toBe('2026-04-01');
    expect(shiftPeriod('fy', '2026-12-15', 1)).toBe('2027-07-01'); expect(shiftPeriod('fy', '2026-12-15', -1)).toBe('2025-07-01');
  });
});

describe('whose settlements show', () => {
  it('only the brokerage’s own rows appear, never another broker’s', () => {
    const rows = rowsOf([settlement('a'), settlement('b', { broker_id: OTHER }), settlement('c')]);
    expect(rows.map(r => r.id)).toEqual(['a', 'c']);
    expect(rowsOf([settlement('a')], lookups(), null)).toEqual([]);
    expect(rowsOf([settlement('a')], lookups(), OTHER)).toEqual([]);
  });
  it('titles the view with the broker’s first name', () => { expect(viewTitle('Damian Medici')).toBe('Damian’s settlements'); expect(viewTitle('Chris Jones')).toBe('Chris’ settlements'); expect(viewTitle(null)).toBe('Settlements'); });
  it('leaves off an unsettled deal sitting in Lost or Parked and counts it, but keeps one that settled', () => {
    const look = lookups({ leads: { l1: lead('l1', { status: 'lost/archived', wip_status: null }), l2: lead('l2', { status: 'parked', wip_status: null }), l3: lead('l3', { status: 'lost/archived', wip_status: null, settled_date: '2026-12-01' }) } });
    const built = buildRows([settlement('a', { lead_id: 'l1' }), settlement('b', { lead_id: 'l2' }), settlement('c', { lead_id: 'l3' })], look, DM);
    expect(built.rows.map(r => r.id)).toEqual(['c']); expect(built.hidden).toEqual({ lost: 1, parked: 1 });
  });
});

describe('status chip', () => {
  it('a settled deal reads Settled whatever the settlement row says', () => {
    expect(statusFor({ status: 'booked' }, { wip_status: 'settled', settled_date: null })).toBe('settled');
    expect(statusFor({ status: 'booked' }, { wip_status: 'pending_settlement', settled_date: '2026-12-01' })).toBe('settled');
    expect(statusFor({ status: 'settled' }, null)).toBe('settled');
  });
  it('a deal is Booked only at a Pending Settlement stage; any earlier stage with a date is Estimated', () => {
    expect(BOOKED_STAGES).toEqual(['pending_settlement_conditions', 'pending_settlement']);
    for (const stage of BOOKED_STAGES) expect(statusFor({ status: 'booked' }, { wip_status: stage, settled_date: null })).toBe('booked');
    for (const stage of ['formal_approval', 'conditional_approval', 'loan_docs_issued', 'loan_docs_certified', 'new_application', 'preapproved', 'meeting_booked', null]) expect(statusFor({ status: 'booked' }, { wip_status: stage, settled_date: null })).toBe('estimated');
  });
  it('a hand-entered settlement with a date reads Booked, future or not', () => {
    for (const status of ['pending', 'docs_issued', 'pending_approval', 'estimated']) expect(statusFor({ status }, null)).toBe('booked');
  });
  it('Docs Returned comes from the deal stage, or from a hand-entered row marked docs returned', () => {
    expect(statusFor({ status: 'booked' }, { wip_status: 'loan_docs_returned', settled_date: null })).toBe('docs_returned');
    expect(statusFor({ status: 'docs_returned' }, null)).toBe('docs_returned');
    expect(statusFor({ status: 'docs_returned' }, { wip_status: 'formal_approval', settled_date: null })).toBe('estimated');
  });
});

describe('what a row shows', () => {
  it('fills gaps from the deal: lender and address from its splits, type from its purpose, assignee, referrer', () => {
    const look = lookups({ leads: { l1: lead('l1', { loan_purpose: 'Refinance', assigned_to: 'la', referral_partner_id: 'ref', source: 'referral_partner' }) }, splits: [{ lead_id: 'l1', lender: 'CBA', security_address: '1 A St' }, { lead_id: 'l1', lender: 'CBA', security_address: '2 B St' }, { lead_id: 'x', lender: 'ANZ', security_address: '9 Z St' }] });
    const [row] = rowsOf([settlement('a', { lead_id: 'l1' })], look);
    expect(row).toMatchObject({ leadId: 'l1', lender: 'CBA', address: '1 A St | 2 B St', applicationType: 'Refinance', source: 'Referral Partner', contact: 'Riley Agent', broker: 'Damian Medici', assistant: 'Simmon Sleiman', hasReferrer: true });
  });
  it('prefers what the settlement itself holds, and shows nothing rather than inventing a value', () => {
    const [own] = rowsOf([settlement('a', { lender: 'NAB', security_address: '5 Own St', application_type: 'Purchase', lead_source: 'Ray White Glenroy', contact_name: 'Tony' })]);
    expect(own).toMatchObject({ lender: 'NAB', address: '5 Own St', applicationType: 'Purchase', source: 'Ray White Glenroy', contact: 'Tony' });
    const [bare] = rowsOf([settlement('b', { loan_amount: null, lead_source: '  ' })]);
    expect(bare).toMatchObject({ lender: null, address: null, applicationType: null, source: null, contact: null, assistant: null, amount: 0, pendingApproval: null, leadId: null, hasReferrer: false });
  });
  it('the broker is never listed as their own lending assistant', () => {
    const [row] = rowsOf([settlement('a', { lead_id: 'l1' })], lookups({ leads: { l1: lead('l1', { assigned_to: DM }) } }));
    expect(row.assistant).toBeNull();
  });
  it('Pending Approval shows the amount only before formal approval', () => {
    const look = lookups({ leads: { l1: lead('l1', { wip_status: 'conditional_approval' }), l2: lead('l2', { wip_status: 'formal_approval' }), l3: lead('l3', { wip_status: 'settled' }) } });
    const rows = rowsOf([settlement('a', { lead_id: 'l1' }), settlement('b', { lead_id: 'l2' }), settlement('c', { lead_id: 'l3', status: 'pending_approval' }), settlement('d', { status: 'pending_approval', loan_amount: 250_000 }), settlement('e')], look);
    expect(rows.map(r => r.pendingApproval)).toEqual([500_000, null, null, 250_000, null]);
    expect(PENDING_APPROVAL_STAGES).not.toContain('formal_approval');
  });
});

describe('checklist', () => {
  const booked = rowsOf([settlement('a', { application_type: 'Purchase' })])[0];
  const refi = rowsOf([settlement('b', { application_type: 'Internal Refi' })])[0];
  const settled = rowsOf([settlement('c', { status: 'settled', application_type: 'Purchase', contact_name: 'Tony' })])[0];
  const settledNoRef = rowsOf([settlement('d', { status: 'settled', application_type: 'Purchase&Refinance' })])[0];
  it('expects the pre-settlement check always and the discharge only on a refinance', () => {
    expect(requiredTicks(booked)).toEqual(['pre_settlement_check_completed']);
    expect(requiredTicks(refi)).toEqual(['pre_settlement_check_completed', 'discharge_completed']);
  });
  it('once settled also expects Commission paid, and Referrer paid only with a referrer', () => {
    expect(requiredTicks(settled)).toEqual(['pre_settlement_check_completed', 'referrer_paid', 'commission_paid']);
    expect(requiredTicks(settledNoRef)).toEqual(['pre_settlement_check_completed', 'discharge_completed', 'commission_paid']);
  });
  it('the checklist is exactly the four remaining ticks', () => {
    expect(TICKS.map(t => t.key)).toEqual(['pre_settlement_check_completed', 'discharge_completed', 'referrer_paid', 'commission_paid']);
    expect(Object.keys(settled.ticks)).toEqual(['pre_settlement_check_completed', 'discharge_completed', 'referrer_paid', 'commission_paid']);
  });
  it('a tick that is on is no longer missing', () => {
    expect(missingTicks(booked)).toEqual(['pre_settlement_check_completed']);
    expect(missingTicks(rowsOf([settlement('a', { pre_settlement_check_completed: true })])[0])).toEqual([]);
  });
  it('a tick saves only its own column; the discharge tick carries its date', () => {
    expect(tickPatch('referrer_paid', true, TODAY)).toEqual({ referrer_paid: true });
    expect(tickPatch('commission_paid', false, TODAY)).toEqual({ commission_paid: false });
    expect(tickPatch('discharge_completed', true, TODAY)).toEqual({ discharge_completed: true, discharge_submitted_date: TODAY });
    expect(tickPatch('discharge_completed', true, TODAY, '2026-12-01')).toEqual({ discharge_completed: true, discharge_submitted_date: '2026-12-01' });
    expect(tickPatch('discharge_completed', false, TODAY, '2026-12-01')).toEqual({ discharge_completed: false, discharge_submitted_date: null });
  });
  it('the columns the page may write never include a deal’s stage, date or amount', () => {
    expect([...TICK_COLUMNS].sort()).toEqual(['commission_paid', 'discharge_completed', 'discharge_submitted_date', 'pre_settlement_check_completed', 'referrer_paid']);
  });
});

describe('totals', () => {
  const rows = rowsOf([settlement('a', { status: 'settled', loan_amount: 400_000 }), settlement('b', { loan_amount: 600_000 }), settlement('c', { status: 'docs_returned', loan_amount: 250_000.4 }), settlement('d', { status: 'settled', loan_amount: '150000' })]);
  it('reconcile: settled plus still-to-settle is the total, by count and by value', () => {
    const t = totals(rows);
    expect(t).toEqual({ count: 4, value: 1_400_000.4, settledCount: 2, settledValue: 550_000, toSettleCount: 2, toSettleValue: 850_000.4 });
    expect(t.settledCount + t.toSettleCount).toBe(t.count); expect(t.settledValue + t.toSettleValue).toBeCloseTo(t.value);
  });
  it('an empty period is all zeros', () => { expect(totals([])).toEqual({ count: 0, value: 0, settledCount: 0, settledValue: 0, toSettleCount: 0, toSettleValue: 0 }); });
  it('money is whole Australian dollars', () => { expect(money(1_500_000)).toBe('$1,500,000'); expect(money(250_000.6)).toBe('$250,001'); expect(money(0)).toBe('$0'); });
});

describe('needs attention', () => {
  const list = [
    settlement('today', { settlement_date: TODAY }), settlement('in7', { settlement_date: '2026-12-22' }), settlement('in8', { settlement_date: '2026-12-23' }),
    settlement('ticked', { settlement_date: '2026-12-16', pre_settlement_check_completed: true }), settlement('refi', { settlement_date: '2026-12-17', application_type: 'Refinance', pre_settlement_check_completed: true }),
    settlement('overdue', { settlement_date: '2026-12-10', pre_settlement_check_completed: true }), settlement('done', { settlement_date: '2026-12-10', status: 'settled' }),
  ];
  const found = needsAttention(rowsOf(list), TODAY);
  it('lists unsettled rows due today or within 7 days with a tick missing, soonest first', () => {
    expect(found.map(a => a.row.id)).toEqual(['overdue', 'today', 'refi', 'in7']);
    expect(found.find(a => a.row.id === 'refi')!.missing).toEqual(['discharge_completed']);
    expect(found.find(a => a.row.id === 'today')).toMatchObject({ overdue: false, missing: ['pre_settlement_check_completed'] });
  });
  it('lists an overdue row that is not marked settled even with its ticks done', () => { expect(found[0]).toMatchObject({ overdue: true, missing: [] }); });
  it('never lists a settled row, a fully ticked upcoming one, or one more than 7 days out', () => { for (const id of ['done', 'ticked', 'in8']) expect(found.some(a => a.row.id === id)).toBe(false); });
  it('is empty when everything is in order', () => { expect(needsAttention(rowsOf([settlement('a', { pre_settlement_check_completed: true })]), TODAY)).toEqual([]); });
});

describe('search, filter and sort', () => {
  const rows = rowsOf([
    settlement('a', { client_name: 'Alex Pilot', lender: 'CBA', security_address: '12 High St, Glenroy', settlement_date: '2026-12-20', loan_amount: 300_000, pre_settlement_check_completed: true }),
    settlement('b', { client_name: 'Bianca Trial', lender: 'Macquarie', security_address: '4 Low Rd, Coburg', settlement_date: '2026-12-05', loan_amount: 900_000, status: 'settled', pre_settlement_check_completed: true, commission_paid: true }),
    settlement('c', { client_name: 'Chris Demo', lender: 'ANZ', security_address: null, settlement_date: '2026-12-11', loan_amount: 600_000, status: 'docs_returned' }),
  ]);
  const view = (patch: Partial<Parameters<typeof applyView>[1]> = {}) => applyView(rows, { search: '', filter: 'all', sort: 'date_asc', ...patch }).map(r => r.id);
  it('sorts by settlement date by default, and by amount', () => {
    expect(view()).toEqual(['b', 'c', 'a']); expect(view({ sort: 'date_desc' })).toEqual(['a', 'c', 'b']);
    expect(view({ sort: 'amount_desc' })).toEqual(['b', 'c', 'a']); expect(view({ sort: 'amount_asc' })).toEqual(['a', 'c', 'b']);
  });
  it('searches client, lender and address, ignoring case', () => {
    expect(view({ search: 'bianca' })).toEqual(['b']); expect(view({ search: 'ANZ' })).toEqual(['c']); expect(view({ search: 'glenroy' })).toEqual(['a']); expect(view({ search: 'nobody' })).toEqual([]); expect(view({ search: '  ' })).toHaveLength(3);
  });
  it('filters: Booked is everything not yet settled, Settled the rest, Missing ticks any expected tick not done', () => {
    expect(view({ filter: 'booked' })).toEqual(['c', 'a']); expect(view({ filter: 'settled' })).toEqual(['b']); expect(view({ filter: 'missing' })).toEqual(['c']);
    expect(rows.filter(r => matchesFilter(r, 'booked')).length + rows.filter(r => matchesFilter(r, 'settled')).length).toBe(rows.length);
  });
  it('search and filter combine', () => { expect(view({ filter: 'booked', search: 'cba' })).toEqual(['a']); expect(view({ filter: 'settled', search: 'cba' })).toEqual([]); });
});

describe('calendar quarters', () => {
  it('names a quarter by its months and year, and steps across the year end', () => {
    expect(quarterOf('2026-12-15')).toEqual({ year: 2026, startMonth: 10, from: '2026-10-01', to: '2026-12-31', label: 'Oct–Dec 2026' });
    expect(quarterOf('2026-12-15', 1)).toEqual({ year: 2027, startMonth: 1, from: '2027-01-01', to: '2027-03-31', label: 'Jan–Mar 2027' });
    expect(quarterOf('2026-10-01').label).toBe('Oct–Dec 2026'); expect(quarterOf('2026-09-30').label).toBe('Jul–Sep 2026');
    expect(quarterOf('2027-02-28', 1)).toMatchObject({ from: '2027-04-01', to: '2027-06-30', label: 'Apr–Jun 2027' });
    expect(quarterOf('2027-11-30', 1).label).toBe('Jan–Mar 2028'); expect(quarterOf('2028-01-10', 0).to).toBe('2028-03-31');
  });
  it('today is the date in Melbourne', () => { expect(todayIso(new Date('2026-12-15T12:59:00Z'))).toBe('2026-12-15'); expect(todayIso(new Date('2026-12-15T13:30:00Z'))).toBe('2026-12-16'); expect(todayIso(new Date('2026-12-31T20:00:00Z'))).toBe('2027-01-01'); });
});

describe('coming up this month and the upcoming quarter', () => {
  const est = lead('est', { wip_status: 'formal_approval' }); const early = lead('early', { wip_status: 'conditional_approval' });
  const rows = rowsOf([
    settlement('overdue', { settlement_date: '2026-12-14', loan_amount: 111_000 }), settlement('today', { settlement_date: TODAY, loan_amount: 200_000 }),
    settlement('docs', { settlement_date: '2026-12-20', status: 'docs_returned', loan_amount: 300_000 }), settlement('settledDec', { settlement_date: '2026-12-02', status: 'settled', loan_amount: 5_000_000 }),
    settlement('estDec', { settlement_date: '2026-12-28', lead_id: 'est', loan_amount: 150_000 }),
    settlement('dec31', { settlement_date: '2026-12-31', loan_amount: 400_000.4 }), settlement('jan1', { settlement_date: '2027-01-01', loan_amount: 700_000 }),
    settlement('feb', { settlement_date: '2027-02-10', lead_id: 'early', loan_amount: 100_000 }), settlement('mar31', { settlement_date: '2027-03-31', status: 'pending_approval', loan_amount: 250_000 }),
    settlement('settledJan', { settlement_date: '2027-01-05', status: 'settled', loan_amount: 2_000_000 }), settlement('apr1', { settlement_date: '2027-04-01', loan_amount: 999_000 }),
    settlement('nov30', { settlement_date: '2026-11-30', loan_amount: 5 }), settlement('other', { settlement_date: '2026-12-18', broker_id: OTHER, loan_amount: 1 }),
  ], lookups({ leads: { est, early } }));
  const month = monthView(rows, TODAY); const quarter = upcomingQuarter(rows, TODAY);
  it('this month is the whole calendar month: remaining first (overdue included), then settled, then the full list in date order', () => {
    expect(month).toMatchObject({ label: 'December 2026', from: '2026-12-01', to: '2026-12-31', overdueCount: 1 });
    expect(month.remaining.map(r => r.id)).toEqual(['overdue', 'today', 'docs', 'estDec', 'dec31']); expect(month.settled.map(r => r.id)).toEqual(['settledDec']);
    expect(month.all.map(r => r.id)).toEqual(['settledDec', 'overdue', 'today', 'docs', 'estDec', 'dec31']);
    expect(isOverdue(month.remaining[0], TODAY)).toBe(true); expect(isOverdue(month.remaining[1], TODAY)).toBe(false); expect(isOverdue(month.settled[0], TODAY)).toBe(false);
  });
  it('settled + remaining is exactly the month total, and it equals the month’s grid totals', () => {
    expect(month.settledCount + month.pipelineCount).toBe(month.count); expect(month.settledValue + month.pipelineValue).toBeCloseTo(month.value);
    expect(month).toMatchObject({ settledCount: 1, settledValue: 5_000_000, pipelineCount: 5, count: 6 }); expect(month.pipelineValue).toBeCloseTo(1_161_000.4);
    const grid = totals(rows.filter(r => inPeriod(r.date, periodFor('month', TODAY))));
    expect([month.count, month.value, month.settledCount, month.settledValue, month.pipelineCount, month.pipelineValue]).toEqual([grid.count, grid.value, grid.settledCount, grid.settledValue, grid.toSettleCount, grid.toSettleValue]);
  });
  it('remaining splits into booked and estimated: an earlier-stage deal and Docs Returned are estimated, not booked', () => {
    expect(month).toMatchObject({ bookedCount: 3, estimatedCount: 2, estimatedValue: 450_000 }); expect(month.bookedValue).toBeCloseTo(711_000.4);
    expect(month.bookedCount + month.estimatedCount).toBe(month.pipelineCount); expect(month.remaining.find(r => r.id === 'estDec')!.status).toBe('estimated');
  });
  it('the upcoming quarter in December is Jan–Mar of the next year and lists every unsettled deal, booked or estimated', () => {
    expect(quarter).toMatchObject({ label: 'Jan–Mar 2027', from: '2027-01-01', to: '2027-03-31' });
    expect(quarter.rows.map(r => [r.id, r.status])).toEqual([['jan1', 'booked'], ['feb', 'estimated'], ['mar31', 'booked']]);
    expect(quarter).toMatchObject({ bookedCount: 2, bookedValue: 950_000, estimatedCount: 1, estimatedValue: 100_000, count: 3, value: 1_050_000, pipelineCount: 3, pipelineValue: 1_050_000, settledCount: 0 });
  });
  it('each panel’s figures are exactly the loans it lists', () => {
    expect(quarter.count).toBe(quarter.rows.length); expect(quarter.value).toBe(quarter.rows.reduce((n, r) => n + r.amount, 0));
    expect(month.count).toBe(month.all.length); expect(month.value).toBe(month.all.reduce((n, r) => n + r.amount, 0)); expect(month.pipelineValue).toBe(month.remaining.reduce((n, r) => n + r.amount, 0));
  });
  it('a loan is never in both panels, nothing in the quarter is settled, and another broker never appears', () => {
    expect(month.all.some(r => quarter.rows.includes(r))).toBe(false); expect(quarter.rows.every(r => r.status !== 'settled')).toBe(true); expect([...month.all, ...quarter.rows].some(r => r.id === 'other')).toBe(false);
  });
  it('late in a quarter the month ends where the next quarter begins', () => {
    expect(monthView(rows, '2026-12-31').all.map(r => r.id)).toEqual(month.all.map(r => r.id)); expect(monthView(rows, '2027-01-01').all.map(r => r.id)).toEqual(['jan1', 'settledJan']);
    expect(upcomingQuarter(rows, '2027-01-01').label).toBe('Apr–Jun 2027'); expect(upcomingQuarter(rows, '2027-01-01').rows.map(r => r.id)).toEqual(['apr1']);
  });
  it('is empty with zero totals when there is nothing', () => { expect(upcomingQuarter([], TODAY)).toMatchObject({ rows: [], count: 0, value: 0, bookedCount: 0, estimatedCount: 0 }); expect(monthView(rows, '2026-10-10')).toMatchObject({ count: 0, value: 0, remaining: [], settled: [], all: [] }); });
  it('marking a deal settled moves it to Settled on the chosen date, once, and every month and quarter total moves with it', () => {
    const data = { settlements: [settlement('a', { lead_id: 'L1', settlement_date: '2027-01-20', loan_amount: 700_000 }), settlement('b', { settlement_date: '2026-12-18' }), { ...settlement('deal-L2', { lead_id: 'L2', settlement_date: '2027-02-03', loan_amount: 300_000 }), virtual: true }], lookups: lookups({ leads: { L1: lead('L1'), L2: lead('L2', { wip_status: 'lodged' }) } }) };
    const before = buildRows(data.settlements, data.lookups, DM).rows;
    expect(before.find(r => r.leadId === 'L1')).toMatchObject({ status: 'booked', date: '2027-01-20' });
    const after = withSettled(data, 'L1', '2026-12-22'); const rows = buildRows(after.settlements, after.lookups, DM).rows;
    expect(rows).toHaveLength(3); expect(rows.find(r => r.leadId === 'L1')).toMatchObject({ status: 'settled', date: '2026-12-22', amount: 700_000 });
    expect(after.lookups.leads.L1).toMatchObject({ wip_status: 'settled', settled_date: '2026-12-22' }); expect(after.lookups.leads.L2).toEqual(data.lookups.leads.L2); expect(data.settlements[0].status).toBe('booked');
    const dec = (list: typeof rows) => totals(list.filter(r => inPeriod(r.date, periodFor('month', '2026-12-15')))); const q3 = (list: typeof rows) => list.filter(r => inPeriod(r.date, periodFor('quarter', '2027-01-15')));
    expect(dec(before)).toMatchObject({ settledCount: 0 }); expect(dec(rows)).toMatchObject({ settledCount: 1, settledValue: 700_000 }); expect(q3(before)).toHaveLength(2); expect(q3(rows).map(r => r.leadId)).toEqual(['L2']);
    // A deal with no settlement row of its own still shows exactly once after settling.
    const virtual = withSettled(data, 'L2', '2026-12-21'); expect(buildRows(virtual.settlements, virtual.lookups, DM).rows.filter(r => r.leadId === 'L2')).toMatchObject([{ status: 'settled', date: '2026-12-21' }]);
    expect(settledDateProblem('2026-12-22', '2026-12-22')).toBeNull(); expect(settledDateProblem('2026-12-23', '2026-12-22')).toMatch(/future/); expect(settledDateProblem('', '2026-12-22')).toMatch(/Choose/); expect(settledDateProblem('2026-13-40', '2026-12-22')).toMatch(/Choose/);
  });
  it('panel edits keep stage, dates, amount and totals consistent: Settled only with a date, Lost leaves Settlements, a reopened deal is settled nowhere', () => {
    const data = { settlements: [settlement('a', { lead_id: 'L1', settlement_date: '2027-01-20', loan_amount: 700_000 }), settlement('s', { lead_id: 'L2', settlement_date: '2026-12-10', status: 'settled', loan_amount: 400_000 })], lookups: lookups({ lostStatus: 'lost', leads: { L1: lead('L1', { wip_status: 'lodged' }), L2: lead('L2', { wip_status: 'settled', settled_date: '2026-12-10' }) } }) };
    const rows = (d: typeof data) => buildRows(d.settlements, d.lookups, DM).rows; const [open, settled] = rows(data);
    expect(open.status).toBe('estimated'); expect(settled.status).toBe('settled');
    // Stage: any stage but Settled saves; a Pending Settlement stage turns Estimated into Booked.
    expect(dealChangeProblem(open, { kind: 'stage', stage: 'settled', label: 'Settled' })).toMatch(/settled date/); expect(dealChangeProblem(settled, { kind: 'stage', stage: 'lodged', label: 'Lodged' })).toMatch(/confirmed first/);
    expect(dealChangeProblem(open, { kind: 'stage', stage: 'pending_settlement', label: 'Pending Settlement' })).toBeNull(); expect(rows(applyDealChange(data, 'L1', { kind: 'stage', stage: 'pending_settlement', label: 'Pending Settlement' }))[0]).toMatchObject({ status: 'booked', date: '2027-01-20' });
    // Amount: only above $0, and the total follows.
    expect(dealChangeProblem(open, { kind: 'amount', amount: 0 })).toMatch(/above \$0/); expect(dealChangeProblem(open, { kind: 'amount', amount: NaN })).toMatch(/above \$0/); expect(totals(rows(applyDealChange(data, 'L1', { kind: 'amount', amount: 750_000 }))).value).toBe(1_150_000);
    // Settled date: only on a settled deal, never in the future, and the settled bucket moves month.
    expect(dealChangeProblem(open, { kind: 'settledDate', date: '2026-12-01', today: TODAY })).toMatch(/Mark settled/); expect(dealChangeProblem(settled, { kind: 'settledDate', date: '2026-12-16', today: TODAY })).toMatch(/future/);
    const moved = applyDealChange(data, 'L2', { kind: 'settledDate', date: '2026-11-28', today: TODAY }); expect(rows(moved)[1]).toMatchObject({ status: 'settled', date: '2026-11-28' }); expect(moved.lookups.leads.L2.settled_date).toBe('2026-11-28');
    // Lost: never a settled deal; the deal leaves Settlements and is counted as hidden, not deleted.
    expect(dealChangeProblem(settled, { kind: 'lost' })).toMatch(/not marked Lost/); const lost = applyDealChange(data, 'L1', { kind: 'lost' }); expect(lost.lookups.leads.L1).toMatchObject({ status: 'lost', wip_status: null }); expect(rows(lost).map(r => r.leadId)).toEqual(['L2']); expect(buildRows(lost.settlements, lost.lookups, DM).hidden.lost).toBe(1);
    // Reopen: only a settled deal; afterwards nothing counts it as settled.
    expect(dealChangeProblem(open, { kind: 'reopen', stage: 'lodged', label: 'Lodged' })).toMatch(/nothing to reopen/); const reopened = applyDealChange(data, 'L2', { kind: 'reopen', stage: 'pending_settlement', label: 'Pending Settlement' });
    expect(rows(reopened)[1]).toMatchObject({ status: 'booked', date: '2026-12-10', amount: 400_000 }); expect(totals(rows(reopened))).toMatchObject({ settledCount: 0, settledValue: 0, toSettleCount: 2 }); expect(reopened.lookups.leads.L2).toMatchObject({ wip_status: 'pending_settlement', settled_date: null });
    expect(data.settlements[1].status).toBe('settled');
  });
  it('a deal with a projected date and no settlement row is counted once, and never when it already has a row, is settled or is shelved', () => {
    const virtual = (id: string, leadId: string) => settlement(id, { lead_id: leadId, virtual: true, settlement_date: '2027-02-01', loan_amount: 300_000 });
    const look = lookups({ leads: { est, early, done: lead('done', { wip_status: 'settled' }), gone: lead('gone', { status: 'lost/archived', wip_status: null }) } });
    const built = buildRows([settlement('real', { lead_id: 'est', settlement_date: '2027-02-02' }), virtual('v-dup', 'est'), virtual('v-new', 'early'), virtual('v-done', 'done'), virtual('v-gone', 'gone'), virtual('v-nolead', 'missing')], look, DM);
    expect(built.rows.map(r => [r.id, r.virtual, r.status])).toEqual([['real', false, 'estimated'], ['v-new', true, 'estimated']]); expect(built.hidden).toEqual({ lost: 0, parked: 0 });
  });

  describe('quarterly target', () => {
    const now = quarterOf(TODAY); const next = quarterOf(TODAY, 1);
    const quarterly = (year: number, month: number, amount: number | string): WbTarget => ({ target_period: 'quarterly', target_year: year, target_month: month, target_amount: amount });
    it('a monthly target is never read as a quarterly one, whichever month it is for', () => {
      const monthly: WbTarget[] = [10, 11, 12].map(m => ({ target_period: 'monthly', target_year: 2026, target_month: m, target_amount: 7_000_000 }));
      expect(quarterTarget(monthly, now)).toBeNull(); expect(quarterTarget([...monthly, quarterly(2026, 10, '5000000')], now)).toBe(5_000_000);
      expect(quarterTarget([], now)).toBeNull(); expect(quarterTarget([quarterly(2026, 10, 0)], now)).toBeNull();
    });
    it('each quarter has its own target: set, edit and clear one without touching the other', () => {
      let targets = withQuarterTarget([], now, 5_000_000);
      expect([quarterTarget(targets, now), quarterTarget(targets, next)]).toEqual([5_000_000, null]);
      targets = withQuarterTarget(targets, next, 6_000_000); targets = withQuarterTarget(targets, now, 5_500_000);
      expect([quarterTarget(targets, now), quarterTarget(targets, next)]).toEqual([5_500_000, 6_000_000]); expect(targets).toHaveLength(2);
      targets = withQuarterTarget(targets, now, null);
      expect([quarterTarget(targets, now), quarterTarget(targets, next)]).toEqual([null, 6_000_000]); expect(targets).toEqual([quarterly(2027, 1, 6_000_000)]);
      expect(quarterTarget([quarterly(2025, 10, 9_000_000)], now)).toBeNull();
    });
    it('a typed target is whole dollars, and blank or zero is no target', () => { expect(parseTarget('$3,500,000')).toBe(3_500_000); expect(parseTarget('')).toBeNull(); expect(parseTarget('$0')).toBeNull(); expect(parseTarget('abc')).toBeNull(); });
    const q = rowsOf([
      settlement('s1', { settlement_date: '2026-10-01', status: 'settled', loan_amount: 400_000 }), settlement('b1', { settlement_date: '2026-12-31', loan_amount: 600_000 }),
      settlement('b2', { settlement_date: '2026-11-11', status: 'docs_returned', loan_amount: 250_000 }), settlement('sep', { settlement_date: '2026-09-30', status: 'settled', loan_amount: 9_000_000 }),
      settlement('n1', { settlement_date: '2027-01-01', loan_amount: 300_000 }), settlement('n2', { settlement_date: '2027-03-31', lead_id: 'early', loan_amount: 450_000 }), settlement('ns', { settlement_date: '2027-02-02', status: 'settled', loan_amount: 100_000 }),
      settlement('jun', { settlement_date: '2027-06-30', loan_amount: 70_000 }), settlement('jul', { settlement_date: '2027-07-01', loan_amount: 1 }),
    ], lookups({ leads: { early } }));
    it('settled + booked + estimated is the total, and booked + estimated is the pipeline, by count and by value', () => {
      const p = quarterProgress(q, now, 2_500_000);
      expect(p).toMatchObject({ settledCount: 1, settledValue: 400_000, bookedCount: 1, bookedValue: 600_000, estimatedCount: 1, estimatedValue: 250_000, pipelineCount: 2, pipelineValue: 850_000, count: 3, value: 1_250_000 });
      expect(p.bookedCount + p.estimatedCount).toBe(p.pipelineCount); expect(p.settledCount + p.pipelineCount).toBe(p.count); expect(p.settledValue + p.bookedValue + p.estimatedValue).toBe(p.value);
    });
    it('under target: percentage, settled percentage and what remains', () => { expect(quarterProgress(q, now, 2_500_000)).toMatchObject({ target: 2_500_000, pct: 50, settledPct: 16, remaining: 1_250_000, over: 0 }); });
    it('over target: more than 100% and the amount over, nothing remaining', () => { expect(quarterProgress(q, now, 1_000_000)).toMatchObject({ pct: 125, remaining: 0, over: 250_000 }); });
    it('exactly on target is 100% with nothing remaining or over, and a dollar short is 99%', () => {
      expect(quarterProgress(q, now, 1_250_000)).toMatchObject({ pct: 100, remaining: 0, over: 0 }); expect(quarterProgress(q, now, 1_250_001)).toMatchObject({ pct: 99, remaining: 1, over: 0 });
    });
    it('no target: the figures stay, with no percentage, remaining or over', () => {
      expect(quarterProgress(q, now, null)).toMatchObject({ value: 1_250_000, target: null, pct: null, settledPct: null, remaining: null, over: null });
    });
    it('the upcoming quarter’s booked, estimated and pipeline figures equal the Upcoming quarter panel', () => {
      const p = quarterProgress(q, next, 1_500_000); const panel = upcomingQuarter(q, TODAY);
      expect([p.bookedCount, p.bookedValue, p.estimatedCount, p.estimatedValue, p.pipelineCount, p.pipelineValue]).toEqual([panel.bookedCount, panel.bookedValue, panel.estimatedCount, panel.estimatedValue, panel.count, panel.value]);
      expect(p).toMatchObject({ bookedCount: 1, bookedValue: 300_000, estimatedCount: 1, estimatedValue: 450_000, settledCount: 1, settledValue: 100_000, value: 850_000, pct: 56, remaining: 650_000 });
    });
    it('a financial year is its four quarters in order: FY27 is Jul–Sep 2026, Oct–Dec 2026, Jan–Mar 2027, Apr–Jun 2027', () => {
      expect(fyQuarters(2027).map(x => [x.label, x.from, x.to, x.year, x.startMonth])).toEqual([['Jul–Sep 2026', '2026-07-01', '2026-09-30', 2026, 7], ['Oct–Dec 2026', '2026-10-01', '2026-12-31', 2026, 10], ['Jan–Mar 2027', '2027-01-01', '2027-03-31', 2027, 1], ['Apr–Jun 2027', '2027-04-01', '2027-06-30', 2027, 4]]);
      expect(fyQuarters(2028)[0].from).toBe('2027-07-01'); expect(fyQuarters(2027)[1]).toEqual(now);
    });
    it('the year row is the four quarters added up, against the sum of the targets that are set', () => {
      const targets = [quarterly(2026, 10, 2_500_000), quarterly(2027, 1, 1_500_000), quarterly(2027, 7, 99)];
      const quarters = fyQuarters(2027).map(x => quarterProgress(q, x, quarterTarget(targets, x))); const year = yearProgress(2027, quarters);
      expect(quarters.map(x => x.value)).toEqual([9_000_000, 1_250_000, 850_000, 70_000]); expect(quarters.map(x => x.target)).toEqual([null, 2_500_000, 1_500_000, null]);
      expect(year).toMatchObject({ label: 'FY27', targetsSet: 2, target: 4_000_000, settledCount: 3, settledValue: 9_500_000, bookedCount: 3, bookedValue: 970_000, estimatedCount: 2, estimatedValue: 700_000, pipelineCount: 5, pipelineValue: 1_670_000, count: 8, value: 11_170_000, pct: 279, remaining: 0, over: 7_170_000 });
      for (const key of ['settledValue', 'bookedValue', 'estimatedValue', 'pipelineValue', 'value', 'count'] as const) expect(year[key]).toBe(quarters.reduce((n, x) => n + x[key], 0));
      expect(yearProgress(2027, fyQuarters(2027).map(x => quarterProgress(q, x, null)))).toMatchObject({ target: null, pct: null, remaining: null, targetsSet: 0, value: 11_170_000 });
    });
    it('a period’s target: a quarter’s own, the set quarters added up for a financial year, and never one for a month', () => {
      const targets = [quarterly(2026, 10, 2_500_000), quarterly(2027, 1, 1_500_000)];
      expect(targetFor(targets, periodFor('month', TODAY)).target).toBeNull(); expect(targetFor(targets, periodFor('quarter', TODAY)).target).toBe(2_500_000);
      expect(targetFor(targets, periodFor('quarter', '2026-08-01')).target).toBeNull(); expect(targetFor(targets, periodFor('fy', TODAY))).toMatchObject({ target: 4_000_000 }); expect(targetFor(targets, periodFor('fy', TODAY)).note).toContain('2 of 4 quarters');
      expect(targetFor([], periodFor('fy', TODAY)).target).toBeNull(); expect(against({ value: 50, settledValue: 10 }, null)).toEqual({ target: null, pct: null, settledPct: null, remaining: null, over: null });
    });
    it('Performance uses the same figures for a month, a quarter and a financial year, and compares with the period before', () => {
      const dec = performance(q, periodFor('month', TODAY)); const qtr = performance(q, periodFor('quarter', TODAY)); const fy = performance(q, periodFor('fy', TODAY));
      expect(dec).toMatchObject({ settledCount: 0, bookedCount: 1, bookedValue: 600_000, estimatedCount: 0, value: 600_000, previousLabel: 'November 2026', growth: null, avgLoan: 0 });
      expect(qtr).toMatchObject({ ...split(q.filter(r => inPeriod(r.date, quarterOf(TODAY)))), previousLabel: 'FY27 Q1 (Jul – Sep 2026)', previousSettledValue: 9_000_000, avgLoan: 400_000 }); expect(qtr.growth).toBeCloseTo(-95.56, 1);
      expect(fy).toMatchObject({ settledCount: 3, settledValue: 9_500_000, pipelineValue: 1_670_000, value: 11_170_000, previousLabel: 'FY26 (Jul 2025 – Jun 2026)', growth: null }); expect(fy.settledRows.map(r => r.id)).toEqual(['sep', 's1', 'ns']);
      const typed = rowsOf([settlement('p', { status: 'settled', application_type: 'Purchase', lender: 'CBA', lead_source: 'google' }), settlement('r', { status: 'settled', application_type: 'refinance', lender: 'CBA' }), settlement('p2', { status: 'settled', application_type: 'purchase', lender: 'ANZ', lead_source: 'google' }), settlement('pr', { status: 'settled', application_type: 'Purchase & Refinance' })]);
      expect(performance(typed, periodFor('month', TODAY))).toMatchObject({ purchasePct: 67, refinancePct: 33, topLender: 'CBA', topSource: 'Google' });
    });
  });
});

describe('lead sources', () => {
  const rows = rowsOf([
    settlement('jan1', { settlement_date: '2027-01-12', loan_amount: 700_000, lead_source: 'google' }), settlement('jan2', { settlement_date: '2027-01-03', loan_amount: 300_000, lead_source: 'Google' }),
    settlement('janSettled', { settlement_date: '2027-01-05', status: 'settled', lead_source: 'existing_client', loan_amount: 2_000_000 }), settlement('feb', { settlement_date: '2027-02-01', lead_source: null, loan_amount: 100_000 }), settlement('dec', { settlement_date: '2026-12-30', lead_source: 'Tony Spies', loan_amount: 900_000 }),
  ]);
  it('sources are counted and valued, biggest first, with the same source in a different case as one line', () => {
    expect(sourceBreakdown(rows)).toEqual([{ source: 'Existing Client', count: 1, value: 2_000_000 }, { source: 'Google', count: 2, value: 1_000_000 }, { source: 'Tony Spies', count: 1, value: 900_000 }, { source: 'No source recorded', count: 1, value: 100_000 }]);
    expect(sourceBreakdown(rows).reduce((n, s) => n + s.value, 0)).toBe(totals(rows).value);
  });
});

describe('CSV export', () => {
  it('has the Whiteboard sheet’s columns in its order', () => {
    expect(WHITEBOARD_COLUMNS).toEqual(['Month', 'Broker', 'Lending Assistant', 'Name', 'Settlement Date', 'Status', 'Loan Amount', 'Pending Approval', 'Pre-Settlement Check Completed', 'Lender', 'Application Type', 'Lead Source', 'Contact', 'Discharge Complete & Date Submitted to OFI', 'Security Address', 'Referrer Paid', 'Commission Paid']);
    expect(WHITEBOARD_COLUMNS).toHaveLength(17);
    expect(toCsv([]).split('\r\n')).toEqual([WHITEBOARD_COLUMNS.map(c => `"${c}"`).join(',')]);
  });
  it('writes one line per row given, with ticks as Yes / No and blanks where there is no value', () => {
    const look = lookups({ leads: { l1: lead('l1', { assigned_to: 'la', wip_status: 'conditional_approval' }) } });
    const rows = rowsOf([
      settlement('a', { lead_id: 'l1', client_name: 'Smith, "Jo" & Co', settlement_date: '2026-12-18', loan_amount: 750_000.4, lender: 'CBA', application_type: 'Refinance', lead_source: 'google', contact_name: 'Tony', security_address: '1 A St, Glenroy', pre_settlement_check_completed: true, discharge_completed: true, discharge_submitted_date: '2026-12-10', commission_paid: true }),
      settlement('b', { client_name: '=HYPERLINK("x")', settlement_date: '2027-01-02', status: 'settled', loan_amount: 0 }),
    ], look);
    const lines = toCsv(rows).split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[1]).toBe('"December 2026","Damian Medici","Simmon Sleiman","Smith, ""Jo"" & Co","18/12/2026","Estimated","750000","750000","Yes","CBA","Refinance","Google","Tony","Yes - 10/12/2026","1 A St, Glenroy","No","Yes"');
    expect(lines.every(line => line.split('","').length === 17)).toBe(true);
    expect(lines[2]).toBe('"January 2027","Damian Medici","","\'=HYPERLINK(""x"")","02/01/2027","Settled","0","","No","","","","","No","","No","No"');
  });
});

describe('correcting a hand-entered settlement', () => {
  const form = manualForm(settlement('m', { client_name: 'Old Name', loan_amount: 512_345.6, status: 'docs_issued', lender: 'CBA' }));
  it('starts from what is saved, with the amount in commas', () => { expect(form).toMatchObject({ client_name: 'Old Name', settlement_date: '2026-12-18', loan_amount: '512,346', status: 'booked', lender: 'CBA', security_address: '' }); });
  it('saves trimmed values, a whole-dollar amount and empty rather than made-up text', () => {
    expect(manualPatch({ ...form, client_name: '  New Name ', loan_amount: '$650,000', lender: ' ', security_address: ' 1 A St ', status: 'settled' })).toEqual({ patch: { client_name: 'New Name', settlement_date: '2026-12-18', loan_amount: 650_000, status: 'settled', lender: null, application_type: null, lead_source: null, contact_name: null, security_address: '1 A St' } });
  });
  it('needs a name, a real date and a known status', () => {
    expect(manualPatch({ ...form, client_name: ' ' })).toEqual({ error: 'Enter the client name.' }); expect(manualPatch({ ...form, settlement_date: '' })).toEqual({ error: 'Choose the settlement date.' }); expect(manualPatch({ ...form, status: 'deleted' })).toEqual({ error: 'Choose a status.' });
  });
  it('never touches ticks, the broker or a deal link', () => { for (const column of ['lead_id', 'broker_id', 'referrer_paid', 'commission_paid', 'id']) expect(MANUAL_COLUMNS as readonly string[]).not.toContain(column); });
});

describe('sample mode', () => {
  const sample = sampleWhiteboard(TODAY);
  it('is made-up, labelled, and includes another broker’s row that must not show', () => {
    expect(sample.settlements.every(s => s.id.startsWith('sample-settlement-') && s.client_name.includes('(Sample)'))).toBe(true);
    const built = buildRows(sample.settlements, sample.lookups, 'preview-user-id');
    expect(built.rows).toHaveLength(sample.settlements.length - 1); expect(built.rows.some(r => r.name.startsWith('Other Broker'))).toBe(false);
    expect(needsAttention(built.rows, TODAY).length).toBeGreaterThan(0); expect(upcomingQuarter(built.rows, TODAY)).toMatchObject({ count: 2, bookedCount: 1, estimatedCount: 1 }); expect(monthView(built.rows, TODAY).remaining.map(r => r.name.split(' ')[0])).toEqual(['Vera', 'Uri', 'Tara', 'Wes']); expect(monthView(built.rows, TODAY).settled.map(r => r.name.split(' ')[0])).toEqual(['Rosa']);
    expect(quarterTarget(sample.targets, quarterOf(TODAY))).toBe(6_000_000); expect(quarterTarget(sample.targets, quarterOf(TODAY, 1))).toBeNull();
  });
});

describe('the page and its storage', () => {
  const read = (path: string) => readFileSync(path, 'utf8');
  const sql = read('drizzle/migrations/0036_settlement_whiteboard_ticks_and_targets.sql');
  it('the migration only adds: checklist columns, one target per month and target policies for the brokerage', () => {
    for (const column of ['discharge_submitted_date date', 'photo_gift boolean NOT NULL DEFAULT false', 'referrer_paid boolean NOT NULL DEFAULT false', 'commission_paid boolean NOT NULL DEFAULT false']) expect(sql).toContain(`ADD COLUMN IF NOT EXISTS ${column}`);
    expect(sql).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS settlement_targets_broker_month_unique/);
    expect(sql).not.toMatch(/\bDROP\b|\bDELETE\b|TRUNCATE|referral_partner|TO anon|TO public/i);
    expect(sql.match(/CREATE POLICY/g)).toHaveLength(2);
    expect(sql).toMatch(/FOR INSERT TO authenticated/); expect(sql).toMatch(/FOR UPDATE TO authenticated/);
    expect(sql).toContain("'broker_staff'"); expect(sql).toContain('get_my_broker_id');
  });
  it('the one change to a deal is its projected settlement date, through one database action that refuses settled loans and records the timeline', () => {
    const api = read('src/lib/whiteboardApi.ts'); const fn = read('drizzle/migrations/0040_settlement_set_projected_date.sql');
    expect(api.match(/\.rpc\(/g)).toHaveLength(2); expect(api).toContain("db.rpc('settlement_reopen_deal', { _lead_id: leadId, _stage: stage })"); expect(api).toContain("db.rpc('settlement_set_projected_date', { _settlement_id: target.settlementId, _lead_id: target.leadId, _new_date: date })");
    expect(fn).toContain('SECURITY INVOKER'); expect(fn).not.toContain('SECURITY DEFINER'); expect(fn).toMatch(/REVOKE ALL ON FUNCTION[^;]+FROM PUBLIC, anon/); expect(fn).toMatch(/GRANT EXECUTE ON FUNCTION[^;]+TO authenticated;/);
    expect(fn).toContain('UPDATE public.leads SET estimated_settlement_date = _new_date WHERE id = _lead'); expect(fn).toContain("UPDATE public.settlements SET settlement_date = _new_date\n      WHERE lead_id = _lead AND status <> 'settled'");
    expect(fn.match(/This loan has settled/g)).toHaveLength(2); expect(fn).toContain("_l.settled_date IS NOT NULL OR _l.wip_status = 'settled'"); expect(fn).toContain('Projected settlement date changed from Settlements: ');
    expect(fn).not.toMatch(/\bDROP\b|DELETE FROM|TRUNCATE|settled_date\s*=|wip_status\s*=\s*_|loan_amount\s*=|referral_partner|\bTO anon\b|\bTO public\b/i);
  });
  it('the Whiteboard never writes a deal directly, and writes settlements only through the tick save and the hand-entered correction', () => {
    const api = read('src/lib/whiteboardApi.ts'); const page = [read('src/components/settlements/Whiteboard.tsx'), read('src/pages/Settlements.tsx')].join('\n');
    expect(api).not.toMatch(/from\('(loan_splits|contacts|profiles|lead_statuses|wip_statuses)'\)\s*\.(update|insert|delete|upsert)/); expect(api).not.toMatch(/from\('leads'\)\s*\.(insert|delete|upsert)/);
    // The one direct write to a deal is Mark settled: the deal's own settle write, refused for a deal that already has a settled date.
    expect(api.match(/from\('leads'\)\.update\(/g)).toHaveLength(1); expect(api).toContain("db.from('leads').update(patch).eq('id', leadId)");
    expect(api).toContain("settlementTransition('wip_status', 'settled', date), 'unsettledOnly'"); expect(api).toContain("settlementTransition('wip_status', stage), 'unsettledOnly'"); expect(api).toContain("{ settled_date: date }, 'settledOnly'"); expect(api).toContain("{ status: lostStatus, wip_status: null }, 'unsettledOnly'");
    expect(api).not.toMatch(/\.upsert\(/);
    // The one delete clears a single quarter's target; nothing else on the page can delete.
    expect(api.match(/\.delete\(/g)).toHaveLength(1); expect(api).toContain("from('settlement_targets').delete().eq('broker_id', brokerId).eq('target_period', 'quarterly').eq('target_year', year).eq('target_month', startMonth)");
    // Two writes to settlements exist: the tick save, and the correction of a hand-entered row, which the database filter limits to rows with no deal.
    expect(api.match(/from\('settlements'\)\.update\(/g)).toHaveLength(2);
    expect(api).toContain(".update(allowed).eq('id', settlementId).is('lead_id', null)");
    expect(api).not.toMatch(/from\('settlements'\)\.insert/);
    expect(page).not.toMatch(/supabase\s*\.from\('(settlements|leads)'\)/); expect(page).not.toMatch(/AddSettlementDialog|EditSettlementDialog|deleteSettlement|updateSettlement|addSettlement/);
  });
  it('quarterly targets: the migration only adds — one target per quarter, a clear rule for the brokerage, and nothing is deleted', () => {
    const q = read('drizzle/migrations/0039_settlement_quarterly_targets.sql');
    expect(q).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS settlement_targets_broker_quarter_unique/); expect(q).toContain("target_month IN (1, 4, 7, 10)");
    expect(q.match(/CREATE POLICY/g)).toHaveLength(1); expect(q).toMatch(/FOR DELETE TO authenticated/); expect(q).toContain("'broker_staff'"); expect(q).toContain('get_my_broker_id');
    expect(q).not.toMatch(/\bDROP\b|DELETE FROM|TRUNCATE|\bUPDATE\b|\bINSERT\b|referral_partner|TO anon|TO public/i);
    expect(q).toContain('DEPRECATED: Photo / Gift');
  });
  const sources = ['src/lib/whiteboard.ts', 'src/lib/whiteboardApi.ts', 'src/hooks/useWhiteboard.ts', 'src/components/settlements/Whiteboard.tsx', 'src/components/settlements/TopPanels.tsx', 'src/components/settlements/TargetsTab.tsx', 'src/components/settlements/PerformanceTab.tsx', 'src/components/settlements/AttentionTab.tsx', 'src/components/settlements/DateEdit.tsx', 'src/components/settlements/PeriodControls.tsx', 'src/pages/Settlements.tsx'].map(path => [path, read(path)] as const);
  it('Photo / Gift is gone from the rules, the saves, the screen and the export', () => {
    for (const [path, text] of sources) expect(text, path).not.toMatch(/photo|gift/i);
    expect(FILTERS.map(f => f.key)).toEqual(['all', 'booked', 'settled', 'missing']); expect(TICK_COLUMNS as readonly string[]).not.toContain('photo_gift');
  });
  it('no monthly target remains: only quarterly targets are read or saved', () => {
    for (const [path, text] of sources) expect(text, path).not.toMatch(/month(ly)?[ -]target|'monthly'|periodTarget|saveTarget\b/i);
    const api = read('src/lib/whiteboardApi.ts');
    expect(api.match(/'quarterly'/g)!.length).toBeGreaterThanOrEqual(4); expect(api).toContain(".eq('broker_id', brokerId).eq('target_period', 'quarterly')");
  });
  it('the page is in the fact-find look and opens the deal beside it, with the full deal one link away', () => {
    const board = ['Whiteboard', 'TopPanels', 'TargetsTab', 'PeriodControls', 'AttentionTab', 'PerformanceTab', 'DealPanel'].map(name => read(`src/components/settlements/${name}.tsx`)).join('\n');
    for (const name of ['columnHead', 'columnTitle', 'meta', 'pageTitle', 'viewGroup', 'viewButton', 'viewOn', 'viewOff', 'search', 'chip', 'green', 'amber', 'neutral', 'card', 'count', 'bar', 'empty']) expect(board, name).toContain(`FF.${name}`);
    expect(board).toContain('FF_STAT.card'); expect(board).toContain('fullDealPath(row.leadId'); expect(board).not.toContain('navigate(');
    expect(board).toContain('sticky top-0'); expect(board).toContain('sm:sticky sm:left-0');
  });
});
