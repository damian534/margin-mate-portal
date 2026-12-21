import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChevronRight } from 'lucide-react';
import { FF } from '@/lib/ffLook';
import { loadBookBreakdown } from '@/lib/commissionsApi';
import { change, comparable, dollars, fyLabel, fySummary, monthLabel, shortDollars, type CommissionMonth, type DrillKind } from '@/lib/commissions';

const TEAL = 'hsl(var(--primary))'; const TEAL_SOFT = 'hsl(var(--com-teal-soft))'; const NAVY = 'hsl(var(--foreground))';
const tick = { fontSize: 12, fill: 'hsl(var(--muted-foreground))' };
const th = 'px-3 py-2 text-left ff-eyebrow whitespace-nowrap'; const thNum = `${th} !text-right`;
const td = 'px-3 py-2 text-sm whitespace-nowrap'; const tdNum = `${td} text-right tabular-nums`;
export const PartialChip = () => <span className={`${FF.chip} ${FF.amber}`} data-testid="partial-chip">PARTIAL</span>;

/** A dollar figure; a negative one (a clawback or a deduction) is shown in red. */
export const Money = ({ value }: { value: number }) => <span className={value < 0 ? 'com-neg' : undefined}>{dollars(value)}</span>;
/** Hatch fills for a partial month's bars, one per series colour. */
export const hatches = <defs>{([['teal', TEAL], ['soft', TEAL_SOFT], ['navy', NAVY]] as const).map(([id, colour]) => <pattern key={id} id={`com-hatch-${id}`} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
  <rect width="5" height="5" fill={colour} fillOpacity={0.2} /><line x1="0" y1="0" x2="0" y2="5" stroke={colour} strokeWidth={2.5} /></pattern>)}</defs>;

function Tile({ label, value, sub, testId, tone, onOpen }: { label: string; value: string; sub?: string | null; testId: string; tone?: 'hi' | 'neg'; onOpen?: () => void }) {
  const look = `${FF.tile} com-tile ${tone === 'hi' ? 'com-tile-hi' : tone === 'neg' ? 'com-tile-neg' : ''}`;
  // A card with a list behind it is a button; the rest stay plain.
  const Box = (onOpen ? 'button' : 'div') as 'div';
  return <Box {...(onOpen ? { type: 'button', onClick: onOpen, title: `${label}: view details` } as object : {})} className={onOpen ? `${look} com-tile-button block w-full` : look} data-testid={testId}>
    <span className={FF.tileLabel}>{label}</span>
    <span className={`ff-head block text-lg font-semibold tabular-nums break-words ${tone === 'neg' ? 'com-neg' : ''}`}>{value}</span>
    {sub && <span className="block text-xs text-muted-foreground">{sub}</span>}
    {onOpen && <span className="com-tile-more">View details<ChevronRight className="h-3 w-3" aria-hidden /></span>}
  </Box>;
}

export function CommissionOverview({ months, month, fy, isAdmin, scopeLabel, onOpen }: { months: CommissionMonth[]; month: CommissionMonth; fy: number; isAdmin: boolean; scopeLabel: string; onOpen: (kind: DrillKind) => void }) {
  const summary = fySummary(months, fy);
  const delta = (key: 'fum' | 'loans' | 'trail' | 'upfront' | 'net' | 'clawbacks', money = true) => {
    const c = change(months, month.month, key);
    if (!c) return month.partial ? 'Partial month, not compared' : null;
    const sign = c.diff > 0 ? '+' : '';
    return `${sign}${money ? dollars(c.diff, false) : c.diff} on the month before${c.pct !== null ? ` (${sign}${c.pct}%)` : ''}`;
  };
  const movers = comparable(months, month.month);
  const trend = months.map(m => ({ ...m, label: monthLabel(m.month, m.partial) }));
  const partials = trend.filter(m => m.partial).map(m => m.label).join(', ');
  const cells = (hatch: 'teal' | 'soft' | 'navy') => trend.map(m => <Cell key={m.month} {...(m.partial ? { fill: `url(#com-hatch-${hatch})`, fillOpacity: 0.75 } : {})} />);
  const breakdown = useQuery({ queryKey: ['commission-books', month.month], queryFn: () => loadBookBreakdown(month.month), enabled: isAdmin });

  return <div className="space-y-4" data-testid="commission-overview">
    {month.partial && <div className="rounded-md border border-warning/50 bg-warning/15 px-3 py-2 text-sm" data-testid="partial-banner">
      <strong>{monthLabel(month.month, true)}</strong> is not a completed month. {month.partial_note} It is left out of every average and is not compared with other months.
    </div>}

    <section aria-label={`Figures for ${monthLabel(month.month, month.partial)}`} className={`space-y-2 ${month.partial ? 'com-partial-month' : ''}`}>
      <h2 className="com-heading">{monthLabel(month.month)} · {scopeLabel} {month.partial && <PartialChip />}</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-[1.35fr_0.8fr_1fr_1fr_1fr_1fr]">
        <Tile testId="tile-fum" onOpen={() => onOpen('fum')} tone="hi" label="Funds under management" value={dollars(month.fum)} sub={delta('fum')} />
        <Tile testId="tile-loans" onOpen={() => onOpen('loans')} label="Loans" value={month.loans.toLocaleString('en-AU')} sub={delta('loans', false)} />
        <Tile testId="tile-trail" onOpen={() => onOpen('trail')} label="Trail (ex GST)" value={dollars(month.trail)} sub={delta('trail')} />
        <Tile testId="tile-upfront" onOpen={() => onOpen('upfront')} label="Upfront (ex GST)" value={dollars(month.upfront)} sub={delta('upfront')} />
        <Tile testId="tile-clawbacks" onOpen={() => onOpen('clawbacks')} tone={month.clawbacks < 0 ? 'neg' : undefined} label={`Clawbacks (${month.clawback_count})`} value={dollars(month.clawbacks)} sub={delta('clawbacks')} />
        <Tile testId="tile-net" onOpen={() => onOpen('net')} tone="hi" label="Net" value={dollars(month.net)} sub={delta('net')} />
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-[1.35fr_0.8fr_1fr_1fr_1fr_1fr]">
        <Tile testId="tile-new" onOpen={() => onOpen('new')} label="New loans" value={movers ? String(month.new_loans) : '—'} sub={movers ? 'Active now, not the month before' : 'Not comparable'} />
        <Tile testId="tile-dropped" onOpen={() => onOpen('dropped')} label="Dropped loans" value={movers ? String(month.dropped_loans) : '—'} sub={movers ? 'Active the month before, not now' : 'Not comparable'} />
        {month.referrer !== 0 && <Tile testId="tile-referrer" tone={month.referrer < 0 ? 'neg' : undefined} label="Referrer deductions" value={dollars(month.referrer)} />}
        {month.trail_excluded !== 0 && <Tile testId="tile-excluded" label="Trail kept out of the headline" value={dollars(month.trail_excluded)} sub="Insurance run-off and discharged loans" />}
      </div>
    </section>

    <section className={`${FF.card} !space-y-3`} aria-label={`${fyLabel(fy)} summary`} data-testid="fy-summary">
      <h2 className="com-heading">{fyLabel(fy)} · July {fy - 1} to June {fy} · {scopeLabel}</h2>
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead><tr className="border-b"><th className={th}>Measure</th><th className={thNum}>{fyLabel(fy)} total</th>
            <th className={thNum}>Average per completed month ({summary.completed.length})</th></tr></thead>
          <tbody className="divide-y">
            {([['Trail', 'trail'], ['Upfront', 'upfront'], ['Clawbacks', 'clawbacks'], ['Net', 'net']] as const).map(([label, key]) => <tr key={key} data-testid={`fy-row-${key}`}>
              <td className={td}>{label}{key === 'clawbacks' ? ` (${summary.totals.clawback_count})` : ''}</td>
              <td className={tdNum}><Money value={summary.totals[key]} /></td>
              <td className={tdNum}>{summary.averages ? <Money value={summary.averages[key]} /> : '—'}</td></tr>)}
            <tr><td className={td}>Funds under management</td><td className={`${tdNum} text-muted-foreground`}>a balance, not added up</td><td className={tdNum}>{summary.averages ? dollars(summary.averages.fum) : '—'}</td></tr>
            <tr><td className={td}>Loans</td><td className={`${tdNum} text-muted-foreground`}>—</td><td className={tdNum}>{summary.averages ? summary.averages.loans.toLocaleString('en-AU') : '—'}</td></tr>
            <tr><td className={td}>New / dropped loans</td><td className={tdNum}>{summary.totals.new_loans} / {summary.totals.dropped_loans}</td><td className={`${tdNum} text-muted-foreground`}>completed months only</td></tr>
          </tbody>
        </table>
      </div>
      {summary.partial.length > 0 && <p className="text-xs text-muted-foreground" data-testid="fy-partial-note">
        Totals include {summary.partial.map(m => monthLabel(m.month, true)).join(', ')}. Averages and new / dropped loans use the {summary.completed.length} completed month{summary.completed.length === 1 ? '' : 's'} only.
      </p>}
    </section>

    <section className={`${FF.card} !space-y-2`} aria-label="Month on month" data-testid="month-table">
      <h2 className="com-heading">Month on month · {fyLabel(fy)}</h2>
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead><tr className="border-b"><th className={th}>Month</th><th className={thNum}>FUM</th><th className={thNum}>Loans</th><th className={thNum}>New</th><th className={thNum}>Dropped</th>
            <th className={thNum}>Trail</th><th className={thNum}>Upfront</th><th className={thNum}>Clawbacks</th><th className={thNum}>Net</th></tr></thead>
          <tbody className="divide-y">
            {summary.months.map(m => { const ok = comparable(months, m.month); return <tr key={m.month} data-testid={`month-row-${m.month}`} className={m.partial ? 'com-partial' : ''}>
              <td className={td}><span className="inline-flex items-center gap-2">{monthLabel(m.month)}{m.partial && <PartialChip />}</span></td>
              <td className={tdNum}>{dollars(m.fum)}</td><td className={tdNum}>{m.loans.toLocaleString('en-AU')}</td>
              <td className={tdNum}>{ok ? m.new_loans : '—'}</td><td className={tdNum}>{ok ? m.dropped_loans : '—'}</td>
              <td className={tdNum}><Money value={m.trail} /></td><td className={tdNum}><Money value={m.upfront} /></td><td className={tdNum}><Money value={m.clawbacks} /> ({m.clawback_count})</td><td className={tdNum}><Money value={m.net} /></td>
            </tr>; })}
          </tbody>
        </table>
      </div>
    </section>

    <div className="grid grid-cols-1 gap-3 xl:grid-cols-2" data-testid="commission-trend">
      <section className={`${FF.card} !space-y-1`} aria-label="Funds under management by month">
        <h3 className="com-heading">Funds under management · {monthLabel(months[0].month)} to {monthLabel(months[months.length - 1].month, months[months.length - 1].partial)}</h3>
        <div className="h-64"><ResponsiveContainer width="100%" height="100%">
          <BarChart data={trend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-border" />
            <XAxis dataKey="label" tick={tick} tickLine={false} minTickGap={40} /><YAxis tick={tick} tickLine={false} axisLine={false} tickFormatter={shortDollars} />
            <Tooltip formatter={(value: any, name: any) => [dollars(Number(value)), name]} />
            {hatches}<Bar name="FUM" dataKey="fum" fill={TEAL}>{cells('teal')}</Bar>
          </BarChart></ResponsiveContainer></div>
        <p className="text-xs text-muted-foreground" data-testid="partial-bar-note">A faded, hatched bar is a partial month{partials ? `: ${partials}` : ''}.</p>
      </section>
      <section className={`${FF.card} !space-y-1`} aria-label="Trail, upfront and net by month">
        <h3 className="com-heading">Trail, upfront and net by month</h3>
        <div className="h-64"><ResponsiveContainer width="100%" height="100%">
          <BarChart data={trend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-border" />
            <XAxis dataKey="label" tick={tick} tickLine={false} minTickGap={40} /><YAxis tick={tick} tickLine={false} axisLine={false} tickFormatter={shortDollars} />
            <Tooltip formatter={(value: any, name: any) => [dollars(Number(value)), name]} />
            <Legend iconType="square" wrapperStyle={{ fontSize: 11 }} />
            {hatches}<Bar name="Trail" dataKey="trail" fill={TEAL}>{cells('teal')}</Bar>
            <Bar name="Upfront" dataKey="upfront" fill={TEAL_SOFT}>{cells('soft')}</Bar>
            <Bar name="Net" dataKey="net" fill={NAVY}>{cells('navy')}</Bar>
          </BarChart></ResponsiveContainer></div>
        <p className="text-xs text-muted-foreground" data-testid="partial-bar-note">A faded, hatched bar is a partial month{partials ? `: ${partials}` : ''}.</p>
      </section>
    </div>

    {isAdmin && <section className={`${FF.card} !space-y-2`} aria-label="By book" data-testid="book-breakdown">
      <h2 className="com-heading">By book · {monthLabel(month.month)} {month.partial && <PartialChip />}</h2>
      {breakdown.isError ? <p className="text-sm text-destructive">The book breakdown could not be loaded.</p> : <div className="overflow-x-auto">
        <table className="w-full">
          <thead><tr className="border-b"><th className={th}>Book</th><th className={thNum}>FUM</th><th className={thNum}>Loans</th><th className={thNum}>Trail</th><th className={thNum}>Upfront</th><th className={thNum}>Clawbacks</th><th className={thNum}>Net</th></tr></thead>
          <tbody className="divide-y">
            {(breakdown.data ?? []).map(b => <tr key={b.book} data-testid="book-row">
              <td className={td}>{b.book}</td><td className={tdNum}>{dollars(b.fum)}</td><td className={tdNum}>{b.loans.toLocaleString('en-AU')}</td><td className={tdNum}><Money value={b.trail} /></td>
              <td className={tdNum}><Money value={b.upfront} /></td><td className={tdNum}><Money value={b.clawbacks} /> ({b.clawback_count})</td><td className={tdNum}><Money value={b.net} /></td></tr>)}
            {breakdown.isLoading && <tr><td className={td} colSpan={7}>Loading…</td></tr>}
          </tbody>
        </table>
      </div>}
    </section>}

    <p className="text-xs text-muted-foreground">
      How these are worked out: FUM is each loan’s latest reported balance in the month. Loans are those with a balance reported, leaving out insurance run-off, discharged loans and bank credits with no loan detail.
      Trail and upfront exclude GST. Clawbacks are Choice adjustment clawbacks plus negative upfront. Net is trail plus upfront, less clawbacks and referrer deductions.
    </p>
  </div>;
}
