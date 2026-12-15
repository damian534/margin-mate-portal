import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Pencil, Target, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FF, FF_STAT } from '@/lib/ffLook';
import { useWhiteboard } from '@/hooks/useWhiteboard';
import type { whiteboardApi } from '@/lib/whiteboardApi';
import { loans } from '@/components/settlements/TopPanels';
import { fyEndYear, fyLabel, fyQuarters, money, parseTarget, quarterOf, quarterProgress, quarterTarget, todayIso, yearProgress, type Against, type Quarter, type QuarterProgress, type Split } from '@/lib/whiteboard';

type Change = (quarter: Quarter, amount: number | null) => Promise<boolean>;
const ROWS: { id: string; label: string; count: keyof Split; value: keyof Split; dot: string; strong?: boolean }[] = [
  { id: 'settled', label: 'Settled', count: 'settledCount', value: 'settledValue', dot: 'bg-success' },
  { id: 'booked', label: 'Booked', count: 'bookedCount', value: 'bookedValue', dot: 'bg-warning' },
  { id: 'estimated', label: 'Estimated', count: 'estimatedCount', value: 'estimatedValue', dot: 'bg-muted-foreground/50' },
  { id: 'pipeline', label: 'Pipeline', count: 'pipelineCount', value: 'pipelineValue', dot: 'bg-transparent' },
  { id: 'total', label: 'Total', count: 'count', value: 'value', dot: 'bg-foreground', strong: true },
];

/** Settled, booked and estimated as one bar against the target; with no target there is no bar and no percentage. */
function Progress({ label, p }: { label: string; p: Split & Against }) {
  if (p.target === null) return <p className={FF.meta} data-testid="target-none">No target is set for {label}, so no percentage is shown.</p>;
  const width = (value: number, used: number) => Math.max(0, Math.min(100 - used, (value / p.target!) * 100));
  const settled = width(p.settledValue, 0); const booked = width(p.bookedValue, settled); const estimated = width(p.estimatedValue, settled + booked);
  return <div className="space-y-1">
    <div className="flex h-2.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={`Settled plus pipeline against the ${label} target`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, p.pct ?? 0)}>
      <div className="h-full bg-success" style={{ width: `${settled}%` }} /><div className="h-full bg-warning" style={{ width: `${booked}%` }} /><div className="h-full bg-muted-foreground/50" style={{ width: `${estimated}%` }} />
    </div>
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
      <p><span className="ff-head text-xl font-bold tabular-nums" data-testid="target-pct">{p.pct}%</span> <span className="text-xs text-muted-foreground">of target · {p.settledPct}% settled</span></p>
      <p className="font-semibold tabular-nums" data-testid="target-remaining">{p.over! > 0 ? <span className="text-success">{money(p.over!)} over target</span> : p.remaining === 0 ? <span className="text-success">Target reached</span> : `${money(p.remaining!)} to go`}</p>
    </div>
  </div>;
}
function Figures({ p }: { p: Split }) {
  return <dl className="divide-y divide-border rounded-md border border-border text-xs">{ROWS.map(r => <div key={r.id} data-testid={`target-${r.id}`} className={`flex items-center justify-between gap-2 px-2.5 py-1.5 ${r.strong ? 'bg-muted font-bold' : ''}`}>
    <dt className="flex min-w-0 items-center gap-1.5"><span className={`inline-block h-2 w-2 shrink-0 rounded-full ${r.dot}`} aria-hidden />{r.label}</dt>
    <dd className="text-right tabular-nums"><span className="whitespace-nowrap font-normal text-muted-foreground">{loans(p[r.count])} · </span><span className="whitespace-nowrap font-semibold">{money(p[r.value])}</span></dd>
  </div>)}</dl>;
}

function QuarterCard({ index, fy, current, progress, onChange }: { index: number; fy: number; current: boolean; progress: QuarterProgress; onChange: Change }) {
  const { quarter: q, target } = progress;
  const [mode, setMode] = useState<'view' | 'edit' | 'clear'>('view');
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (amount: number | null) => { setBusy(true); const ok = await onChange(q, amount); setBusy(false); if (ok) { setMode('view'); setError(null); } };
  const save = () => { const amount = parseTarget(draft); if (amount === null) { setError(target === null ? 'Enter a target above $0.' : 'Enter a target above $0, or use Clear to remove it.'); return; } void run(amount); };
  return <section aria-label={`${q.label} target`} data-testid={`quarter-${q.year}-${q.startMonth}`} data-current={current} className={`${FF_STAT.card} min-w-0 p-4 space-y-3 ${current ? '!border-foreground ring-2 ring-primary' : ''}`}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><p className="ff-eyebrow">Q{index + 1} · {fyLabel(fy)}</p><p className="ff-head text-lg font-bold leading-tight" data-testid="target-quarter">{q.label}</p></div>
      {current && <span className={`${FF.chip} ${FF.red}`} data-testid="current-quarter">Current quarter</span>}
    </div>
    <div>
      <p className={FF_STAT.label}>Quarterly target</p>
      {mode === 'edit'
        ? <form className="mt-1 space-y-1" onSubmit={event => { event.preventDefault(); save(); }}>
            <Input autoFocus inputMode="numeric" aria-label={`Quarterly target for ${q.label}`} className="h-10 w-full text-sm" placeholder="$0" value={draft ? `$${draft}` : ''} onChange={event => { const digits = event.target.value.replace(/[^0-9]/g, ''); setDraft(digits ? Number(digits).toLocaleString('en-AU') : ''); setError(null); }} />
            <div className="flex flex-wrap gap-1.5"><Button type="submit" size="sm" className="h-9" disabled={busy} data-testid="save-target">{busy ? 'Saving…' : 'Save target'}</Button><Button type="button" variant="ghost" size="sm" className="h-9" disabled={busy} onClick={() => { setMode('view'); setError(null); }}>Cancel</Button></div>
            {error && <p role="alert" data-testid="target-error" className="text-xs font-semibold text-primary">{error}</p>}
          </form>
        : <p className={`${FF_STAT.number} mt-1 text-2xl ${target === null ? '!text-muted-foreground' : ''}`} data-testid="target-amount">{target === null ? 'Not set' : money(target)}</p>}
      {mode === 'view' && <div className="mt-1.5 flex flex-wrap items-center gap-1">
        {target === null
          ? <Button size="sm" variant={current ? 'default' : 'outline'} className="h-8" data-testid="set-target" onClick={() => { setDraft(''); setError(null); setMode('edit'); }}><Target className="w-3.5 h-3.5 mr-1.5" aria-hidden />Set quarterly target</Button>
          : <><Button variant="outline" size="sm" className="h-8" data-testid="edit-target" onClick={() => { setDraft(Math.round(target).toLocaleString('en-AU')); setError(null); setMode('edit'); }}><Pencil className="w-3.5 h-3.5 mr-1.5" aria-hidden />Edit</Button>
              <Button variant="ghost" size="sm" className="h-8 text-muted-foreground" data-testid="clear-target" onClick={() => setMode('clear')}><X className="w-3.5 h-3.5 mr-1" aria-hidden />Clear</Button></>}
      </div>}
      {mode === 'clear' && <div className={`${FF.iconChip} ${FF.amber} !rounded-md mt-2 flex-wrap`} role="alertdialog" aria-label={`Clear the target for ${q.label}`}>
        <span>Clear the {q.label} target of {money(target ?? 0)}?</span>
        <Button size="sm" variant="outline" className="h-8" disabled={busy} data-testid="confirm-clear-target" onClick={() => void run(null)}>{busy ? 'Clearing…' : 'Clear target'}</Button>
        <Button size="sm" variant="ghost" className="h-8" disabled={busy} onClick={() => setMode('view')}>Keep it</Button>
      </div>}
    </div>
    <Progress label={q.label} p={progress} />
    <Figures p={progress} />
  </section>;
}

/** The Quarterly Targets tab: the four quarters of a financial year side by side, each with its own target, and the year added up. */
export function TargetsTab({ api, today = todayIso() }: { api?: typeof whiteboardApi; today?: string }) {
  const wb = useWhiteboard(api, today);
  const [params, setParams] = useSearchParams();
  const asked = Number(params.get('fy'));
  const fy = Number.isInteger(asked) && asked >= 2000 && asked <= 2100 ? asked : fyEndYear(today);
  const setFy = (year: number) => setParams(prev => { const next = new URLSearchParams(prev); if (year === fyEndYear(today)) next.delete('fy'); else next.set('fy', String(year)); return next; }, { replace: true });
  const quarters = useMemo(() => fyQuarters(fy).map(q => quarterProgress(wb.rows, q, quarterTarget(wb.targets, q))), [fy, wb.rows, wb.targets]);
  const year = useMemo(() => yearProgress(fy, quarters), [fy, quarters]);
  const now = quarterOf(today);

  if (!wb.brokerId) return <p className={FF.empty}>No brokerage is linked to this sign-in, so there are no targets to show.</p>;
  if (wb.error) return <div className={`${FF.card} text-sm`} role="alert"><p className="font-semibold">The targets couldn’t be loaded.</p><Button variant="outline" size="sm" className="mt-2" onClick={() => void wb.refetch()}>Try again</Button></div>;
  return <div className="space-y-4" data-testid="targets-tab">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h2 className={FF.pageTitle}>Quarterly targets</h2><p className={FF.pageLead}>Settled = the loan settled in the quarter. Pipeline = not yet settled, with a projected date in the quarter: Booked at Pending Settlement, otherwise Estimated. Total = settled + pipeline. One row per deal.</p></div>
      <div className="flex items-center gap-1">
        <Button variant="outline" size="icon" className="h-9 w-9" aria-label="Previous financial year" onClick={() => setFy(fy - 1)}><ChevronLeft className="w-4 h-4" /></Button>
        <span className="ff-head min-w-[11rem] px-2 text-center text-sm font-bold" data-testid="fy-label" aria-live="polite">{fyLabel(fy)} (Jul {fy - 1} – Jun {fy})</span>
        <Button variant="outline" size="icon" className="h-9 w-9" aria-label="Next financial year" onClick={() => setFy(fy + 1)}><ChevronRight className="w-4 h-4" /></Button>
        {fy !== fyEndYear(today) && <Button variant="ghost" size="sm" className="h-9" onClick={() => setFy(fyEndYear(today))}>This year</Button>}
      </div>
    </div>
    {wb.isLoading ? <p className="py-16 text-center text-muted-foreground">Loading targets…</p> : <>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4" data-testid="quarter-cards">
        {quarters.map((p, i) => <QuarterCard key={`${p.quarter.year}-${p.quarter.startMonth}`} index={i} fy={fy} current={p.quarter.from === now.from} progress={p} onChange={wb.changeTarget} />)}
      </div>
      <section aria-label={`${year.label} total`} data-testid="year-total" className={`${FF_STAT.card} p-4 space-y-3`}>
        <div className={`${FF.columnHead} flex-wrap`}><h3 className={`${FF.columnTitle} inline-flex items-center gap-1.5`}><Target className={FF_STAT.icon} aria-hidden />{year.label} total — all four quarters</h3><span className={`${FF.meta} min-w-0`} data-testid="year-note">{year.targetsSet === 4 ? 'Year target = the four quarterly targets added up' : year.targetsSet === 0 ? 'No quarterly target is set for this year' : `Year target = the ${year.targetsSet} quarterly ${year.targetsSet === 1 ? 'target' : 'targets'} set so far (${year.targetsSet} of 4 quarters)`}</span></div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] lg:items-start">
          <div className="space-y-3"><div><p className={FF_STAT.label}>Year target</p><p className={`${FF_STAT.number} mt-1 text-3xl ${year.target === null ? '!text-muted-foreground' : ''}`} data-testid="year-target">{year.target === null ? 'Not set' : money(year.target)}</p></div><Progress label={year.label} p={year} /></div>
          <Figures p={year} />
        </div>
      </section>
    </>}
  </div>;
}
