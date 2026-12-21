import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { FF } from '@/lib/ffLook';
import { loadBookBreakdown, loadDrilldown, type DrillRow } from '@/lib/commissionsApi';
import { comparable, dollars, drillTrend, DRILL_TITLE, fyLabel, monthLabel, movementOther, needsComparison, round2, shortDollars, type CommissionMonth, type DrillKind } from '@/lib/commissions';
import { hatches, Money, PartialChip } from './CommissionOverview';

const PAGE = 100; const ALL = '__all__';
const th = 'px-3 py-2 text-left ff-eyebrow whitespace-nowrap'; const thNum = `${th} !text-right`;
const td = 'px-3 py-2 text-sm'; const tdNum = `${td} text-right tabular-nums whitespace-nowrap`;
const EXPLAIN: Record<DrillKind, string> = {
  dropped: 'Loans that had a balance the month before and do not this month.',
  new: 'Loans with a balance this month that did not have one the month before.',
  fum: 'Every loan with a balance reported this month, largest first.',
  loans: 'Loans counted this month: a balance reported, leaving out insurance run-off, discharged loans and bank credits.',
  trail: 'Loans that paid trail this month, largest first.',
  upfront: 'Loans that paid upfront commission this month, largest first.',
  net: 'Every loan with money in or out this month: trail plus upfront, less clawbacks and referrer deductions.',
  clawbacks: 'Loans with a clawback: Choice adjustment clawbacks plus negative upfront.',
};
type Col = { label: string; num?: boolean; cell: (row: DrillRow) => ReactNode };
const money = (value: number | null | undefined) => value === null || value === undefined ? '—' : <Money value={Number(value)} />;
const Stat = ({ label, children, testId }: { label: string; children: ReactNode; testId: string }) => <div className={`${FF.tile} com-tile`} data-testid={testId}>
  <span className={FF.tileLabel}>{label}</span><span className="ff-head block text-lg font-semibold tabular-nums break-words">{children}</span></div>;

/** The loans behind one card, beside the dashboard. The list comes from the database for the signed-in person's books only. */
export function CommissionDrilldown({ kind, months, month, fy, book, books, isAdmin, scopeLabel, span, onSpan, onMonth, onBook, onClose }: {
  kind: DrillKind; months: CommissionMonth[]; month: CommissionMonth; fy: number; book: string | null; books: string[]; isAdmin: boolean; scopeLabel: string;
  span: 'month' | 'fy'; onSpan: (span: 'month' | 'fy') => void; onMonth: (month: string) => void; onBook: (book: string | null) => void; onClose: () => void;
}) {
  const fyMode = kind === 'clawbacks' && span === 'fy';
  const ok = !needsComparison(kind) || comparable(months, month.month);
  const whole = needsComparison(kind) || fyMode;
  const [page, setPage] = useState(0); const [sort, setSort] = useState<'balance' | 'trail' | 'customer'>('balance');
  useEffect(() => setPage(0), [kind, month.month, book, fyMode]);
  const detail = useQuery({ queryKey: ['commission-drilldown', kind, month.month, book, fyMode ? fy : null, page],
    queryFn: () => loadDrilldown(kind, month.month, book, fyMode ? fy : null, whole ? 0 : page, whole ? 500 : PAGE), enabled: ok, placeholderData: previous => previous });
  const showBook = isAdmin && !book;
  const breakdown = useQuery({ queryKey: ['commission-books', month.month], queryFn: () => loadBookBreakdown(month.month), enabled: showBook && ok && !whole });
  const data = ok ? detail.data : undefined; const totals = data?.totals; const count = totals?.count ?? 0;
  const isPartial = (m: string) => !!months.find(x => x.month === m)?.partial;
  const period = fyMode ? `${fyLabel(fy)} · July ${fy - 1} to June ${fy}` : monthLabel(month.month);
  const partialShown = fyMode ? months.some(m => m.partial && m.month >= `${fy - 1}-07` && m.month <= `${fy}-06`) : month.partial;

  let rows = data?.rows ?? [];
  if (needsComparison(kind)) rows = [...rows].sort((a, b) => sort === 'customer' ? (a.customer ?? '').localeCompare(b.customer ?? '') : Number(b[sort] ?? 0) - Number(a[sort] ?? 0));

  const columns: Col[] = [
    { label: 'Client', cell: r => <><span className="font-medium">{r.customer || '—'}</span>{r.status && <span className={`${FF.chip} ${FF.neutral} ml-2`}>{r.status}</span>}
      {r.reference && <span className="block text-xs text-muted-foreground tabular-nums">{r.reference}</span>}</> },
    { label: 'Lender', cell: r => r.lender || '—' },
    ...(showBook ? [{ label: 'Book', cell: (r: DrillRow) => <span className="text-muted-foreground">{r.book}</span> }] : []),
    ...(kind === 'dropped' ? [
      { label: 'Last balance', num: true, cell: (r: DrillRow) => money(r.balance) }, { label: 'Trail lost', num: true, cell: (r: DrillRow) => money(r.trail) },
      { label: 'Last seen', cell: (r: DrillRow) => monthLabel(r.last_month ?? data!.prev_month) }, { label: 'Dropped', cell: (r: DrillRow) => monthLabel(r.month) },
      { label: 'Now', cell: (r: DrillRow) => <span className={`${FF.chip} ${r.back_month ? 'border-primary/30 bg-primary/10 text-primary' : FF.neutral}`}>{r.back_month ? `Back ${monthLabel(r.back_month, isPartial(r.back_month))}` : r.now_status ?? 'Not on the statement'}</span> },
    ] : kind === 'new' ? [
      { label: 'Balance', num: true, cell: (r: DrillRow) => money(r.balance) }, { label: 'Trail', num: true, cell: (r: DrillRow) => money(r.trail) }, { label: 'Upfront', num: true, cell: (r: DrillRow) => money(r.upfront) },
      { label: 'First seen', cell: (r: DrillRow) => r.first_month ? <>{monthLabel(r.first_month)}{r.first_month < r.month && <span className={`${FF.chip} ${FF.neutral} ml-2`}>Returned</span>}</> : '—' },
      { label: 'Settled', cell: (r: DrillRow) => r.settlement_date || '—' },
    ] : kind === 'net' ? [
      { label: 'Trail', num: true, cell: (r: DrillRow) => money(r.trail) }, { label: 'Upfront', num: true, cell: (r: DrillRow) => money(r.upfront) },
      { label: 'Clawbacks', num: true, cell: (r: DrillRow) => money(r.clawback) }, { label: 'Net', num: true, cell: (r: DrillRow) => money(r.net) },
    ] : kind === 'clawbacks' ? [
      { label: 'Month', cell: (r: DrillRow) => <span className="inline-flex items-center gap-2 whitespace-nowrap">{monthLabel(r.month)}{isPartial(r.month) && <PartialChip />}</span> },
      { label: 'Balance', num: true, cell: (r: DrillRow) => money(r.balance) }, { label: 'Clawbacks', num: true, cell: (r: DrillRow) => <>{money(r.clawback)} ({r.clawback_count ?? 0})</> },
    ] : [
      { label: 'Balance', num: true, cell: (r: DrillRow) => money(r.balance) },
      { label: kind === 'upfront' ? 'Upfront' : 'Trail', num: true, cell: (r: DrillRow) => money(kind === 'upfront' ? r.upfront : r.trail) },
    ]),
  ];

  // By book, for the super admin looking at every book: from the list itself when it is complete, otherwise the month's book figures.
  const byBook: { book: string; count: number | null; value: number }[] = !showBook || !data ? [] : whole
    ? Object.values(rows.reduce<Record<string, { book: string; count: number; value: number }>>((groups, r) => {
        const g = groups[r.book] ??= { book: r.book, count: 0, value: 0 };
        g.count += kind === 'clawbacks' ? Number(r.clawback_count ?? 0) : 1; g.value = round2(g.value + Number((kind === 'clawbacks' ? r.clawback : kind === 'dropped' ? r.trail : r.balance) ?? 0));
        return groups; }, {})).sort((a, b) => a.book.localeCompare(b.book))
    : (breakdown.data ?? []).map(b => ({ book: b.book, count: kind === 'clawbacks' ? b.clawback_count : kind === 'loans' ? null : b.loans, value: Number(b[kind as 'fum' | 'loans' | 'trail' | 'upfront' | 'net' | 'clawbacks']) }));
  const bookValueLabel = kind === 'dropped' ? 'Trail lost' : kind === 'new' ? 'Balance' : kind === 'loans' ? 'Loans' : DRILL_TITLE[kind];
  const trend = drillTrend(months, month.month, kind); const plain = needsComparison(kind) || kind === 'loans';
  const move = !fyMode && comparable(months, month.month) ? data?.movement ?? null : null;

  return <Sheet open onOpenChange={next => !next && onClose()}>
    <SheetContent side="right" className="commissions-look w-full overflow-y-auto p-5 sm:max-w-4xl" data-testid="commission-drilldown">
      <div className="space-y-4">
        <SheetHeader className="space-y-1 text-left">
          <SheetTitle className="flex flex-wrap items-center gap-2 pr-8 text-xl" data-testid="drill-title">{DRILL_TITLE[kind]} · {period} {partialShown && <PartialChip />}</SheetTitle>
          <SheetDescription>{EXPLAIN[kind]} {scopeLabel}.</SheetDescription>
        </SheetHeader>
        <div className="flex flex-wrap items-center gap-2" data-testid="drill-filters">
          <Select value={month.month} onValueChange={onMonth}><SelectTrigger className="h-9 w-48" aria-label="Detail month"><SelectValue /></SelectTrigger>
            <SelectContent>{[...months].reverse().map(m => <SelectItem key={m.month} value={m.month}>{monthLabel(m.month, m.partial)}</SelectItem>)}</SelectContent></Select>
          {isAdmin && <Select value={book ?? ALL} onValueChange={value => onBook(value === ALL ? null : value)}><SelectTrigger className="h-9 w-72" aria-label="Detail book"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value={ALL}>All books</SelectItem>{books.map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}</SelectContent></Select>}
          {kind === 'clawbacks' && <div role="group" aria-label="Clawbacks period" className={FF.viewGroup}>
            {(['month', 'fy'] as const).map(s => <button key={s} type="button" aria-pressed={span === s} data-testid={`drill-span-${s}`} onClick={() => onSpan(s)}
              className={`${FF.viewButton} ${span === s ? FF.viewOn : FF.viewOff}`}>{s === 'month' ? 'This month' : fyLabel(fy)}</button>)}</div>}
          {needsComparison(kind) && ok && <Select value={sort} onValueChange={value => setSort(value as typeof sort)}><SelectTrigger className="h-9 w-48" aria-label="Sort by"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="balance">Largest balance first</SelectItem><SelectItem value="trail">Largest trail first</SelectItem><SelectItem value="customer">Client A to Z</SelectItem></SelectContent></Select>}
        </div>
        {partialShown && <div className="rounded-md border border-warning/50 bg-warning/15 px-3 py-2 text-sm" data-testid="drill-partial">
          {fyMode ? `${fyLabel(fy)} includes a partial month, so this list is not final.` : <><strong>{monthLabel(month.month, true)}</strong> is not a completed month, so this list is not final.</>}</div>}

        {!ok ? <p className={FF.empty} data-testid="drill-not-comparable">{month.partial ? `${monthLabel(month.month, true)} is not a completed month` : `${monthLabel(month.month)} has no completed month before it`}, so new and dropped loans are not worked out for it. Choose a completed month above.</p>
          : detail.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p>
          : detail.isError || !data || !totals ? <p className={FF.empty}>This list could not be loaded.</p> : <>
            <div className={`grid grid-cols-2 gap-3 md:grid-cols-4 ${partialShown ? 'com-partial-month' : ''}`} data-testid="drill-totals">
              {kind === 'dropped' && <><Stat testId="drill-count" label="Loans dropped">{count.toLocaleString('en-AU')}</Stat><Stat testId="drill-fum" label="FUM dropped">{money(totals.fum)}</Stat><Stat testId="drill-trail" label="Trail lost a month">{money(totals.trail)}</Stat></>}
              {kind === 'new' && <><Stat testId="drill-count" label="New loans">{count.toLocaleString('en-AU')}</Stat><Stat testId="drill-fum" label="FUM added">{money(totals.fum)}</Stat><Stat testId="drill-trail" label="Trail">{money(totals.trail)}</Stat><Stat testId="drill-upfront" label="Upfront">{money(totals.upfront)}</Stat></>}
              {!needsComparison(kind) && <><Stat testId="drill-total" label={kind === 'loans' ? 'Loans' : `${DRILL_TITLE[kind]} total`}>{kind === 'loans' ? count.toLocaleString('en-AU') : kind === 'clawbacks' ? <>{money(totals.clawbacks)} ({totals.clawback_count ?? 0})</> : money(totals[kind])}</Stat>
                {kind !== 'loans' && <Stat testId="drill-count" label="Loans in this list">{count.toLocaleString('en-AU')}</Stat>}</>}
            </div>

            {move && <section className={`${FF.card} !space-y-2`} aria-label="Movement on the month before" data-testid="drill-movement">
              <h3 className="com-heading">How {kind === 'fum' ? 'funds under management' : 'trail'} moved from {monthLabel(move.prev_month)}</h3>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm md:grid-cols-5">
                {([[monthLabel(move.prev_month), move.prev], ['New loans', move.new], ['Dropped loans', -move.dropped], ['Changes on loans held both months', movementOther(move)], [monthLabel(month.month), move.now]] as const)
                  .map(([label, value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-semibold tabular-nums"><Money value={value} /></dd></div>)}
              </dl>
            </section>}

            {!fyMode && trend.length > 1 && <section className={`${FF.card} !space-y-1`} aria-label="By month" data-testid="drill-trend">
              <h3 className="com-heading">{DRILL_TITLE[kind]} by month</h3>
              <div className="h-40"><ResponsiveContainer width="100%" height="100%">
                <BarChart data={trend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-border" />
                  <XAxis dataKey="label" tick={{ fontSize: 12, fill: 'hsl(var(--muted-foreground))' }} tickLine={false} minTickGap={24} />
                  <YAxis tick={{ fontSize: 12, fill: 'hsl(var(--muted-foreground))' }} tickLine={false} axisLine={false} tickFormatter={plain ? undefined : shortDollars} allowDecimals={false} />
                  <Tooltip formatter={(value: any) => [plain ? Number(value).toLocaleString('en-AU') : dollars(Number(value)), DRILL_TITLE[kind]]} />
                  {hatches}<Bar dataKey="value" isAnimationActive={false} fill={kind === 'clawbacks' || kind === 'dropped' ? 'hsl(var(--com-negative))' : 'hsl(var(--primary))'}>
                    {trend.map(m => <Cell key={m.month} {...(m.partial ? (kind === 'clawbacks' ? { fillOpacity: 0.35 } : { fill: 'url(#com-hatch-teal)', fillOpacity: 0.75 }) : {})} />)}</Bar>
                </BarChart></ResponsiveContainer></div>
              <p className="text-xs text-muted-foreground">{needsComparison(kind) ? 'Months that cannot be compared with the one before are left blank.' : 'A faded bar is a partial month.'}</p>
            </section>}

            {showBook && byBook.length > 0 && <section className={`${FF.card} !space-y-2`} aria-label="By book" data-testid="drill-by-book">
              <h3 className="com-heading">By book</h3>
              <div className="overflow-x-auto"><table className="w-full">
                <thead><tr className="border-b"><th className={th}>Book</th>{kind !== 'loans' && <th className={thNum}>{kind === 'clawbacks' ? 'Clawbacks' : 'Loans'}</th>}<th className={thNum}>{bookValueLabel}</th></tr></thead>
                <tbody className="divide-y">{byBook.map(b => <tr key={b.book} data-testid="drill-book-row"><td className={td}>{b.book}</td>
                  {kind !== 'loans' && <td className={tdNum}>{b.count === null ? '—' : b.count.toLocaleString('en-AU')}</td>}
                  <td className={tdNum}>{kind === 'loans' ? b.value.toLocaleString('en-AU') : <Money value={b.value} />}</td></tr>)}</tbody>
              </table></div>
            </section>}

            {!count ? <p className={FF.empty} data-testid="drill-empty">{kind === 'dropped' ? `No loans dropped off in ${period}.` : kind === 'new' ? `No new loans in ${period}.` : kind === 'clawbacks' ? `No clawbacks in ${period}.` : `Nothing to list for ${period}.`}</p>
              : <div className="ff-card overflow-x-auto"><table className="w-full" data-testid="drill-table">
                <thead><tr className="border-b">{columns.map(c => <th key={c.label} className={c.num ? thNum : th}>{c.label}</th>)}</tr></thead>
                <tbody className="divide-y">{rows.map(r => <tr key={`${r.month}-${r.loan_key}`} data-testid="drill-row" className={!fyMode && month.partial || (fyMode && isPartial(r.month)) ? 'com-partial' : 'hover:bg-muted/50'}>
                  {columns.map(c => <td key={c.label} className={c.num ? tdNum : td}>{c.cell(r)}</td>)}</tr>)}</tbody>
              </table></div>}
            {!whole && count > PAGE && <div className="flex items-center justify-end gap-2 text-sm">
              <span className="tabular-nums text-muted-foreground" data-testid="drill-range">Showing {(page * PAGE + 1).toLocaleString('en-AU')}–{Math.min((page + 1) * PAGE, count).toLocaleString('en-AU')} of {count.toLocaleString('en-AU')}</span>
              <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
              <Button variant="outline" size="sm" disabled={(page + 1) * PAGE >= count} onClick={() => setPage(page + 1)}>Next</Button>
            </div>}
            {whole && count > rows.length && <p className="text-xs text-muted-foreground">Showing the largest {rows.length.toLocaleString('en-AU')} of {count.toLocaleString('en-AU')}; the totals above cover all of them.</p>}
          </>}
      </div>
    </SheetContent>
  </Sheet>;
}
