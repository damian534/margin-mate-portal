/**
 * The Reports tab, as pure rules. Lead figures keep the definitions the report already used (src/lib/businessMetrics.ts):
 * a new lead counts on the day it was created, options presented on the day the proposal was sent, a lodgement on its
 * recorded lodged date at the deal's loan amount. Settlement figures are never worked out here: they come from the
 * Settlements rules in whiteboard.ts over the same rows, so Reports and Settlements cannot disagree.
 */
import { activityFunnel, type MetricsLead } from '@/lib/businessMetrics';
import { fyQuarters, inPeriod, periodFor, shiftPeriod, split, type Period, type Quarter, type WbRow } from '@/lib/whiteboard';

export interface ReportLead extends MetricsLead { first_name?: string | null; last_name?: string | null; opportunity_name?: string | null; broker_id?: string | null }

/** A period's first and last instant in the browser's own time, which is how the existing lead reports compare dates. */
export const periodRange = (p: Pick<Period, 'from' | 'to' | 'label'>) => ({ from: new Date(`${p.from}T00:00:00`), to: new Date(`${p.to}T23:59:59.999`), label: p.label });

export interface Activity { leads: number; leadVolume: number; presented: number; lodged: number; lodgedVolume: number }
/** What happened in a period: leads that came in, options presented, and deals lodged (by lodged date, at the deal's loan amount). */
export function activity(leads: MetricsLead[], period: Pick<Period, 'from' | 'to' | 'label'>): Activity {
  const { from, to } = periodRange(period);
  const f = activityFunnel(leads, new Map(), from, to);
  return { leads: f.leads, leadVolume: f.leadVolume, presented: f.presented, lodged: f.lodged, lodgedVolume: f.lodgedVolume };
}
const inRange = (value: string | null | undefined, period: Pick<Period, 'from' | 'to' | 'label'>) => { if (!value) return false; const { from, to } = periodRange(period); const at = new Date(value.length === 10 ? `${value}T00:00:00` : value); return at >= from && at <= to; };
/** The deals behind a figure, for the "see these leads" list. */
export const leadsBehind = <T extends MetricsLead>(leads: T[], kind: 'leads' | 'presented' | 'lodged', period: Pick<Period, 'from' | 'to' | 'label'>) =>
  leads.filter(l => inRange(kind === 'leads' ? l.created_at : kind === 'presented' ? l.proposal_sent_date : l.lodged_date, period));

/** The period before this one, of the same length (the month, quarter or financial year before). */
export const previousPeriod = (period: Period) => periodFor(period.mode, shiftPeriod(period.mode, period.from, -1));
/** Change against the period before, as a whole percentage; null when there was nothing to compare with. */
export const change = (now: number, before: number) => (before > 0 ? Math.round(((now - before) / before) * 100) : null);

export interface LenderRow { lender: string; count: number; volume: number; share: number }
export const NO_LENDER = 'No lender recorded';
/** Deals lodged in the period by lender (the deal's first loan split), largest value first. */
export function lenderBreakdown(leads: MetricsLead[], lenderOf: Record<string, string | null | undefined>, period: Pick<Period, 'from' | 'to' | 'label'>): LenderRow[] {
  const map = new Map<string, LenderRow>(); let total = 0;
  for (const l of leadsBehind(leads, 'lodged', period)) {
    const lender = (lenderOf[l.id] || '').trim() || NO_LENDER; const row = map.get(lender) || { lender, count: 0, volume: 0, share: 0 };
    row.count++; row.volume += Number(l.loan_amount) || 0; total++; map.set(lender, row);
  }
  return [...map.values()].map(r => ({ ...r, share: total ? Math.round((r.count / total) * 100) : 0 })).sort((a, b) => b.volume - a.volume || b.count - a.count || a.lender.localeCompare(b.lender));
}

export interface TrendMonth { key: string; label: string; leads: number; lodged: number; lodgedValue: number; settled: number; settledValue: number; pipelineValue: number; selected: boolean }
/** The twelve months of the financial year holding the period, each with its leads, lodgements and settlements. */
export function fyTrend(leads: MetricsLead[], rows: WbRow[], period: Period): TrendMonth[] {
  return periodFor('fy', period.from).months.map(({ year, month }) => {
    const p = periodFor('month', `${year}-${String(month).padStart(2, '0')}-01`); const a = activity(leads, p); const s = split(rows.filter(r => inPeriod(r.date, p)));
    return { key: p.from.slice(0, 7), label: p.label.slice(0, 3), leads: a.leads, lodged: a.lodged, lodgedValue: a.lodgedVolume, settled: s.settledCount, settledValue: s.settledValue, pipelineValue: s.pipelineValue, selected: p.from >= period.from && p.to <= period.to };
  });
}

/** Lead and lodgement targets, one per brokerage, quarter and measure. Settlement targets are NOT here: they stay in Settlements' own quarterly targets. */
export type TargetMetric = 'leads' | 'lodgements' | 'lodgement_value';
export const TARGET_METRICS: { key: TargetMetric; label: string; unit: 'count' | 'money'; noun: string }[] = [
  { key: 'leads', label: 'New leads', unit: 'count', noun: 'leads' },
  { key: 'lodgements', label: 'Lodgements', unit: 'count', noun: 'lodgements' },
  { key: 'lodgement_value', label: 'Lodgements ($)', unit: 'money', noun: 'lodged' },
];
export interface ReportTarget { metric: string; target_year: number; target_month: number; target_amount: number | string }
const sameTarget = (t: ReportTarget, metric: TargetMetric, q: Pick<Quarter, 'year' | 'startMonth'>) => t.metric === metric && t.target_year === q.year && t.target_month === q.startMonth;
/** A quarter's target for one measure, or null when none is set (a target is never $0 or 0). */
export function reportTarget(targets: ReportTarget[], metric: TargetMetric, q: Pick<Quarter, 'year' | 'startMonth'>): number | null {
  const amount = Number(targets.find(t => sameTarget(t, metric, q))?.target_amount) || 0;
  return amount > 0 ? amount : null;
}
export const withReportTarget = (targets: ReportTarget[], metric: TargetMetric, q: Pick<Quarter, 'year' | 'startMonth'>, amount: number | null): ReportTarget[] =>
  [...targets.filter(t => !sameTarget(t, metric, q)), ...(amount && amount > 0 ? [{ metric, target_year: q.year, target_month: q.startMonth, target_amount: amount }] : [])];
/** What actually happened in a quarter for a lead or lodgement measure. */
export function quarterActual(leads: MetricsLead[], metric: TargetMetric, q: Quarter): number {
  const a = activity(leads, q);
  return metric === 'leads' ? a.leads : metric === 'lodgements' ? a.lodged : a.lodgedVolume;
}

export type PaceState = 'none' | 'upcoming' | 'ahead' | 'behind' | 'met' | 'missed';
export interface Pace { target: number | null; actual: number; pct: number | null; remaining: number | null; over: number | null; elapsedPct: number; expected: number | null; gap: number | null; state: PaceState }
const dayNumber = (date: string) => Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) / 86_400_000;
/** The share of a quarter that has passed by the end of today: 0 before it starts, 1 once it is over. */
export function elapsed(q: Pick<Quarter, 'from' | 'to'>, today: string) {
  if (today < q.from) return 0;
  if (today >= q.to) return 1;
  return (dayNumber(today) - dayNumber(q.from) + 1) / (dayNumber(q.to) - dayNumber(q.from) + 1);
}
/**
 * Progress against a quarterly target, and the pace: by today a quarter should have reached target × the share of its
 * days gone. At or above that is ahead, below it behind; a finished quarter is met or missed; one not started is upcoming.
 * With no target there is no percentage, remaining figure or pace at all.
 */
export function pace(actual: number, target: number | null, q: Pick<Quarter, 'from' | 'to'>, today: string): Pace {
  const share = elapsed(q, today); const elapsedPct = Math.round(share * 100);
  if (target === null || !(target > 0)) return { target: null, actual, pct: null, remaining: null, over: null, elapsedPct, expected: null, gap: null, state: 'none' };
  const expected = target * share;
  const pct = actual >= target ? Math.round((actual / target) * 100) : Math.floor((actual / target) * 100);
  const state: PaceState = share === 0 ? 'upcoming' : share === 1 ? (actual >= target ? 'met' : 'missed') : actual >= expected ? 'ahead' : 'behind';
  return { target, actual, pct, remaining: Math.max(0, target - actual), over: Math.max(0, actual - target), elapsedPct, expected, gap: actual - expected, state };
}
/** The four quarters of the financial year a period falls in. */
export const quartersOf = (period: Period) => fyQuarters(Number(periodFor('fy', period.from).to.slice(0, 4)));
