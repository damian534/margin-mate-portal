import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Pencil, Target, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FF, FF_STAT } from '@/lib/ffLook';
import { TARGET_METRICS, pace, quarterActual, reportTarget, type Pace, type ReportLead, type ReportTarget, type TargetMetric } from '@/lib/reports';
import { money, parseTarget, quarterOf, quarterProgress, quarterTarget, type Quarter, type WbRow, type WbTarget } from '@/lib/whiteboard';

type Unit = 'count' | 'money';
const fmt = (unit: Unit, n: number) => (unit === 'money' ? money(n) : Math.round(n).toLocaleString('en-AU'));
interface Measure {
  id: string; label: string; unit: Unit; target: number | null;
  /** The figure the percentage and "to go" are measured on. */
  pct: number | null; remaining: number | null; over: number | null; actualLine: string;
  /** Segments of the bar, as shares of the target. */
  bars: { value: number; tone: string }[];
  pace: Pace; paceWhat: string; save: (amount: number | null) => Promise<boolean>;
}

const PACE_LOOK: Record<string, string> = { ahead: FF.green, met: FF.green, behind: FF.red, missed: FF.red, upcoming: FF.neutral };
function paceWords(m: Measure) {
  const p = m.pace; const expected = fmt(m.unit, p.expected ?? 0); const gap = fmt(m.unit, Math.abs(p.gap ?? 0));
  if (p.state === 'upcoming') return { chip: 'Not started', text: 'This quarter has not started yet.' };
  if (p.state === 'met') return { chip: 'Target met', text: `The quarter finished with ${fmt(m.unit, p.actual)} ${m.paceWhat}.` };
  if (p.state === 'missed') return { chip: 'Target missed', text: `The quarter finished ${fmt(m.unit, (p.target ?? 0) - p.actual)} short on ${m.paceWhat}.` };
  if (p.state === 'ahead') return { chip: 'Ahead of pace', text: `${fmt(m.unit, p.actual)} ${m.paceWhat} against ${expected} expected by today (${p.elapsedPct}% of the quarter gone) — ${gap} ahead.` };
  return { chip: 'Behind pace', text: `${fmt(m.unit, p.actual)} ${m.paceWhat} against ${expected} expected by today (${p.elapsedPct}% of the quarter gone) — ${gap} behind.` };
}

function TargetMeasure({ m, quarter, big, editable }: { m: Measure; quarter: Quarter; big: boolean; editable: boolean }) {
  const [mode, setMode] = useState<'view' | 'edit' | 'clear'>('view');
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (amount: number | null) => { setBusy(true); const ok = await m.save(amount); setBusy(false); if (ok) { setMode('view'); setError(null); } };
  const save = () => { const amount = parseTarget(draft); if (amount === null) { setError('Enter a target above 0.'); return; } void run(amount); };
  const open = () => { setDraft(m.target === null ? '' : Math.round(m.target).toLocaleString('en-AU')); setError(null); setMode('edit'); };
  const words = m.target === null ? null : paceWords(m);
  let used = 0;
  return <div data-testid={`rt-${quarter.year}-${quarter.startMonth}-${m.id}`} className={big ? 'min-w-0 space-y-2 rounded-md border border-border p-3' : 'min-w-0 space-y-1.5 py-2.5 first:pt-0 last:pb-0'}>
    <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
      <div className="min-w-0">
        <p className={FF_STAT.label}>{m.label}</p>
        {mode !== 'edit' && <p className={`${FF_STAT.number} mt-1 ${big ? 'text-2xl' : 'text-base'} ${m.target === null ? '!text-muted-foreground' : ''}`} data-testid="rt-amount">{m.target === null ? 'No target' : fmt(m.unit, m.target)}</p>}
      </div>
      {mode === 'view' && editable && (m.target === null
        ? <Button size="sm" variant="outline" className="h-8" data-testid="rt-set" onClick={open}><Target className="mr-1.5 h-3.5 w-3.5" aria-hidden />Set target</Button>
        : <div className="flex items-center gap-0.5">
            <Button variant="ghost" size="sm" className="h-8 px-2" data-testid="rt-edit" aria-label={`Edit the ${m.label} target for ${quarter.label}`} onClick={open}><Pencil className="h-3.5 w-3.5" aria-hidden /></Button>
            <Button variant="ghost" size="sm" className="h-8 px-2 text-muted-foreground" data-testid="rt-clear" aria-label={`Clear the ${m.label} target for ${quarter.label}`} onClick={() => setMode('clear')}><X className="h-3.5 w-3.5" aria-hidden /></Button>
          </div>)}
    </div>
    {mode === 'edit' && <form className="space-y-1" onSubmit={event => { event.preventDefault(); save(); }}>
      <Input autoFocus inputMode="numeric" aria-label={`${m.label} target for ${quarter.label}`} className="h-9 w-full text-sm" placeholder={m.unit === 'money' ? '$0' : '0'} value={draft ? `${m.unit === 'money' ? '$' : ''}${draft}` : ''}
        onChange={event => { const digits = event.target.value.replace(/[^0-9]/g, ''); setDraft(digits ? Number(digits).toLocaleString('en-AU') : ''); setError(null); }} />
      <div className="flex flex-wrap gap-1.5"><Button type="submit" size="sm" className="h-8" disabled={busy} data-testid="rt-save">{busy ? 'Saving…' : 'Save target'}</Button><Button type="button" variant="ghost" size="sm" className="h-8" disabled={busy} onClick={() => setMode('view')}>Cancel</Button></div>
      {error && <p role="alert" data-testid="rt-error" className="text-xs font-semibold text-primary">{error}</p>}
    </form>}
    {mode === 'clear' && <div className={`${FF.iconChip} ${FF.amber} !rounded-md flex-wrap`} role="alertdialog" aria-label={`Clear the ${m.label} target for ${quarter.label}`}>
      <span>Clear this target of {fmt(m.unit, m.target ?? 0)}?</span>
      <Button size="sm" variant="outline" className="h-8" disabled={busy} data-testid="rt-confirm-clear" onClick={() => void run(null)}>{busy ? 'Clearing…' : 'Clear target'}</Button>
      <Button size="sm" variant="ghost" className="h-8" disabled={busy} onClick={() => setMode('view')}>Keep it</Button>
    </div>}
    {m.target === null
      ? <p className={FF.meta} data-testid="rt-empty">{m.actualLine}. {editable ? 'Set a target to see progress and pace.' : 'No target has been set.'}</p>
      : <>
          <div className={`flex ${big ? 'h-2.5' : 'h-1.5'} overflow-hidden rounded-full bg-muted`} role="progressbar" aria-label={`${m.label} against the ${quarter.label} target`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, m.pct ?? 0)}>
            {m.bars.map((b, i) => { const width = Math.max(0, Math.min(100 - used, (b.value / m.target!) * 100)); used += width; return <div key={i} className={`h-full ${b.tone}`} style={{ width: `${width}%` }} />; })}
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
            <p><span className={`ff-head font-bold tabular-nums ${big ? 'text-xl' : 'text-sm'}`} data-testid="rt-pct">{m.pct}%</span> <span className="text-muted-foreground">of target</span></p>
            <p className="font-semibold tabular-nums" data-testid="rt-remaining">{m.over! > 0 ? <span className="text-success">{fmt(m.unit, m.over!)} over target</span> : m.remaining === 0 ? <span className="text-success">Target reached</span> : `${fmt(m.unit, m.remaining!)} to go`}</p>
          </div>
          <p className={FF.meta}>{m.actualLine}</p>
          <p className="flex flex-wrap items-center gap-1.5 text-xs"><span className={`${FF.chip} ${PACE_LOOK[m.pace.state] ?? FF.neutral}`} data-testid="rt-pace">{words!.chip}</span>{big && <span className="text-muted-foreground" data-testid="rt-pace-text">{words!.text}</span>}</p>
        </>}
  </div>;
}

export interface ReportTargetsProps {
  leads: ReportLead[]; rows: WbRow[]; settlementTargets: WbTarget[]; targets: ReportTarget[]; quarters: Quarter[]; fyLabel: string; today: string;
  /** False for staff who may read, but not save, lead and lodgement targets. Settlement targets stay editable. */
  editable?: boolean; settlementsHref?: string | null; loading?: boolean;
  onChange: (metric: TargetMetric, quarter: Quarter, amount: number | null) => Promise<boolean>;
  /** The Settlements quarterly-target save itself, so the settlement target here and there is one and the same. */
  onSettlementChange: (quarter: Quarter, amount: number | null) => Promise<boolean>;
}

/** Quarterly targets for leads, lodgements and settlements: the current quarter large, the year's other quarters beneath it. */
export function ReportTargets({ leads, rows, settlementTargets, targets, quarters, fyLabel, today, editable = true, settlementsHref, loading, onChange, onSettlementChange }: ReportTargetsProps) {
  const now = quarterOf(today);
  const lead = quarters.find(q => q.from === now.from) ?? null;
  const measures = (q: Quarter): Measure[] => {
    const own = TARGET_METRICS.map<Measure>(t => {
      const actual = quarterActual(leads, t.key, q); const p = pace(actual, reportTarget(targets, t.key, q), q, today);
      return { id: t.key, label: t.label, unit: t.unit, target: p.target, pct: p.pct, remaining: p.remaining, over: p.over, pace: p, paceWhat: t.noun,
        actualLine: `${fmt(t.unit, actual)} ${t.key === 'leads' ? (actual === 1 ? 'new lead' : 'new leads') : t.key === 'lodgements' ? (actual === 1 ? 'deal lodged' : 'deals lodged') : 'lodged'} in ${q.label}`,
        bars: [{ value: actual, tone: 'bg-foreground' }], save: amount => onChange(t.key, q, amount) };
    });
    const s = quarterProgress(rows, q, quarterTarget(settlementTargets, q));
    const settlement: Measure = { id: 'settlements', label: 'Settlements ($)', unit: 'money', target: s.target, pct: s.pct, remaining: s.remaining, over: s.over, pace: pace(s.settledValue, s.target, q, today), paceWhat: 'settled',
      actualLine: `${money(s.settledValue)} settled + ${money(s.bookedValue)} booked + ${money(s.estimatedValue)} estimated = ${money(s.value)} (${s.count} ${s.count === 1 ? 'loan' : 'loans'})`,
      bars: [{ value: s.settledValue, tone: 'bg-success' }, { value: s.bookedValue, tone: 'bg-warning' }, { value: s.estimatedValue, tone: 'bg-muted-foreground/50' }], save: amount => onSettlementChange(q, amount) };
    return [...own, settlement];
  };
  const card = (q: Quarter, big: boolean) => <section key={q.from} aria-label={`${q.label} targets`} data-testid={`rt-quarter-${q.year}-${q.startMonth}`} data-current={q.from === now.from} className={`${FF_STAT.card} min-w-0 p-4 ${big ? 'space-y-3 !border-foreground' : 'space-y-1'}`}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><p className="ff-eyebrow">Q{quarters.indexOf(q) + 1} · {fyLabel}</p><p className={`ff-head font-bold leading-tight ${big ? 'text-xl' : 'text-base'}`}>{q.label}</p></div>
      {q.from === now.from && <span className={`${FF.chip} ${FF.red}`} data-testid="rt-current">Current quarter</span>}
    </div>
    <div className={big ? 'grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4' : 'divide-y divide-border'}>{measures(q).map(m => <TargetMeasure key={m.id} m={m} quarter={q} big={big} editable={m.id === 'settlements' || editable} />)}</div>
  </section>;
  return <section className="space-y-3" data-testid="report-targets" aria-label="Targets">
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div>
        <h2 className="ff-head text-lg font-bold">Targets — {fyLabel}</h2>
        <p className={FF.pageLead}>By quarter. Leads and lodgements count what came in and what was lodged in the quarter. The settlement target is the same one as in Settlements: its percentage counts settled plus pipeline, and its pace counts settled only.</p>
        {!editable && <p className="mt-1 text-xs font-medium text-muted-foreground" data-testid="rt-read-only">Lead and lodgement targets are read-only for staff. Settlement targets can still be edited.</p>}
      </div>
      {settlementsHref && <Button asChild variant="outline" size="sm" className="h-9"><Link to={settlementsHref}>Settlements targets<ArrowRight className="ml-1.5 h-3.5 w-3.5" aria-hidden /></Link></Button>}
    </div>
    {loading ? <p className="py-10 text-center text-sm text-muted-foreground">Loading targets…</p> : <>
      {lead && card(lead, true)}
      <div className={`grid grid-cols-1 gap-3 md:grid-cols-2 ${lead ? 'xl:grid-cols-3' : 'xl:grid-cols-4'}`}>{quarters.filter(q => q !== lead).map(q => card(q, false))}</div>
    </>}
  </section>;
}
