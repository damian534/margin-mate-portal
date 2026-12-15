// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  PENDING_APPROVAL_STAGES, TICK_COLUMNS, WHITEBOARD_COLUMNS, applyView, buildRows, comingUp, fyEndYear, fyQuarter, inPeriod, matchesFilter, missingTicks, money, needsAttention, periodFor, periodTarget,
  progressPct, requiredTicks, manualForm, manualPatch, MANUAL_COLUMNS, sampleWhiteboard, shiftPeriod, sourceBreakdown, statusFor, tickPatch, toCsv, totals, viewTitle,
  type WbLead, type WbLookups, type WbSettlement,
} from './whiteboard';

const DM = 'dm-user'; const OTHER = 'other-broker'; const TODAY = '2026-12-15';
const settlement = (id: string, patch: Partial<WbSettlement> = {}): WbSettlement => ({
  id, broker_id: DM, lead_id: null, client_name: `Client ${id}`, settlement_date: '2026-12-18', status: 'booked', loan_amount: 500_000, lender: null, application_type: null, lead_source: null, security_address: null, contact_name: null,
  lending_assistant_id: null, pre_settlement_check_completed: false, discharge_completed: false, discharge_submitted_date: null, photo_gift: false, referrer_paid: false, commission_paid: false, ...patch,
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
  it('a booked date reads Booked, future or not', () => {
    expect(statusFor({ status: 'booked' }, { wip_status: 'pending_settlement', settled_date: null })).toBe('booked');
    for (const status of ['pending', 'docs_issued', 'pending_approval', 'estimated']) expect(statusFor({ status }, null)).toBe('booked');
  });
  it('Docs Returned comes from the deal stage, or from a hand-entered row marked docs returned', () => {
    expect(statusFor({ status: 'booked' }, { wip_status: 'loan_docs_returned', settled_date: null })).toBe('docs_returned');
    expect(statusFor({ status: 'docs_returned' }, null)).toBe('docs_returned');
    expect(statusFor({ status: 'docs_returned' }, { wip_status: 'formal_approval', settled_date: null })).toBe('booked');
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
  it('once settled also expects Photo / Gift and Commission paid, and Referrer paid only with a referrer', () => {
    expect(requiredTicks(settled)).toEqual(['pre_settlement_check_completed', 'photo_gift', 'referrer_paid', 'commission_paid']);
    expect(requiredTicks(settledNoRef)).toEqual(['pre_settlement_check_completed', 'discharge_completed', 'photo_gift', 'commission_paid']);
  });
  it('a tick that is on is no longer missing', () => {
    expect(missingTicks(booked)).toEqual(['pre_settlement_check_completed']);
    expect(missingTicks(rowsOf([settlement('a', { pre_settlement_check_completed: true })])[0])).toEqual([]);
  });
  it('a tick saves only its own column; the discharge tick carries its date', () => {
    expect(tickPatch('photo_gift', true, TODAY)).toEqual({ photo_gift: true });
    expect(tickPatch('commission_paid', false, TODAY)).toEqual({ commission_paid: false });
    expect(tickPatch('discharge_completed', true, TODAY)).toEqual({ discharge_completed: true, discharge_submitted_date: TODAY });
    expect(tickPatch('discharge_completed', true, TODAY, '2026-12-01')).toEqual({ discharge_completed: true, discharge_submitted_date: '2026-12-01' });
    expect(tickPatch('discharge_completed', false, TODAY, '2026-12-01')).toEqual({ discharge_completed: false, discharge_submitted_date: null });
  });
  it('the columns the page may write never include a deal’s stage, date or amount', () => {
    expect([...TICK_COLUMNS].sort()).toEqual(['commission_paid', 'discharge_completed', 'discharge_submitted_date', 'photo_gift', 'pre_settlement_check_completed', 'referrer_paid']);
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
  it('a month uses its own target; a quarter or year sums its monthly targets and says how many are set', () => {
    const targets = [{ target_year: 2026, target_month: 12, target_amount: 3_000_000 }, { target_year: 2026, target_month: 10, target_amount: '2000000' }, { target_year: 2027, target_month: 1, target_amount: 4_000_000 }, { target_year: 2025, target_month: 12, target_amount: 9_000_000 }];
    expect(periodTarget(targets, periodFor('month', TODAY))).toEqual({ amount: 3_000_000, monthsSet: 1, months: 1 });
    expect(periodTarget(targets, periodFor('quarter', TODAY))).toEqual({ amount: 5_000_000, monthsSet: 2, months: 3 });
    expect(periodTarget(targets, periodFor('fy', TODAY))).toEqual({ amount: 9_000_000, monthsSet: 3, months: 12 });
    expect(periodTarget([], periodFor('month', TODAY)).amount).toBe(0);
    expect(progressPct(1_500_000, 3_000_000)).toBe(50); expect(progressPct(1, 0)).toBeNull();
  });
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
    settlement('b', { client_name: 'Bianca Trial', lender: 'Macquarie', security_address: '4 Low Rd, Coburg', settlement_date: '2026-12-05', loan_amount: 900_000, status: 'settled', pre_settlement_check_completed: true, photo_gift: true, commission_paid: true }),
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

describe('coming up and lead sources', () => {
  const rows = rowsOf([
    settlement('jan1', { settlement_date: '2027-01-12', loan_amount: 700_000, lead_source: 'google' }), settlement('jan2', { settlement_date: '2027-01-03', loan_amount: 300_000, lead_source: 'Google' }),
    settlement('janSettled', { settlement_date: '2027-01-05', status: 'settled', lead_source: 'existing_client', loan_amount: 2_000_000 }), settlement('feb', { settlement_date: '2027-02-01', lead_source: null, loan_amount: 100_000 }), settlement('dec', { settlement_date: '2026-12-30', lead_source: 'Tony Spies', loan_amount: 900_000 }),
  ]);
  it('coming up is next calendar month’s unsettled rows with their count and value', () => {
    const next = comingUp(rows, TODAY);
    expect(next.period.label).toBe('January 2027'); expect(next.rows.map(r => r.id)).toEqual(['jan2', 'jan1']); expect(next.count).toBe(2); expect(next.value).toBe(1_000_000);
  });
  it('sources are counted and valued, biggest first, with the same source in a different case as one line', () => {
    expect(sourceBreakdown(rows)).toEqual([{ source: 'Existing Client', count: 1, value: 2_000_000 }, { source: 'Google', count: 2, value: 1_000_000 }, { source: 'Tony Spies', count: 1, value: 900_000 }, { source: 'No source recorded', count: 1, value: 100_000 }]);
    expect(sourceBreakdown(rows).reduce((n, s) => n + s.value, 0)).toBe(totals(rows).value);
  });
});

describe('CSV export', () => {
  it('has the Whiteboard sheet’s columns in its order', () => {
    expect(WHITEBOARD_COLUMNS).toEqual(['Month', 'Broker', 'Lending Assistant', 'Name', 'Settlement Date', 'Status', 'Loan Amount', 'Pending Approval', 'Pre-Settlement Check Completed', 'Lender', 'Application Type', 'Lead Source', 'Contact', 'Discharge Complete & Date Submitted to OFI', 'Security Address', 'Photo/Gift', 'Referrer Paid', 'Commission Paid']);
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
    expect(lines[1]).toBe('"December 2026","Damian Medici","Simmon Sleiman","Smith, ""Jo"" & Co","18/12/2026","Booked","750000","750000","Yes","CBA","Refinance","Google","Tony","Yes - 10/12/2026","1 A St, Glenroy","No","No","Yes"');
    expect(lines[2]).toBe('"January 2027","Damian Medici","","\'=HYPERLINK(""x"")","02/01/2027","Settled","0","","No","","","","","No","","No","No","No"');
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
  it('never touches ticks, the broker or a deal link', () => { for (const column of ['lead_id', 'broker_id', 'photo_gift', 'commission_paid', 'id']) expect(MANUAL_COLUMNS as readonly string[]).not.toContain(column); });
});

describe('sample mode', () => {
  const sample = sampleWhiteboard(TODAY);
  it('is made-up, labelled, and includes another broker’s row that must not show', () => {
    expect(sample.settlements.every(s => s.id.startsWith('sample-settlement-') && s.client_name.includes('(Sample)'))).toBe(true);
    const built = buildRows(sample.settlements, sample.lookups, 'preview-user-id');
    expect(built.rows).toHaveLength(sample.settlements.length - 1); expect(built.rows.some(r => r.name.startsWith('Other Broker'))).toBe(false);
    expect(needsAttention(built.rows, TODAY).length).toBeGreaterThan(0); expect(comingUp(built.rows, TODAY).count).toBe(2);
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
  it('the Whiteboard never writes a deal, and writes settlements only through the tick save', () => {
    const api = read('src/lib/whiteboardApi.ts'); const page = [read('src/components/settlements/Whiteboard.tsx'), read('src/pages/Settlements.tsx')].join('\n');
    expect(api).not.toMatch(/from\('(leads|loan_splits|contacts|profiles|lead_statuses|wip_statuses)'\)\s*\.(update|insert|delete|upsert)/);
    expect(api).not.toMatch(/\.(delete|upsert|rpc)\(/);
    // Two writes to settlements exist: the tick save, and the correction of a hand-entered row, which the database filter limits to rows with no deal.
    expect(api.match(/from\('settlements'\)\.update\(/g)).toHaveLength(2);
    expect(api).toContain(".update(allowed).eq('id', settlementId).is('lead_id', null)");
    expect(api).not.toMatch(/from\('settlements'\)\.insert/);
    expect(page).not.toMatch(/supabase\s*\.from\('(settlements|leads)'\)/); expect(page).not.toMatch(/AddSettlementDialog|EditSettlementDialog|deleteSettlement|updateSettlement|addSettlement/);
  });
  it('the page is in the fact-find look and opens the existing deal view', () => {
    const board = read('src/components/settlements/Whiteboard.tsx');
    for (const name of ['pageTitle', 'viewGroup', 'viewButton', 'viewOn', 'viewOff', 'search', 'chip', 'green', 'amber', 'neutral', 'card', 'count', 'bar', 'empty']) expect(board, name).toContain(`FF.${name}`);
    expect(board).toContain('FF_STAT.card'); expect(board).toContain('navigate(`/admin?lead=${row.leadId}');
    expect(board).toContain('sticky top-0'); expect(board).toContain('sm:sticky sm:left-0');
  });
});
