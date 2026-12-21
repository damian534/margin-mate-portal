// Pure rules for the Commissions / Portfolio screens. No database access here, so they stay testable.
// Every figure arrives from the server already limited to the books the signed-in person may see.

export interface CommissionMonth {
  month: string; partial: boolean; partial_note: string | null;
  fum: number; loans: number; trail: number; upfront: number; clawbacks: number; clawback_count: number;
  referrer: number; net: number; trail_excluded: number; has_prior: boolean; new_loans: number; dropped_loans: number;
}
export interface CommissionDashboard { is_admin: boolean; books: string[]; months: CommissionMonth[] }
export interface CommissionAccess { can_view: boolean; is_admin: boolean; books: string[] }
export const NO_ACCESS: CommissionAccess = { can_view: false, is_admin: false, books: [] };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const parts = (month: string) => ({ y: Number(month.slice(0, 4)), m: Number(month.slice(5, 7)) });

/** "Nov 2026"; a partial month always carries the word PARTIAL. */
export function monthLabel(month: string, partial = false): string {
  const { y, m } = parts(month);
  return `${MONTHS[m - 1] ?? '?'} ${y}${partial ? ' (PARTIAL)' : ''}`;
}
/** Australian financial year: July 2026 to June 2027 is 2027. */
export const fyOf = (month: string): number => { const { y, m } = parts(month); return m >= 7 ? y + 1 : y; };
export const fyLabel = (fy: number): string => `FY${String(fy).slice(-2)}`;
export const fyList = (months: CommissionMonth[]): number[] => [...new Set(months.map(m => fyOf(m.month)))].sort((a, b) => b - a);
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** The newest month that is complete, which is what the screen opens on. */
export function latestCompleted(months: CommissionMonth[]): CommissionMonth | null {
  return [...months].reverse().find(m => !m.partial) ?? null;
}
export const previousOf = (months: CommissionMonth[], month: string): CommissionMonth | null => {
  const at = months.findIndex(m => m.month === month);
  return at > 0 ? months[at - 1] : null;
};
/** New and dropped loans only mean something between two complete months. */
export function comparable(months: CommissionMonth[], month: string): boolean {
  const current = months.find(m => m.month === month); const previous = previousOf(months, month);
  return !!current && !current.partial && !!previous && !previous.partial && current.has_prior;
}

export interface FySummary {
  fy: number; months: CommissionMonth[]; completed: CommissionMonth[]; partial: CommissionMonth[];
  totals: { trail: number; upfront: number; clawbacks: number; clawback_count: number; referrer: number; net: number; new_loans: number; dropped_loans: number };
  /** Averages over completed months only; null when the year has none yet. */
  averages: { trail: number; upfront: number; clawbacks: number; net: number; fum: number; loans: number } | null;
}
/** Financial-year totals include a partial month (it is real money received); averages never do. */
export function fySummary(all: CommissionMonth[], fy: number): FySummary {
  const months = all.filter(m => fyOf(m.month) === fy);
  const completed = months.filter(m => !m.partial); const partial = months.filter(m => m.partial);
  const sum = (rows: CommissionMonth[], key: keyof CommissionMonth) => round2(rows.reduce((total, row) => total + Number(row[key] ?? 0), 0));
  const movers = months.filter(m => comparable(all, m.month));
  const n = completed.length;
  return {
    fy, months, completed, partial,
    totals: {
      trail: sum(months, 'trail'), upfront: sum(months, 'upfront'), clawbacks: sum(months, 'clawbacks'), clawback_count: sum(months, 'clawback_count'),
      referrer: sum(months, 'referrer'), net: sum(months, 'net'), new_loans: sum(movers, 'new_loans'), dropped_loans: sum(movers, 'dropped_loans'),
    },
    averages: n ? {
      trail: round2(sum(completed, 'trail') / n), upfront: round2(sum(completed, 'upfront') / n), clawbacks: round2(sum(completed, 'clawbacks') / n),
      net: round2(sum(completed, 'net') / n), fum: round2(sum(completed, 'fum') / n), loans: Math.round(sum(completed, 'loans') / n),
    } : null,
  };
}

/** Change against the month before, or null when either side is partial or missing. */
export function change(months: CommissionMonth[], month: string, key: 'fum' | 'loans' | 'trail' | 'upfront' | 'net' | 'clawbacks'): { diff: number; pct: number | null } | null {
  const current = months.find(m => m.month === month); const previous = previousOf(months, month);
  if (!current || !previous || current.partial || previous.partial) return null;
  const diff = round2(current[key] - previous[key]);
  return { diff, pct: previous[key] ? round2((diff / Math.abs(previous[key])) * 100) : null };
}

export const dollars = (value: number, cents = true): string =>
  `${value < 0 ? '-' : ''}$${Math.abs(value).toLocaleString('en-AU', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 })}`;
export const shortDollars = (n: number): string => {
  const a = Math.abs(n); const sign = n < 0 ? '-' : '';
  return a >= 1_000_000 ? `${sign}$${(a / 1_000_000).toFixed(a >= 100_000_000 ? 0 : 1)}m` : a >= 1000 ? `${sign}$${Math.round(a / 1000)}k` : `${sign}$${Math.round(a)}`;
};

/** A CSV with every value quoted when it needs it; values that a spreadsheet would run as a formula are neutralised. */
export function toCsv(rows: Record<string, unknown>[], columns: { key: string; label: string }[]): string {
  const cell = (value: unknown) => {
    let text = value === null || value === undefined ? '' : String(value);
    if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [columns.map(c => cell(c.label)).join(','), ...rows.map(row => columns.map(c => cell(row[c.key])).join(','))].join('\n');
}
export const EXPORT_COLUMNS = [
  { key: 'month', label: 'Month' }, { key: 'book', label: 'Book' }, { key: 'customer', label: 'Customer' }, { key: 'lender', label: 'Lender' },
  { key: 'reference', label: 'Loan reference' }, { key: 'settlement_date', label: 'Settled' }, { key: 'balance', label: 'Balance' }, { key: 'status', label: 'Status' },
  { key: 'trail', label: 'Trail' }, { key: 'upfront', label: 'Upfront' }, { key: 'clawbacks', label: 'Clawbacks' }, { key: 'referrer', label: 'Referrer deductions' }, { key: 'net', label: 'Net' },
];

/** The detail lists a card on the Commissions overview opens. */
export const DRILL_KINDS = ['dropped', 'new', 'fum', 'loans', 'trail', 'upfront', 'net', 'clawbacks'] as const;
export type DrillKind = typeof DRILL_KINDS[number];
export const DRILL_TITLE: Record<DrillKind, string> = {
  dropped: 'Dropped loans', new: 'New loans', fum: 'Funds under management', loans: 'Loans', trail: 'Trail (ex GST)', upfront: 'Upfront (ex GST)', net: 'Net', clawbacks: 'Clawbacks',
};
export const isDrillKind = (value: string | null): value is DrillKind => !!value && (DRILL_KINDS as readonly string[]).includes(value);
/** New and dropped lists compare two complete months, so they need both. */
export const needsComparison = (kind: DrillKind) => kind === 'dropped' || kind === 'new';

export interface Movement { prev_month: string; prev: number; now: number; new: number; dropped: number }
/** What is left of a month's movement once new and dropped loans are taken out: changes on loans held in both months. */
export const movementOther = (m: Movement): number => round2(m.now - m.prev - m.new + m.dropped);

/** A card's figure for the months up to the chosen one. New and dropped are blank where two complete months cannot be compared. */
export function drillTrend(months: CommissionMonth[], month: string, kind: DrillKind, count = 13): { month: string; label: string; partial: boolean; value: number | null }[] {
  const end = months.findIndex(m => m.month === month);
  if (end < 0) return [];
  return months.slice(Math.max(0, end - count + 1), end + 1).map(m => ({
    month: m.month, label: monthLabel(m.month, m.partial), partial: m.partial,
    value: needsComparison(kind) ? (comparable(months, m.month) ? (kind === 'dropped' ? m.dropped_loans : m.new_loans) : null) : Number(m[kind]),
  }));
}
