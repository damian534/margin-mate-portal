/**
 * The Settlements section, as pure rules: which settlements belong to a brokerage, the period they fall in, their
 * status chip, the checklist ticks, the totals, what needs attention, search / filter / sort and the CSV export.
 * Dates are plain 'YYYY-MM-DD' strings throughout; the only time-zone rule is that "today" is the date in Melbourne.
 */
export type PeriodMode = 'month' | 'quarter' | 'fy';
export interface Period { mode: PeriodMode; from: string; to: string; label: string; months: { year: number; month: number }[] }

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = (n: number) => String(n).padStart(2, '0');
const isoDay = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const parts = (date: string) => ({ y: Number(date.slice(0, 4)), m: Number(date.slice(5, 7)), d: Number(date.slice(8, 10)) });
const addMonths = (y: number, m: number, n: number) => { const i = y * 12 + (m - 1) + n; return { y: Math.floor(i / 12), m: (i % 12) + 1 }; };
export const addDays = (date: string, n: number) => { const { y, m, d } = parts(date); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
/** Today's date in Melbourne, wherever the browser is. */
export const todayIso = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

/** The Australian financial year a date falls in, named by the year it ends: 1 Jul 2026 – 30 Jun 2027 is 2027 (FY27). */
export const fyEndYear = (date: string) => { const { y, m } = parts(date); return m >= 7 ? y + 1 : y; };
/** The financial-year quarter: Jul–Sep is 1, Oct–Dec 2, Jan–Mar 3, Apr–Jun 4. */
export const fyQuarter = (date: string) => { const { m } = parts(date); return m >= 7 ? Math.floor((m - 7) / 3) + 1 : Math.floor((m + 5) / 3) + 1; };
export const fyLabel = (endYear: number) => `FY${String(endYear).slice(-2)}`;
export const monthLabel = (date: string) => { const { y, m } = parts(date); return `${MONTHS[m - 1]} ${y}`; };
const shortMonth = (m: number) => MONTHS[m - 1].slice(0, 3);

export function periodFor(mode: PeriodMode, anchor: string): Period {
  const { y, m } = parts(anchor);
  const span = (startY: number, startM: number, count: number, label: string): Period => {
    const months = Array.from({ length: count }, (_, i) => { const at = addMonths(startY, startM, i); return { year: at.y, month: at.m }; });
    const end = months[count - 1];
    return { mode, from: isoDay(startY, startM, 1), to: isoDay(end.year, end.month, lastDay(end.year, end.month)), label, months };
  };
  if (mode === 'month') return span(y, m, 1, monthLabel(anchor));
  const fy = fyEndYear(anchor);
  if (mode === 'fy') return span(fy - 1, 7, 12, `${fyLabel(fy)} (Jul ${fy - 1} – Jun ${fy})`);
  const q = fyQuarter(anchor);
  const start = addMonths(fy - 1, 7, (q - 1) * 3); const end = addMonths(start.y, start.m, 2);
  return span(start.y, start.m, 3, `${fyLabel(fy)} Q${q} (${shortMonth(start.m)} – ${shortMonth(end.m)} ${end.y})`);
}
/** The anchor date of the period before (-1) or after (+1) the one holding this anchor. */
export function shiftPeriod(mode: PeriodMode, anchor: string, by: number) {
  const { y, m } = parts(periodFor(mode, anchor).from);
  const next = addMonths(y, m, by * (mode === 'month' ? 1 : mode === 'quarter' ? 3 : 12));
  return isoDay(next.y, next.m, 1);
}
export const inPeriod = (date: string, period: Pick<Period, 'from' | 'to'>) => date >= period.from && date <= period.to;

/** The checklist. These columns are the only ones the Whiteboard ever writes. */
export const TICKS = [
  { key: 'pre_settlement_check_completed', label: 'Pre-settlement check completed', short: 'Pre-settle check' },
  { key: 'discharge_completed', label: 'Discharge complete & date submitted to OFI', short: 'Discharge / OFI' },
  { key: 'referrer_paid', label: 'Referrer paid', short: 'Referrer paid' },
  { key: 'commission_paid', label: 'Commission paid', short: 'Commission paid' },
] as const;
export type TickKey = typeof TICKS[number]['key'];
export const TICK_COLUMNS = [...TICKS.map(t => t.key), 'discharge_submitted_date'] as const;
export type TickPatch = Partial<Record<TickKey, boolean>> & { discharge_submitted_date?: string | null };
/** What a tick saves. The discharge tick carries its date: ticking stamps today unless a date is given, unticking clears it. */
export function tickPatch(key: TickKey, value: boolean, today: string, date?: string | null): TickPatch {
  if (key !== 'discharge_completed') return { [key]: value };
  return { discharge_completed: value, discharge_submitted_date: value ? (date || today) : null };
}
export const tickLabel = (key: TickKey) => TICKS.find(t => t.key === key)!.label;

export type WbStatus = 'settled' | 'docs_returned' | 'booked' | 'estimated';
export const STATUS_LABEL: Record<WbStatus, string> = { settled: 'Settled', docs_returned: 'Docs Returned', booked: 'Booked', estimated: 'Estimated' };

export interface WbSettlement {
  id: string; broker_id: string; lead_id: string | null; client_name: string; settlement_date: string; status: string; loan_amount: number | string | null;
  lender: string | null; application_type: string | null; lead_source: string | null; security_address: string | null; contact_name: string | null; lending_assistant_id: string | null;
  pre_settlement_check_completed: boolean | null; discharge_completed: boolean | null; discharge_submitted_date: string | null; referrer_paid: boolean | null; commission_paid: boolean | null;
  /** A deal with a projected date and no settlement row yet: shown so the pipeline is complete, with nothing of its own to tick. */
  virtual?: boolean;
}
export interface WbLead { id: string; status: string | null; wip_status: string | null; source: string | null; loan_purpose: string | null; assigned_to: string | null; referral_partner_id: string | null; referred_by_contact_id: string | null; settled_date: string | null }
export interface WbSplit { lead_id: string; lender: string | null; security_address: string | null }
export interface WbLookups { leads: Record<string, WbLead>; splits: WbSplit[]; people: Record<string, string>; contacts: Record<string, string>; shelved?: (lead: WbLead) => 'lost' | 'parked' | null; stageLabel?: (lead: WbLead) => string | null; /** The deal's own stage list, in board order. */ stages?: WbStage[]; /** The deal status that means Lost. */ lostStatus?: string | null }
export interface WbStage { name: string; label: string }
export interface WbRow {
  id: string; leadId: string | null; name: string; date: string; status: WbStatus; amount: number; pendingApproval: number | null;
  lender: string | null; applicationType: string | null; source: string | null; contact: string | null; address: string | null; broker: string | null; assistant: string | null;
  hasReferrer: boolean; ticks: Record<TickKey, boolean>; dischargeDate: string | null;
  /** The deal's own stage in words ("Formal Approval"), when it has a deal. */
  stage: string | null; virtual: boolean;
}

/** Deal stages that mean the loan is lodged but not yet formally approved: the loan amount shows under Pending Approval. */
export const PENDING_APPROVAL_STAGES = ['new_application', 'app_sent_signing', 'lodged', 'mir_issued', 'mir_resolved', 'aip_not_lodged', 'conditional_approval'];
/** Damian, 15 Dec 2026: a deal's settlement is Booked only once it reaches these stages; any earlier stage with a date is Estimated. */
export const BOOKED_STAGES = ['pending_settlement_conditions', 'pending_settlement'];
/**
 * The status chip. A settled deal (Settled stage or a settled date) or a settlement marked settled reads Settled; a deal
 * in the "Loan Docs Returned to Lender" stage, or a hand-entered settlement marked docs returned, reads Docs Returned;
 * a deal at a Pending Settlement stage, or a hand-entered settlement, reads Booked; any other deal with a date is Estimated.
 */
export function statusFor(settlement: Pick<WbSettlement, 'status'>, lead?: Pick<WbLead, 'wip_status' | 'settled_date'> | null): WbStatus {
  if (settlement.status === 'settled' || lead?.wip_status === 'settled' || lead?.settled_date) return 'settled';
  if (lead ? lead.wip_status === 'loan_docs_returned' : settlement.status === 'docs_returned') return 'docs_returned';
  return !lead || BOOKED_STAGES.includes(lead.wip_status || '') ? 'booked' : 'estimated';
}
const defaultShelved = (lead: WbLead) => /lost|archiv/i.test(lead.status || '') ? 'lost' as const : /park/i.test(lead.status || '') ? 'parked' as const : null;
const clean = (value: string | null | undefined) => { const text = (value || '').trim(); return text || null; };
const unique = (values: (string | null | undefined)[]) => [...new Set(values.map(clean).filter(Boolean) as string[])];
/** "existing_client" reads "Existing Client"; a source already written in words is left as typed. */
export const sourceLabel = (value: string | null | undefined) => { const text = clean(value); if (!text) return null; return /^[a-z0-9_]+$/.test(text) ? text.split('_').map(w => w[0].toUpperCase() + w.slice(1)).join(' ') : text; };

/**
 * One row per settlement belonging to this brokerage. A linked deal fills what the settlement itself does not hold
 * (lender and security address from its loan splits, application type from its purpose, its assignee and referrer).
 * A deal sitting in Lost or Parked that never settled is left off and counted, so it cannot inflate "still to settle".
 */
export function buildRows(settlements: WbSettlement[], lookups: WbLookups, brokerId: string | null) {
  const hidden = { lost: 0, parked: 0 };
  const rows: WbRow[] = [];
  // A deal is one row: a deal that already has a settlement row is never added a second time from the deal itself.
  const withRow = new Set(settlements.filter(s => !s.virtual && s.lead_id).map(s => s.lead_id));
  for (const s of settlements) {
    if (!brokerId || s.broker_id !== brokerId) continue;
    const lead = s.lead_id ? lookups.leads[s.lead_id] ?? null : null;
    const status = statusFor(s, lead);
    if (s.virtual && (!lead || status === 'settled' || withRow.has(s.lead_id))) continue;
    const shelf = lead && status !== 'settled' ? (lookups.shelved ?? defaultShelved)(lead) : null;
    if (shelf) { if (!s.virtual) hidden[shelf] += 1; continue; }
    const splits = lead ? lookups.splits.filter(x => x.lead_id === lead.id) : [];
    const amount = Number(s.loan_amount) || 0;
    const referrer = lead?.referral_partner_id ? clean(lookups.people[lead.referral_partner_id]) : null;
    const referredBy = lead?.referred_by_contact_id ? clean(lookups.contacts[lead.referred_by_contact_id]) : null;
    const contact = clean(s.contact_name) ?? referredBy ?? referrer;
    const assistantId = s.lending_assistant_id ?? (lead?.assigned_to && lead.assigned_to !== s.broker_id ? lead.assigned_to : null);
    const pending = status !== 'settled' && (s.status === 'pending_approval' || (!!lead?.wip_status && PENDING_APPROVAL_STAGES.includes(lead.wip_status)));
    rows.push({
      id: s.id, leadId: lead ? lead.id : null, name: clean(s.client_name) ?? 'Unnamed', date: s.settlement_date, status, amount, pendingApproval: pending && amount > 0 ? amount : null,
      lender: clean(s.lender) ?? (unique(splits.map(x => x.lender)).join(' / ') || null),
      applicationType: clean(s.application_type) ?? clean(lead?.loan_purpose),
      source: sourceLabel(s.lead_source) ?? sourceLabel(lead?.source), contact,
      address: clean(s.security_address) ?? (unique(splits.map(x => x.security_address)).join(' | ') || null),
      broker: clean(lookups.people[s.broker_id]), assistant: assistantId ? clean(lookups.people[assistantId]) : null,
      hasReferrer: !!(lead?.referral_partner_id || contact),
      ticks: { pre_settlement_check_completed: !!s.pre_settlement_check_completed, discharge_completed: !!s.discharge_completed, referrer_paid: !!s.referrer_paid, commission_paid: !!s.commission_paid },
      dischargeDate: s.discharge_submitted_date, stage: lead ? clean(lookups.stageLabel?.(lead)) : null, virtual: !!s.virtual,
    });
  }
  return { rows, hidden };
}

const isRefinance = (row: Pick<WbRow, 'applicationType'>) => /refi/i.test(row.applicationType || '');
/**
 * The ticks a row is expected to have. Before settlement: the pre-settlement check, plus the discharge on a refinance.
 * Once settled: also Commission paid, and Referrer paid when the row names a referrer or contact.
 */
export function requiredTicks(row: Pick<WbRow, 'status' | 'applicationType' | 'hasReferrer'>): TickKey[] {
  const keys: TickKey[] = ['pre_settlement_check_completed'];
  if (isRefinance(row)) keys.push('discharge_completed');
  if (row.status === 'settled') { if (row.hasReferrer) keys.push('referrer_paid'); keys.push('commission_paid'); }
  return keys;
}
export const missingTicks = (row: WbRow) => requiredTicks(row).filter(key => !row.ticks[key]);

export interface WbTotals { count: number; value: number; settledCount: number; settledValue: number; toSettleCount: number; toSettleValue: number }
/** Totals over exactly the rows given, so the strip always adds up to the grid for that period. */
export function totals(rows: WbRow[]): WbTotals {
  const sum = (list: WbRow[]) => list.reduce((n, r) => n + r.amount, 0);
  const settled = rows.filter(r => r.status === 'settled'); const open = rows.filter(r => r.status !== 'settled');
  return { count: rows.length, value: sum(rows), settledCount: settled.length, settledValue: sum(settled), toSettleCount: open.length, toSettleValue: sum(open) };
}

/** A calendar quarter (Jan–Mar, Apr–Jun, Jul–Sep, Oct–Dec), named by its months and year: "Oct–Dec 2026". */
export interface Quarter { year: number; startMonth: number; from: string; to: string; label: string }
/** The calendar quarter holding a date, or the one `offset` quarters after it (1 = the upcoming quarter). */
export function quarterOf(date: string, offset = 0): Quarter {
  const { y, m } = parts(date);
  const start = addMonths(y, Math.floor((m - 1) / 3) * 3 + 1, offset * 3); const end = addMonths(start.y, start.m, 2);
  return { year: start.y, startMonth: start.m, from: isoDay(start.y, start.m, 1), to: isoDay(end.y, end.m, lastDay(end.y, end.m)), label: `${shortMonth(start.m)}–${shortMonth(end.m)} ${start.y}` };
}

/** A saved target. Only quarterly targets are used: target_month holds the quarter's first month (1, 4, 7 or 10). */
export interface WbTarget { target_period: string; target_year: number; target_month: number | null; target_amount: number | string }
export const isQuarterTarget = (t: WbTarget, q: Pick<Quarter, 'year' | 'startMonth'>) => t.target_period === 'quarterly' && t.target_year === q.year && t.target_month === q.startMonth;
/** The quarter's own target, or null when none is set. A target saved for a single month is never counted. */
export function quarterTarget(targets: WbTarget[], q: Pick<Quarter, 'year' | 'startMonth'>): number | null {
  const amount = Number(targets.find(t => isQuarterTarget(t, q))?.target_amount) || 0;
  return amount > 0 ? amount : null;
}
/** The target list with one quarter's target set (amount) or cleared (null); every other quarter is left alone. */
export const withQuarterTarget = (targets: WbTarget[], q: Pick<Quarter, 'year' | 'startMonth'>, amount: number | null): WbTarget[] =>
  [...targets.filter(t => !isQuarterTarget(t, q)), ...(amount && amount > 0 ? [{ target_period: 'quarterly', target_year: q.year, target_month: q.startMonth, target_amount: amount }] : [])];
/** A typed target as whole dollars, or null when it is blank or zero (a target is cleared, never saved as $0). */
export const parseTarget = (text: string) => { const amount = Number(text.replace(/[^0-9]/g, '')) || 0; return amount > 0 ? amount : null; };

/** Booked means the settlement is booked; Docs Returned and Estimated are both "estimated, not yet booked". */
export const isBooked = (row: Pick<WbRow, 'status'>) => row.status === 'booked';
export const isOverdue = (row: Pick<WbRow, 'status' | 'date'>, today: string) => row.status !== 'settled' && row.date < today;
/**
 * The one set of definitions every panel, target and report uses, over exactly the rows given. Settled = the loan has
 * settled. Pipeline = not yet settled, split into Booked and Estimated. Settled + pipeline = the total, by count and value.
 */
export interface Split { settledCount: number; settledValue: number; bookedCount: number; bookedValue: number; estimatedCount: number; estimatedValue: number; pipelineCount: number; pipelineValue: number; count: number; value: number }
export function split(rows: WbRow[]): Split {
  const sum = (list: WbRow[]) => list.reduce((n, r) => n + r.amount, 0);
  const settled = rows.filter(r => r.status === 'settled'); const open = rows.filter(r => r.status !== 'settled');
  const booked = open.filter(isBooked); const estimated = open.filter(r => !isBooked(r));
  return { settledCount: settled.length, settledValue: sum(settled), bookedCount: booked.length, bookedValue: sum(booked), estimatedCount: estimated.length, estimatedValue: sum(estimated), pipelineCount: open.length, pipelineValue: sum(open), count: rows.length, value: sum(rows) };
}
const addSplits = (list: Split[]): Split => list.reduce((a, b) => Object.fromEntries(Object.keys(a).map(k => [k, a[k as keyof Split] + b[k as keyof Split]])) as unknown as Split, split([]));

/** A total against a target. With no target there is no percentage, remaining or over figure. The percentage is rounded down below target, so it reads 100% only once the target is actually reached. */
export interface Against { target: number | null; pct: number | null; settledPct: number | null; remaining: number | null; over: number | null }
export function against(s: Pick<Split, 'value' | 'settledValue'>, target: number | null): Against {
  const pctOf = (value: number) => target === null ? null : value >= target ? Math.round((value / target) * 100) : Math.floor((value / target) * 100);
  return { target, pct: pctOf(s.value), settledPct: pctOf(s.settledValue), remaining: target === null ? null : Math.max(0, target - s.value), over: target === null ? null : Math.max(0, s.value - target) };
}
export interface QuarterProgress extends Split, Against { quarter: Quarter }
/** One quarter against its target: settled, booked and estimated by the date each loan falls on, and the total against the target. */
export function quarterProgress(rows: WbRow[], quarter: Quarter, target: number | null): QuarterProgress {
  const s = split(rows.filter(r => inPeriod(r.date, quarter)));
  return { quarter, ...s, ...against(s, target) };
}
/** The four quarters of a financial year, in order: Jul–Sep, Oct–Dec, Jan–Mar, Apr–Jun. */
export const fyQuarters = (endYear: number): Quarter[] => [0, 1, 2, 3].map(i => quarterOf(isoDay(endYear - 1, 7, 1), i));
export interface YearProgress extends Split, Against { label: string; targetsSet: number }
/** The year row: the four quarters added up. The year target is the sum of the quarter targets that are set (none set = no target). */
export function yearProgress(endYear: number, quarters: QuarterProgress[]): YearProgress {
  const s = addSplits(quarters); const set = quarters.filter(q => q.target !== null);
  return { label: fyLabel(endYear), targetsSet: set.length, ...s, ...against(s, set.length ? set.reduce((n, q) => n + q.target!, 0) : null) };
}
/** The target a period is measured against: a quarter's own target, the sum of the set quarter targets for a financial year, and none for a single month. */
export function targetFor(targets: WbTarget[], period: Period): { target: number | null; note: string } {
  if (period.mode === 'month') return { target: null, note: 'Targets are quarterly, so a single month has no target.' };
  if (period.mode === 'quarter') { const q = quarterOf(period.from); const target = quarterTarget(targets, q); return { target, note: target === null ? `No target is set for ${q.label}.` : `The ${q.label} target.` }; }
  const set = fyQuarters(fyEndYear(period.from)).map(q => quarterTarget(targets, q)).filter((t): t is number => t !== null);
  return { target: set.length ? set.reduce((n, t) => n + t, 0) : null, note: set.length ? `The sum of the ${set.length} quarterly ${set.length === 1 ? 'target' : 'targets'} set for this year (${set.length} of 4 quarters).` : 'No quarterly target is set for this year.' };
}

export interface Performance extends Split { avgLoan: number; purchasePct: number; refinancePct: number; topLender: string | null; topSource: string | null; previousLabel: string; previousSettledValue: number; growth: number | null; settledRows: WbRow[] }
/** The Performance figures for one period, on the same definitions as the Whiteboard: settled and pipeline by the date each loan falls on. */
export function performance(rows: WbRow[], period: Period): Performance {
  const inside = rows.filter(r => inPeriod(r.date, period)); const s = split(inside);
  const settledRows = sortRows(inside.filter(r => r.status === 'settled'), 'date_asc');
  const previous = periodFor(period.mode, shiftPeriod(period.mode, period.from, -1));
  const previousSettledValue = split(rows.filter(r => inPeriod(r.date, previous))).settledValue;
  const top = (pick: (r: WbRow) => string | null) => { const map = new Map<string, number>(); for (const r of settledRows) { const k = pick(r); if (k) map.set(k, (map.get(k) || 0) + 1); } return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null; };
  const purchase = settledRows.filter(r => /purch/i.test(r.applicationType || '') && !/refi/i.test(r.applicationType || '')).length;
  const refinance = settledRows.filter(r => /refi/i.test(r.applicationType || '') && !/purch/i.test(r.applicationType || '')).length;
  const purchasePct = purchase + refinance ? Math.round((purchase / (purchase + refinance)) * 100) : 0;
  return {
    ...s, settledRows, avgLoan: s.settledCount ? s.settledValue / s.settledCount : 0, purchasePct, refinancePct: purchase + refinance ? 100 - purchasePct : 0,
    topLender: top(r => r.lender), topSource: top(r => r.source), previousLabel: previous.label, previousSettledValue,
    growth: previousSettledValue > 0 ? ((s.settledValue - previousSettledValue) / previousSettledValue) * 100 : null,
  };
}

export interface Attention { row: WbRow; overdue: boolean; missing: TickKey[] }
/**
 * Not-yet-settled rows due today or in the next seven days with a pre-settlement tick missing, and every overdue row
 * that is still not marked settled (whatever its ticks), soonest first.
 */
export function needsAttention(rows: WbRow[], today: string): Attention[] {
  const horizon = addDays(today, 7);
  return rows.filter(r => r.status !== 'settled' && r.date <= horizon)
    .map(row => ({ row, overdue: row.date < today, missing: missingTicks(row) }))
    .filter(item => item.overdue || item.missing.length > 0)
    .sort((a, b) => a.row.date.localeCompare(b.row.date) || a.row.name.localeCompare(b.row.name));
}

export type WbFilter = 'all' | 'booked' | 'settled' | 'missing';
export type WbSort = 'date_asc' | 'date_desc' | 'amount_desc' | 'amount_asc';
export const FILTERS: { key: WbFilter; label: string }[] = [{ key: 'all', label: 'All' }, { key: 'booked', label: 'Booked' }, { key: 'settled', label: 'Settled' }, { key: 'missing', label: 'Missing ticks' }];
/** Booked means not yet settled (Docs Returned included), so Booked + Settled always equals All. */
export const matchesFilter = (row: WbRow, filter: WbFilter) => filter === 'all' || (filter === 'settled' ? row.status === 'settled' : filter === 'booked' ? row.status !== 'settled' : missingTicks(row).length > 0);
export const matchesSearch = (row: WbRow, search: string) => { const q = search.trim().toLowerCase(); return !q || [row.name, row.lender, row.address].some(v => (v || '').toLowerCase().includes(q)); };
export function sortRows(rows: WbRow[], sort: WbSort) {
  const by = sort.startsWith('date') ? (a: WbRow, b: WbRow) => a.date.localeCompare(b.date) : (a: WbRow, b: WbRow) => a.amount - b.amount;
  const dir = sort.endsWith('desc') ? -1 : 1;
  return [...rows].sort((a, b) => dir * by(a, b) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}
export const applyView = (rows: WbRow[], view: { search: string; filter: WbFilter; sort: WbSort }) => sortRows(rows.filter(r => matchesFilter(r, view.filter) && matchesSearch(r, view.search)), view.sort);

/** The upcoming quarter's pipeline: every not-yet-settled loan in it, with figures taken from exactly those loans. */
export interface Coming extends Split { label: string; from: string; to: string; rows: WbRow[] }
/** Every not-yet-settled loan (booked or estimated) dated in the calendar quarter after today's, soonest first. */
export function upcomingQuarter(rows: WbRow[], today: string): Coming {
  const q = quarterOf(today, 1);
  const list = sortRows(rows.filter(r => r.status !== 'settled' && inPeriod(r.date, q)), 'date_asc');
  return { label: q.label, from: q.from, to: q.to, rows: list, ...split(list) };
}
/**
 * Today's calendar month in three lists: what is still to settle (booked or estimated, an earlier date not yet settled
 * included as overdue), what has settled, and the full month in date order. Settled + remaining is always the month total.
 */
export interface MonthView extends Split { label: string; from: string; to: string; remaining: WbRow[]; settled: WbRow[]; all: WbRow[]; overdueCount: number }
export function monthView(rows: WbRow[], today: string): MonthView {
  const month = periodFor('month', today);
  const all = sortRows(rows.filter(r => inPeriod(r.date, month)), 'date_asc');
  const remaining = all.filter(r => r.status !== 'settled');
  return { label: month.label, from: month.from, to: month.to, all, remaining, settled: all.filter(r => r.status === 'settled'), overdueCount: remaining.filter(r => isOverdue(r, today)).length, ...split(all) };
}
/** Count and value per lead source, biggest value first; the same source typed in a different case is one line. */
export function sourceBreakdown(rows: WbRow[]) {
  const map = new Map<string, { source: string; count: number; value: number }>();
  for (const row of rows) {
    const label = row.source ?? 'No source recorded'; const key = label.toLowerCase();
    const entry = map.get(key) ?? { source: label, count: 0, value: 0 };
    entry.count += 1; entry.value += row.amount; map.set(key, entry);
  }
  return [...map.values()].sort((a, b) => b.value - a.value || b.count - a.count || a.source.localeCompare(b.source));
}

export const money = (value: number) => `${value < 0 ? '-' : ''}$${Math.round(Math.abs(value)).toLocaleString('en-AU')}`;
export const shortDate = (date: string | null) => { if (!date) return '—'; const { y, m, d } = parts(date); return `${pad(d)}/${pad(m)}/${y}`; };

/** The columns of Damian's Whiteboard sheet, in its order. */
export const WHITEBOARD_COLUMNS = ['Month', 'Broker', 'Lending Assistant', 'Name', 'Settlement Date', 'Status', 'Loan Amount', 'Pending Approval', 'Pre-Settlement Check Completed', 'Lender', 'Application Type', 'Lead Source', 'Contact', 'Discharge Complete & Date Submitted to OFI', 'Security Address', 'Referrer Paid', 'Commission Paid'];
const yes = (value: boolean) => value ? 'Yes' : 'No';
/** A cell is quoted, and one that a spreadsheet would run as a formula is made plain text. */
const cell = (value: string | number | null) => { const text = value === null ? '' : String(value); return `"${(/^[=+\-@]/.test(text) && typeof value !== 'number' ? `'${text}` : text).replace(/"/g, '""')}"`; };
export function toCsv(rows: WbRow[]) {
  const lines = rows.map(r => [
    monthLabel(r.date), r.broker, r.assistant, r.name, shortDate(r.date), STATUS_LABEL[r.status], Math.round(r.amount), r.pendingApproval === null ? null : Math.round(r.pendingApproval),
    yes(r.ticks.pre_settlement_check_completed), r.lender, r.applicationType, r.source, r.contact,
    r.ticks.discharge_completed ? `Yes${r.dischargeDate ? ` - ${shortDate(r.dischargeDate)}` : ''}` : 'No', r.address, yes(r.ticks.referrer_paid), yes(r.ticks.commission_paid),
  ].map(cell).join(','));
  return [WHITEBOARD_COLUMNS.map(cell).join(','), ...lines].join('\r\n');
}

/** What can be corrected on a hand-entered settlement (one with no deal behind it). A settlement that has a deal is never edited here. */
export const MANUAL_STATUSES: { value: string; label: string }[] = [{ value: 'booked', label: 'Booked' }, { value: 'pending_approval', label: 'Booked — pending approval' }, { value: 'docs_returned', label: 'Docs Returned' }, { value: 'settled', label: 'Settled' }];
export interface ManualForm { client_name: string; settlement_date: string; loan_amount: string; status: string; lender: string; application_type: string; lead_source: string; contact_name: string; security_address: string }
export type ManualPatch = { client_name: string; settlement_date: string; loan_amount: number; status: string; lender: string | null; application_type: string | null; lead_source: string | null; contact_name: string | null; security_address: string | null };
export const MANUAL_COLUMNS = ['client_name', 'settlement_date', 'loan_amount', 'status', 'lender', 'application_type', 'lead_source', 'contact_name', 'security_address'] as const;
export const manualForm = (s: WbSettlement): ManualForm => ({
  client_name: s.client_name || '', settlement_date: s.settlement_date || '', loan_amount: Number(s.loan_amount) ? Math.round(Number(s.loan_amount)).toLocaleString('en-AU') : '',
  status: MANUAL_STATUSES.some(o => o.value === s.status) ? s.status : 'booked', lender: s.lender || '', application_type: s.application_type || '', lead_source: s.lead_source || '', contact_name: s.contact_name || '', security_address: s.security_address || '',
});
/** The checked values to save, or what is wrong with the form. Blank optional boxes are saved as empty, never as made-up text. */
export function manualPatch(form: ManualForm): { patch: ManualPatch } | { error: string } {
  const name = form.client_name.trim();
  if (!name) return { error: 'Enter the client name.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.settlement_date) || Number.isNaN(Date.parse(form.settlement_date))) return { error: 'Choose the settlement date.' };
  if (!MANUAL_STATUSES.some(o => o.value === form.status)) return { error: 'Choose a status.' };
  return { patch: { client_name: name, settlement_date: form.settlement_date, loan_amount: Number(form.loan_amount.replace(/[^0-9]/g, '')) || 0, status: form.status, lender: clean(form.lender), application_type: clean(form.application_type), lead_source: clean(form.lead_source), contact_name: clean(form.contact_name), security_address: clean(form.security_address) } };
}

/** "Damian's settlements" from the broker's name; a name ending in s takes just the apostrophe. */
export const viewTitle = (brokerName: string | null | undefined) => { const first = (brokerName || '').trim().split(/\s+/)[0]; return first ? `${first}${/s$/i.test(first) ? '’' : '’s'} settlements` : 'Settlements'; };

/** Made-up settlements for sample mode, spread around today so every panel has something in it. Never saved. */
export const SAMPLE_BROKER_ID = 'preview-user-id';
export function sampleWhiteboard(today: string) {
  const base = { broker_id: SAMPLE_BROKER_ID, lending_assistant_id: null, contact_name: null, discharge_submitted_date: null, discharge_completed: false, referrer_paid: false, commission_paid: false, pre_settlement_check_completed: false };
  const row = (n: number, name: string, days: number, status: string, amount: number, lender: string, type: string, source: string, address: string, patch: Partial<WbSettlement> = {}): WbSettlement =>
    ({ ...base, id: `sample-settlement-${n}`, lead_id: null, client_name: `${name} (Sample)`, settlement_date: addDays(today, days), status, loan_amount: amount, lender, application_type: type, lead_source: source, security_address: address, ...patch });
  const nextQuarter = quarterOf(today, 1); const thisQuarter = quarterOf(today);
  const settlements: WbSettlement[] = [
    row(1, 'Rosa Settled', 0, 'settled', 930_000, 'CBA', 'Purchase', 'client_referral', '12 Sample St, Glenroy VIC 3046', { lead_id: 'sample-lead-st-7', settlement_date: addDays(periodFor('month', today).from, 1), pre_settlement_check_completed: true, commission_paid: true }),
    row(2, 'Sam Settled', -40, 'settled', 415_000, 'Macquarie', 'Refinance', 'Existing Client', '4 Demo Ave, Essendon VIC 3040', { lead_id: 'sample-lead-st-8', pre_settlement_check_completed: true, discharge_completed: true, discharge_submitted_date: addDays(today, -50) }),
    row(3, 'Tara Thisweek', 3, 'booked', 720_000, 'ANZ', 'Refinance', 'google', '9 Trial Rd, Coburg VIC 3058'),
    row(4, 'Uri Tomorrow', 1, 'booked', 560_000, 'NAB', 'Purchase', 'Sample Realty', '31 Example Cres, Pascoe Vale VIC 3044', { contact_name: 'Riley Agent (Sample)', pre_settlement_check_completed: true }),
    row(5, 'Vera Overdue', -2, 'docs_returned', 640_000, 'Westpac', 'Purchase', 'instagram', '7 Mock Ct, Brunswick VIC 3056'),
    row(6, 'Wes Later', 12, 'booked', 880_000, 'ING', 'Purchase & Refinance', 'client_referral', '55 Pilot Pde, Preston VIC 3072', { lead_id: 'sample-lead-st-3' }),
    row(7, 'Xena Nextquarter', 0, 'booked', 1_050_000, 'CBA', 'Purchase', 'Sample Realty', '2 Draft Ln, Moonee Ponds VIC 3039', { settlement_date: addDays(nextQuarter.from, 8), contact_name: 'Riley Agent (Sample)' }),
    row(8, 'Yusuf Nextquarter', 0, 'pending_approval', 495_000, 'Bankwest', 'Refinance', 'Existing Client', '18 Test Tce, Reservoir VIC 3073', { settlement_date: addDays(nextQuarter.from, 40), lead_id: 'sample-lead-st-4' }),
    row(9, 'Zoe Lastquarter', -95, 'settled', 610_000, 'Suncorp', 'Top Up', 'google', '40 Sample Blvd, Thornbury VIC 3071', { pre_settlement_check_completed: true, commission_paid: true }),
    { ...row(10, 'Other Broker', 2, 'booked', 300_000, 'CBA', 'Purchase', 'google', '1 Elsewhere St'), broker_id: 'sample-other-broker' },
  ];
  const STAGES: Record<string, string> = { 'sample-lead-st-3': 'lodged', 'sample-lead-st-4': 'conditional_approval', 'sample-lead-st-7': 'settled', 'sample-lead-st-8': 'settled' };
  const LABELS: Record<string, string> = { lodged: 'Lodged', conditional_approval: 'Conditional Approval', pending_settlement: 'Pending Settlement', settled: 'Settled' };
  const leads: Record<string, WbLead> = Object.fromEntries(Object.entries(STAGES).map(([id, stage]) => [id, { id, status: 'in_progress', wip_status: stage, source: 'client_referral', loan_purpose: stage === 'settled' ? 'Purchase — owner occupied' : null, assigned_to: 'sample-assistant', referral_partner_id: null, referred_by_contact_id: null, settled_date: null }]));
  return { settlements, lookups: { leads, splits: [], stageLabel: (lead: WbLead) => LABELS[lead.wip_status || ''] ?? null, stages: Object.entries(LABELS).map(([name, label]) => ({ name, label })), lostStatus: 'lost', people: { [SAMPLE_BROKER_ID]: 'Damian Medici', 'sample-assistant': 'Casey Assistant (Sample)' }, contacts: {} } as WbLookups, targets: withQuarterTarget([], thisQuarter, 6_000_000) };
}

/** A settled date is a real calendar date that is not after today. */
export const settledDateProblem = (date: string, today: string) => !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) ? 'Choose the date the loan settled.' : date > today ? 'A settled date cannot be in the future. For a loan that has not settled yet, change its projected date instead.' : null;
/**
 * What Settlements shows once a deal has been marked settled: the deal reads Settled with its settled date and its row
 * takes that date, so every total, month and quarter moves with it. A deal that had no settlement row yet keeps its one row.
 */
export function withSettled<T extends { settlements: WbSettlement[]; lookups: WbLookups }>(data: T, leadId: string, date: string): T {
  const lead = data.lookups.leads[leadId];
  return {
    ...data,
    settlements: data.settlements.map(s => s.lead_id === leadId ? { ...s, virtual: false, status: 'settled', settlement_date: date } : s),
    lookups: { ...data.lookups, leads: lead ? { ...data.lookups.leads, [leadId]: { ...lead, wip_status: 'settled', settled_date: date } } : data.lookups.leads },
  };
}

/** A loan amount is a whole-dollar figure above $0. */
export const amountProblem = (amount: number) => !Number.isFinite(amount) || amount <= 0 ? 'Enter a loan amount above $0.' : amount > 1_000_000_000 ? 'That amount is too large — check the figure.' : null;
/** A change to a deal made from the Settlements side panel. Each is one save to the deal itself. */
export type DealChange =
  | { kind: 'stage'; stage: string; label: string }
  | { kind: 'settledDate'; date: string; today: string }
  | { kind: 'amount'; amount: number }
  | { kind: 'lost' }
  | { kind: 'reopen'; stage: string; label: string };
/** Why a change is not allowed, or null. Stage and dates stay consistent: Settled always goes through its date step, and only a settled deal is reopened. */
export function dealChangeProblem(row: Pick<WbRow, 'status' | 'leadId'>, change: DealChange): string | null {
  const settled = row.status === 'settled';
  if (!row.leadId) return 'This settlement has no deal behind it.';
  if (change.kind === 'stage') return settled ? 'This loan is settled. Taking it out of Settled is confirmed first.' : change.stage === 'settled' ? 'Settled needs a settled date — use Mark settled.' : null;
  if (change.kind === 'settledDate') return !settled ? 'This loan has not settled — use Mark settled.' : settledDateProblem(change.date, change.today);
  if (change.kind === 'amount') return amountProblem(change.amount);
  if (change.kind === 'lost') return settled ? 'A settled loan is not marked Lost. Take it out of Settled first.' : null;
  return !settled ? 'This loan is not settled, so there is nothing to reopen.' : change.stage === 'settled' ? 'Choose the stage to move this deal back to.' : null;
}
/** What Settlements shows once a change to a deal has saved, so every row, total, month and quarter agrees at once. */
export function applyDealChange<T extends { settlements: WbSettlement[]; lookups: WbLookups }>(data: T, leadId: string, change: DealChange): T {
  const current = data.lookups.leads[leadId];
  const patch = (lead: Partial<WbLead>, row: Partial<WbSettlement>): T => ({
    ...data, settlements: data.settlements.map(s => s.lead_id === leadId ? { ...s, ...row } : s),
    lookups: { ...data.lookups, leads: current ? { ...data.lookups.leads, [leadId]: { ...current, ...lead } } : data.lookups.leads },
  });
  if (change.kind === 'stage') return patch({ wip_status: change.stage }, {});
  if (change.kind === 'settledDate') return patch({ settled_date: change.date }, { settlement_date: change.date });
  if (change.kind === 'amount') return patch({}, { loan_amount: change.amount });
  if (change.kind === 'lost') return patch({ status: data.lookups.lostStatus || 'lost', wip_status: null }, {});
  return patch({ wip_status: change.stage, settled_date: null }, { status: 'booked' });
}
