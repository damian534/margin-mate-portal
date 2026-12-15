/**
 * The Settlements Whiteboard, as pure rules: which settlements belong to a brokerage, the period they fall in, their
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

export type WbStatus = 'settled' | 'docs_returned' | 'booked';
export const STATUS_LABEL: Record<WbStatus, string> = { settled: 'Settled', docs_returned: 'Docs Returned', booked: 'Booked' };

export interface WbSettlement {
  id: string; broker_id: string; lead_id: string | null; client_name: string; settlement_date: string; status: string; loan_amount: number | string | null;
  lender: string | null; application_type: string | null; lead_source: string | null; security_address: string | null; contact_name: string | null; lending_assistant_id: string | null;
  pre_settlement_check_completed: boolean | null; discharge_completed: boolean | null; discharge_submitted_date: string | null; referrer_paid: boolean | null; commission_paid: boolean | null;
}
export interface WbLead { id: string; status: string | null; wip_status: string | null; source: string | null; loan_purpose: string | null; assigned_to: string | null; referral_partner_id: string | null; referred_by_contact_id: string | null; settled_date: string | null }
export interface WbSplit { lead_id: string; lender: string | null; security_address: string | null }
export interface WbLookups { leads: Record<string, WbLead>; splits: WbSplit[]; people: Record<string, string>; contacts: Record<string, string>; shelved?: (lead: WbLead) => 'lost' | 'parked' | null }
export interface WbRow {
  id: string; leadId: string | null; name: string; date: string; status: WbStatus; amount: number; pendingApproval: number | null;
  lender: string | null; applicationType: string | null; source: string | null; contact: string | null; address: string | null; broker: string | null; assistant: string | null;
  hasReferrer: boolean; ticks: Record<TickKey, boolean>; dischargeDate: string | null;
}

/** Deal stages that mean the loan is lodged but not yet formally approved: the loan amount shows under Pending Approval. */
export const PENDING_APPROVAL_STAGES = ['new_application', 'app_sent_signing', 'lodged', 'mir_issued', 'mir_resolved', 'aip_not_lodged', 'conditional_approval'];
/**
 * The status chip. A settled deal (Settled stage or a settled date) or a settlement marked settled reads Settled; a deal
 * in the "Loan Docs Returned to Lender" stage, or a hand-entered settlement marked docs returned, reads Docs Returned;
 * anything else with a date is Booked.
 */
export function statusFor(settlement: Pick<WbSettlement, 'status'>, lead?: Pick<WbLead, 'wip_status' | 'settled_date'> | null): WbStatus {
  if (settlement.status === 'settled' || lead?.wip_status === 'settled' || lead?.settled_date) return 'settled';
  if (lead ? lead.wip_status === 'loan_docs_returned' : settlement.status === 'docs_returned') return 'docs_returned';
  return 'booked';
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
  for (const s of settlements) {
    if (!brokerId || s.broker_id !== brokerId) continue;
    const lead = s.lead_id ? lookups.leads[s.lead_id] ?? null : null;
    const status = statusFor(s, lead);
    const shelf = lead && status !== 'settled' ? (lookups.shelved ?? defaultShelved)(lead) : null;
    if (shelf) { hidden[shelf] += 1; continue; }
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
      dischargeDate: s.discharge_submitted_date,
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

export interface QuarterProgress {
  quarter: Quarter; settledCount: number; settledValue: number; bookedCount: number; bookedValue: number; pipelineCount: number; pipelineValue: number;
  /** null when no target is set: then there is no percentage, remaining or over figure either. */
  target: number | null; pct: number | null; settledPct: number | null; remaining: number | null; over: number | null;
}
/**
 * One quarter against its target. Settled + booked (everything not yet settled) is the pipeline, by count and by value.
 * The percentage is rounded down below target, so it reads 100% only once the target is actually reached.
 */
export function quarterProgress(rows: WbRow[], quarter: Quarter, target: number | null): QuarterProgress {
  const t = totals(rows.filter(r => inPeriod(r.date, quarter)));
  const pctOf = (value: number) => target === null ? null : value >= target ? Math.round((value / target) * 100) : Math.floor((value / target) * 100);
  return {
    quarter, settledCount: t.settledCount, settledValue: t.settledValue, bookedCount: t.toSettleCount, bookedValue: t.toSettleValue, pipelineCount: t.count, pipelineValue: t.value,
    target, pct: pctOf(t.value), settledPct: pctOf(t.settledValue), remaining: target === null ? null : Math.max(0, target - t.value), over: target === null ? null : Math.max(0, t.value - target),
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

export interface Coming { label: string; from: string; to: string; rows: WbRow[]; count: number; value: number }
/** A panel's loans with a count and value taken from exactly those loans, so the figures always equal the list. */
const coming = (rows: WbRow[], label: string, from: string, to: string): Coming => {
  const list = sortRows(rows.filter(r => r.status !== 'settled' && r.date >= from && r.date <= to), 'date_asc');
  return { label, from, to, rows: list, count: list.length, value: list.reduce((n, r) => n + r.amount, 0) };
};
/** Not-yet-settled settlements dated today or later in today's calendar month, soonest first. */
export function comingUpMonth(rows: WbRow[], today: string): Coming { const month = periodFor('month', today); return coming(rows, month.label, today, month.to); }
/** Not-yet-settled settlements in the calendar quarter after today's, soonest first. */
export function upcomingQuarter(rows: WbRow[], today: string): Coming { const q = quarterOf(today, 1); return coming(rows, q.label, q.from, q.to); }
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
    row(6, 'Wes Later', 12, 'booked', 880_000, 'ING', 'Purchase & Refinance', 'client_referral', '55 Pilot Pde, Preston VIC 3072'),
    row(7, 'Xena Nextquarter', 0, 'booked', 1_050_000, 'CBA', 'Purchase', 'Sample Realty', '2 Draft Ln, Moonee Ponds VIC 3039', { settlement_date: addDays(nextQuarter.from, 8), contact_name: 'Riley Agent (Sample)' }),
    row(8, 'Yusuf Nextquarter', 0, 'pending_approval', 495_000, 'Bankwest', 'Refinance', 'Existing Client', '18 Test Tce, Reservoir VIC 3073', { settlement_date: addDays(nextQuarter.from, 40) }),
    row(9, 'Zoe Lastquarter', -95, 'settled', 610_000, 'Suncorp', 'Top Up', 'google', '40 Sample Blvd, Thornbury VIC 3071', { pre_settlement_check_completed: true, commission_paid: true }),
    { ...row(10, 'Other Broker', 2, 'booked', 300_000, 'CBA', 'Purchase', 'google', '1 Elsewhere St'), broker_id: 'sample-other-broker' },
  ];
  const leads: Record<string, WbLead> = Object.fromEntries(['sample-lead-st-7', 'sample-lead-st-8'].map(id => [id, { id, status: 'in_progress', wip_status: 'settled', source: 'client_referral', loan_purpose: 'Purchase — owner occupied', assigned_to: 'sample-assistant', referral_partner_id: null, referred_by_contact_id: null, settled_date: null }]));
  return { settlements, lookups: { leads, splits: [], people: { [SAMPLE_BROKER_ID]: 'Damian Medici', 'sample-assistant': 'Casey Assistant (Sample)' }, contacts: {} } as WbLookups, targets: withQuarterTarget([], thisQuarter, 6_000_000) };
}
