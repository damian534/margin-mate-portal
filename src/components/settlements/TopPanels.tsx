import { useState } from 'react';
import { Pencil, Target, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FF, FF_STAT } from '@/lib/ffLook';
import { STATUS_LABEL, money, parseTarget, shortDate, type Coming, type Quarter, type QuarterProgress, type WbRow, type WbStatus } from '@/lib/whiteboard';

export const STATUS_CHIP: Record<WbStatus, string> = { settled: FF.green, docs_returned: FF.amber, booked: FF.neutral };
const loans = (n: number) => `${n} ${n === 1 ? 'loan' : 'loans'}`;
const CELL = 'border-b border-border px-2 py-1.5 align-middle';
const HEAD = 'sticky top-0 bg-card px-2 py-1.5 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground border-b-2 border-foreground';

/** What is coming from today: a count, a total and every loan behind them. Never affected by the grid's period, search or filters. */
export function ComingPanel({ testId, title, coming, note, empty, onOpen }: { testId: string; title: string; coming: Coming; note: string; empty: string; onOpen: (row: WbRow) => void }) {
  return <section aria-label={title} data-testid={testId} className={`${FF_STAT.card} min-w-0 p-4 space-y-2`}>
    <div className={FF.columnHead}><h3 className={FF.columnTitle}>{title}</h3><span className={FF.count} data-testid={`${testId}-count`}>{coming.count}</span></div>
    <p><span className="ff-head text-3xl font-bold tabular-nums" data-testid={`${testId}-value`}>{money(coming.value)}</span> <span className="text-sm text-muted-foreground">booked across {loans(coming.count)}</span></p>
    <p className={FF.meta}>{note}</p>
    {coming.rows.length === 0 ? <p className={FF.empty} data-testid={`${testId}-empty`}>{empty}</p>
      : <div className="max-h-[21rem] overflow-auto rounded-md border border-border">
          <table className="w-full border-separate border-spacing-0 text-xs">
            <thead><tr><th scope="col" className={HEAD}>Date</th><th scope="col" className={HEAD}>Client</th><th scope="col" className={HEAD}>Lender</th><th scope="col" className={HEAD}>Status</th><th scope="col" className={`${HEAD} text-right`}>Amount</th></tr></thead>
            <tbody>{coming.rows.map(row => <tr key={row.id} data-testid={`${testId}-row`} className="hover:bg-muted">
              <td className={`${CELL} whitespace-nowrap tabular-nums`}>{shortDate(row.date)}</td>
              <th scope="row" className={`${CELL} text-left font-semibold`}><button type="button" className="text-left hover:underline underline-offset-4 focus-visible:outline-none focus-visible:underline" title={`Show ${row.name} in the grid`} onClick={() => onOpen(row)}>{row.name}</button></th>
              <td className={CELL}>{row.lender || '—'}</td>
              <td className={`${CELL} whitespace-nowrap`}><span className={`${FF.chip} ${STATUS_CHIP[row.status]}`}>{STATUS_LABEL[row.status]}</span></td>
              <td className={`${CELL} whitespace-nowrap text-right font-semibold tabular-nums`}>{row.amount ? money(row.amount) : '—'}</td>
            </tr>)}</tbody>
          </table>
        </div>}
  </section>;
}

type Change = (quarter: Quarter, amount: number | null) => Promise<boolean>;

function TargetBlock({ kind, progress, onChange }: { kind: 'current' | 'upcoming'; progress: QuarterProgress; onChange: Change }) {
  const { quarter: q, target } = progress;
  const [mode, setMode] = useState<'view' | 'edit' | 'clear'>('view');
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (amount: number | null) => { setBusy(true); const ok = await onChange(q, amount); setBusy(false); if (ok) { setMode('view'); setError(null); } };
  const save = () => { const amount = parseTarget(draft); if (amount === null) { setError(target === null ? 'Enter a target above $0.' : 'Enter a target above $0, or use Clear to remove it.'); return; } void run(amount); };
  const settledWidth = target ? Math.min(100, (progress.settledValue / target) * 100) : 0;
  const bookedWidth = target ? Math.min(100 - settledWidth, (progress.bookedValue / target) * 100) : 0;
  const stats = [
    { id: 'settled', label: kind === 'current' ? 'Settled so far' : 'Settled', count: progress.settledCount, value: progress.settledValue, dot: 'bg-success' },
    { id: 'booked', label: 'Booked — still to settle', count: progress.bookedCount, value: progress.bookedValue, dot: 'bg-warning' },
    { id: 'pipeline', label: 'Pipeline (settled + booked)', count: progress.pipelineCount, value: progress.pipelineValue, dot: 'bg-foreground' },
  ];
  return <div data-testid={`target-${kind}`} className="min-w-0 space-y-3">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><p className="ff-eyebrow">{kind === 'current' ? 'This quarter' : 'Upcoming quarter'}</p><p className="ff-head text-lg font-bold leading-tight" data-testid="target-quarter">{q.label}</p></div>
      {mode === 'view' && <div className="flex items-center gap-1">
        {target === null
          ? <Button size="sm" className="h-9" data-testid="set-target" onClick={() => { setDraft(''); setError(null); setMode('edit'); }}><Target className="w-4 h-4 mr-1.5" aria-hidden />Set quarterly target</Button>
          : <><Button variant="outline" size="sm" className="h-9" data-testid="edit-target" onClick={() => { setDraft(Math.round(target).toLocaleString('en-AU')); setError(null); setMode('edit'); }}><Pencil className="w-3.5 h-3.5 mr-1.5" aria-hidden />Edit</Button>
              <Button variant="ghost" size="sm" className="h-9 text-muted-foreground" data-testid="clear-target" onClick={() => setMode('clear')}><X className="w-3.5 h-3.5 mr-1" aria-hidden />Clear</Button></>}
      </div>}
    </div>

    <div>
      <p className={FF_STAT.label}>Quarterly target</p>
      {mode === 'edit'
        ? <form className="mt-1 space-y-1" onSubmit={event => { event.preventDefault(); save(); }}>
            <div className="flex flex-wrap items-center gap-1.5">
              <Input autoFocus inputMode="numeric" aria-label={`Quarterly target for ${q.label}`} className="h-10 w-44 text-sm" placeholder="$0" value={draft ? `$${draft}` : ''} onChange={event => { const digits = event.target.value.replace(/[^0-9]/g, ''); setDraft(digits ? Number(digits).toLocaleString('en-AU') : ''); setError(null); }} />
              <Button type="submit" size="sm" className="h-10" disabled={busy} data-testid="save-target">{busy ? 'Saving…' : 'Save target'}</Button>
              <Button type="button" variant="ghost" size="sm" className="h-10" disabled={busy} onClick={() => { setMode('view'); setError(null); }}>Cancel</Button>
            </div>
            {error && <p role="alert" data-testid="target-error" className="text-xs font-semibold text-primary">{error}</p>}
          </form>
        : <p className={`${FF_STAT.number} mt-1 text-3xl ${target === null ? '!text-muted-foreground' : ''}`} data-testid="target-amount">{target === null ? 'Not set' : money(target)}</p>}
      {mode === 'clear' && <div className={`${FF.iconChip} ${FF.amber} !rounded-md mt-2 flex-wrap`} role="alertdialog" aria-label={`Clear the target for ${q.label}`}>
        <span>Clear the {q.label} target of {money(target ?? 0)}?</span>
        <Button size="sm" variant="outline" className="h-8" disabled={busy} data-testid="confirm-clear-target" onClick={() => void run(null)}>{busy ? 'Clearing…' : 'Clear target'}</Button>
        <Button size="sm" variant="ghost" className="h-8" disabled={busy} onClick={() => setMode('view')}>Keep it</Button>
      </div>}
    </div>

    {target !== null
      ? <div className="space-y-1">
          <div className="flex h-2.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={`Pipeline against the ${q.label} target`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, progress.pct ?? 0)}>
            <div className="h-full bg-success" style={{ width: `${settledWidth}%` }} /><div className="h-full bg-warning" style={{ width: `${bookedWidth}%` }} />
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
            <p><span className="ff-head text-xl font-bold tabular-nums" data-testid="target-pct">{progress.pct}%</span> <span className="text-muted-foreground">of target in the pipeline · {progress.settledPct}% settled</span></p>
            <p className="font-semibold tabular-nums" data-testid="target-remaining">{progress.over! > 0 ? <span className="text-success">{money(progress.over!)} over target</span> : progress.remaining === 0 ? <span className="text-success">Target reached</span> : `${money(progress.remaining!)} to go`}</p>
          </div>
        </div>
      : <p className={FF.meta} data-testid="target-none">No target is set for {q.label}, so no percentage is shown.</p>}

    <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3">{stats.map(s => <div key={s.id} className="rounded-md border border-border bg-card px-3 py-2" data-testid={`target-${s.id}`}>
      <dt className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground"><span className={`inline-block h-2 w-2 rounded-full ${s.dot}`} aria-hidden />{s.label}</dt>
      <dd className="ff-head mt-0.5 text-lg font-bold tabular-nums leading-tight">{money(s.value)}</dd><dd className="text-xs text-muted-foreground">{loans(s.count)}</dd>
    </div>)}</dl>
  </div>;
}

/** The quarterly targets: this calendar quarter and the upcoming one, each set, edited and cleared on its own. */
export function TargetSection({ current, upcoming, onChange }: { current: QuarterProgress; upcoming: QuarterProgress; onChange: Change }) {
  return <section aria-label="Quarterly targets" data-testid="target-section" className={`${FF_STAT.card} p-4 space-y-3`}>
    <div className={`${FF.columnHead} flex-wrap`}><h3 className={`${FF.columnTitle} inline-flex items-center gap-1.5`}><Target className={FF_STAT.icon} aria-hidden />Quarterly targets</h3><span className={`${FF.meta} min-w-0`}>Settled plus booked, against the quarter’s target</span></div>
    <div className="grid grid-cols-1 gap-x-8 gap-y-6 lg:grid-cols-2 lg:divide-x lg:divide-border">
      <TargetBlock kind="current" progress={current} onChange={onChange} />
      <div className="min-w-0 lg:pl-8"><TargetBlock kind="upcoming" progress={upcoming} onChange={onChange} /></div>
    </div>
  </section>;
}
