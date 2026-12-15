import type { ReactNode } from 'react';
import { FF, FF_STAT } from '@/lib/ffLook';
import { ProjectedDate } from '@/components/settlements/DateEdit';
import { STATUS_LABEL, isOverdue, money, shortDate, type Coming, type MonthView, type WbRow, type WbStatus } from '@/lib/whiteboard';

export const STATUS_CHIP: Record<WbStatus, string> = { settled: FF.green, docs_returned: FF.amber, booked: FF.neutral, estimated: 'bg-card text-muted-foreground border-dashed border-muted-foreground/60' };
export const loans = (n: number) => `${n} ${n === 1 ? 'loan' : 'loans'}`;
const CELL = 'border-b border-border px-2 py-1.5 align-middle';
const HEAD = 'sticky top-0 z-10 bg-card px-2 py-1.5 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground border-b-2 border-foreground';
type Open = (row: WbRow) => void;
type ChangeDate = (row: WbRow, date: string) => Promise<boolean>;

/** The status chip, with the deal's own stage beside it so booked and estimated are told apart at a glance. */
export function StatusChip({ row }: { row: WbRow }) {
  return <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5"><span data-testid="status-chip" className={`${FF.chip} ${STATUS_CHIP[row.status]}`}>{STATUS_LABEL[row.status]}</span>
    {row.stage && row.stage !== STATUS_LABEL[row.status] && row.status !== 'settled' && <span className="text-[11px] text-muted-foreground" data-testid="stage">{row.stage}</span>}</span>;
}

/** Date, client, lender, status and amount for each loan. A not-yet-settled date can be changed in place. */
function LoanTable({ testId, rows, today, onOpen, onDate, tall }: { testId: string; rows: WbRow[]; today: string; onOpen: Open; onDate: ChangeDate; tall?: boolean }) {
  return <div className={`${tall ? 'max-h-[52rem]' : 'max-h-[19rem]'} overflow-auto rounded-md border border-border`}>
    <table className="w-full border-separate border-spacing-0 text-xs">
      <thead><tr><th scope="col" className={HEAD}>Date</th><th scope="col" className={HEAD}>Client</th><th scope="col" className={HEAD}>Lender</th><th scope="col" className={HEAD}>Status</th><th scope="col" className={`${HEAD} text-right`}>Amount</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id} data-testid={`${testId}-row`} className="hover:bg-muted">
        <td className={`${CELL} whitespace-nowrap`}><ProjectedDate row={row} onChange={onDate} />{isOverdue(row, today) && <span className={`${FF.chip} ${FF.red} ml-1.5`} data-testid="overdue">Overdue</span>}</td>
        <th scope="row" className={`${CELL} text-left font-semibold`}><button type="button" className="text-left hover:underline underline-offset-4 focus-visible:outline-none focus-visible:underline" title={`Show ${row.name} in the grid`} onClick={() => onOpen(row)}>{row.name}</button></th>
        <td className={CELL}>{row.lender || '—'}</td>
        <td className={CELL}><StatusChip row={row} /></td>
        <td className={`${CELL} whitespace-nowrap text-right font-semibold tabular-nums`}>{row.amount ? money(row.amount) : '—'}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}
function Figure({ testId, label, count, value, strong }: { testId: string; label: string; count: number; value: number; strong?: boolean }) {
  return <div className={`rounded-md border px-3 py-2 ${strong ? 'border-foreground bg-card' : 'border-border bg-card'}`} data-testid={testId}>
    <dt className="text-[11px] font-semibold text-muted-foreground">{label}</dt><dd className="ff-head mt-0.5 text-lg font-bold tabular-nums leading-tight">{money(value)}</dd><dd className="text-xs text-muted-foreground">{loans(count)}</dd></div>;
}
function Section({ testId, title, count, children }: { testId: string; title: string; count: number; children: ReactNode }) {
  return <div className="space-y-1.5" data-testid={testId}><h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider">{title}<span className={FF.count}>{count}</span></h4>{children}</div>;
}

/** Today's calendar month: what is still to settle first, then what has settled, then the full month. Never affected by the grid's period, search or filters. */
export function MonthPanel({ view, today, onOpen, onDate }: { view: MonthView; today: string; onOpen: Open; onDate: ChangeDate }) {
  const title = `Coming up this month · ${view.label}`;
  return <section aria-label={title} data-testid="coming-month" className={`${FF_STAT.card} min-w-0 p-4 space-y-3`}>
    <div className={FF.columnHead}><h3 className={FF.columnTitle}>{title}</h3><span className={FF.count} data-testid="coming-month-count">{view.count}</span></div>
    <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      <Figure testId="coming-month-remaining" label="Remaining to settle" count={view.pipelineCount} value={view.pipelineValue} />
      <Figure testId="coming-month-settled" label="Settled this month" count={view.settledCount} value={view.settledValue} />
      <Figure testId="coming-month-total" label="Month total" count={view.count} value={view.value} strong />
    </dl>
    <p className={FF.meta} data-testid="coming-month-note">Remaining includes estimated settlements as well as booked ones. Booked = at Pending Settlement; Estimated = any earlier stage.</p>
    {view.estimatedCount > 0 && <p className={FF.meta} data-testid="coming-month-split">Remaining is <span className="font-semibold text-foreground">{loans(view.bookedCount)} booked · {money(view.bookedValue)}</span> and <span className="font-semibold text-foreground">{loans(view.estimatedCount)} estimated · {money(view.estimatedValue)}</span>.</p>}
    <Section testId="coming-month-remaining-list" title="Remaining to settle" count={view.remaining.length}>
      {view.remaining.length ? <LoanTable testId="coming-month-remaining" rows={view.remaining} today={today} onOpen={onOpen} onDate={onDate} /> : <p className={FF.empty} data-testid="coming-month-empty">Nothing else is due to settle in {view.label}.</p>}
      {view.overdueCount > 0 && <p className={FF.meta}>{view.overdueCount} dated before today and not yet marked settled.</p>}
    </Section>
    <Section testId="coming-month-settled-list" title="Settled this month" count={view.settled.length}>
      {view.settled.length ? <LoanTable testId="coming-month-settled" rows={view.settled} today={today} onOpen={onOpen} onDate={onDate} /> : <p className={FF.empty}>Nothing has settled in {view.label} yet.</p>}
    </Section>
    <Section testId="coming-month-all-list" title={`Full month — ${view.label}`} count={view.all.length}>
      {view.all.length ? <LoanTable testId="coming-month-all" rows={view.all} today={today} onOpen={onOpen} onDate={onDate} /> : <p className={FF.empty}>No settlements in {view.label}.</p>}
    </Section>
  </section>;
}

/** The next calendar quarter's pipeline: every not-yet-settled loan dated in it, booked or estimated. */
export function QuarterPanel({ coming, today, onOpen, onDate }: { coming: Coming; today: string; onOpen: Open; onDate: ChangeDate }) {
  const title = `Upcoming quarter · ${coming.label}`;
  return <section aria-label={title} data-testid="coming-quarter" className={`${FF_STAT.card} min-w-0 p-4 space-y-3`}>
    <div className={FF.columnHead}><h3 className={FF.columnTitle}>{title}</h3><span className={FF.count} data-testid="coming-quarter-count">{coming.count}</span></div>
    <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      <Figure testId="coming-quarter-booked" label="Booked" count={coming.bookedCount} value={coming.bookedValue} />
      <Figure testId="coming-quarter-estimated" label="Estimated (not booked)" count={coming.estimatedCount} value={coming.estimatedValue} />
      <Figure testId="coming-quarter-total" label="Total pipeline" count={coming.count} value={coming.value} strong />
    </dl>
    <p className={FF.meta} data-testid="coming-quarter-note">All estimated settlements are included, not just booked: every active deal with a projected date from {shortDate(coming.from)} to {shortDate(coming.to)}, whatever its stage. Booked = at Pending Settlement; Estimated = any earlier stage. Each row shows both.</p>
    {coming.rows.length ? <LoanTable tall testId="coming-quarter" rows={coming.rows} today={today} onOpen={onOpen} onDate={onDate} /> : <p className={FF.empty} data-testid="coming-quarter-empty">No deal has a projected settlement date in {coming.label} yet.</p>}
  </section>;
}
