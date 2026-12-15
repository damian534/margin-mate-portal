import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, ArrowDown, ArrowUp, Check, Download, Loader2, Pencil, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FF, FF_STAT } from '@/lib/ffLook';
import { whiteboardApi, type WhiteboardData } from '@/lib/whiteboardApi';
import { MonthPanel, QuarterPanel, StatusChip } from '@/components/settlements/TopPanels';
import { ProjectedDate } from '@/components/settlements/DateEdit';
import { PeriodControls, usePeriod } from '@/components/settlements/PeriodControls';
import { useWhiteboard } from '@/hooks/useWhiteboard';
import {
  FILTERS, MANUAL_STATUSES, manualForm, manualPatch, applyView, inPeriod, matchesFilter, missingTicks, money, monthView,
  sourceBreakdown, tickLabel, tickPatch, toCsv, todayIso, totals, upcomingQuarter, viewTitle,
  type ManualForm, type TickKey, type TickPatch, type WbFilter, type WbRow, type WbSort,
} from '@/lib/whiteboard';

const TH = 'sticky top-0 z-20 whitespace-nowrap bg-foreground px-2.5 py-2 text-left text-[11px] font-bold uppercase tracking-wider text-background';
const TD = 'whitespace-nowrap border-b border-border px-2.5 py-1.5 align-middle';
const dash = (value: string | null) => value || '—';

export interface WhiteboardProps { api?: typeof whiteboardApi; today?: string }

/** The Settlements Whiteboard: one brokerage's settlements for a period, straight from its deals. Its writes are checklist ticks, corrections to hand-entered rows and a not-yet-settled loan's projected settlement date. */
export function Whiteboard({ api = whiteboardApi, today = todayIso() }: WhiteboardProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data, isLoading, error, refetch, queryKey, brokerId, isPreviewMode, built, brokerName, changeDate } = useWhiteboard(api, today);
  const { params, mode, anchor, period, set } = usePeriod(today);

  const filter = (FILTERS.some(f => f.key === params.get('f')) ? params.get('f') : 'all') as WbFilter;
  const sort = (['date_asc', 'date_desc', 'amount_desc', 'amount_asc'].includes(params.get('s') || '') ? params.get('s') : 'date_asc') as WbSort;
  const search = params.get('q') || '';

  const periodRows = useMemo(() => built.rows.filter(r => inPeriod(r.date, period)), [built, period]);
  const shown = useMemo(() => applyView(periodRows, { search, filter, sort }), [periodRows, search, filter, sort]);
  const sums = useMemo(() => totals(periodRows), [periodRows]);
  // Always from today, whatever period, search or filter the grid is on.
  const thisMonth = useMemo(() => monthView(built.rows, today), [built, today]);
  const nextQuarter = useMemo(() => upcomingQuarter(built.rows, today), [built, today]);
  const sources = useMemo(() => sourceBreakdown(periodRows), [periodRows]);
  const narrowed = shown.length !== periodRows.length;

  const [saving, setSaving] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'saved' | 'error'; text: string } | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const pendingJump = useRef<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; name: string; form: ManualForm; error: string | null; busy: boolean } | null>(null);
  const editManual = (row: WbRow) => { const found = data?.settlements.find(s => s.id === row.id); if (found && !found.lead_id) setEditing({ id: row.id, name: row.name, form: manualForm(found), error: null, busy: false }); };
  const saveManual = async () => {
    if (!editing) return;
    const checked = manualPatch(editing.form);
    if ('error' in checked) { setEditing({ ...editing, error: checked.error }); return; }
    setEditing({ ...editing, error: null, busy: true });
    try {
      if (!isPreviewMode) await api.saveManual(editing.id, checked.patch);
      queryClient.setQueryData<WhiteboardData>(queryKey, old => old && { ...old, settlements: old.settlements.map(s => s.id === editing.id && !s.lead_id ? { ...s, ...checked.patch } : s) });
      toast.success(`Settlement for ${checked.patch.client_name} updated${isPreviewMode ? ' (sample — not saved)' : ''}`);
      setEditing(null);
    } catch (cause) {
      console.error(cause);
      setEditing(current => current && { ...current, busy: false, error: 'Not saved. Nothing was changed — please try again.' });
    }
  };

  const patchSettlement = (id: string, patch: TickPatch) => queryClient.setQueryData<WhiteboardData>(queryKey, old => old && { ...old, settlements: old.settlements.map(s => s.id === id ? { ...s, ...patch } : s) });
  const saveTick = async (row: WbRow, key: TickKey, value: boolean, date?: string | null) => {
    const patch = tickPatch(key, value, today, date);
    const before = queryClient.getQueryData<WhiteboardData>(queryKey);
    const what = `${tickLabel(key)} ${value ? 'ticked' : 'unticked'} for ${row.name}`;
    setSaving(`${row.id}:${key}`); setFeedback(null);
    patchSettlement(row.id, patch);
    try {
      if (!isPreviewMode) await api.saveTick(row.id, patch);
      setFeedback({ kind: 'saved', text: isPreviewMode ? `${what} (sample — not saved)` : `Saved — ${what}` });
    } catch (cause) {
      console.error(cause);
      queryClient.setQueryData(queryKey, before);
      setFeedback({ kind: 'error', text: `Not saved — ${tickLabel(key)} for ${row.name}. Please try again.` });
      toast.error(`Couldn't save the tick for ${row.name}`, { description: 'Nothing was changed. Please try again.' });
    } finally { setSaving(null); }
  };
  const openDeal = (row: WbRow) => {
    if (!row.leadId) { editManual(row); return; }
    navigate(`/admin?lead=${row.leadId}${isPreviewMode ? '&preview=true' : ''}`);
  };
  const jumpTo = (row: WbRow) => { pendingJump.current = row.id; set({ p: 'month', d: row.date, f: null, q: null }); setHighlight(row.id); };
  // Arriving from the Needs attention tab: show and light up the loan it named.
  const wanted = params.get('hl');
  useEffect(() => { if (!wanted) return; pendingJump.current = wanted; setHighlight(wanted); set({ hl: null }); }, [wanted]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!highlight) return;
    const target = pendingJump.current === highlight ? document.getElementById(`wb-row-${highlight}`) : null;
    if (target) { pendingJump.current = null; target.scrollIntoView?.({ block: 'center', behavior: 'smooth' }); }
    const timer = setTimeout(() => setHighlight(null), 4000);
    return () => clearTimeout(timer);
  }, [highlight, shown]);

  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob([`\ufeff${toCsv(shown)}`], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url; link.download = `whiteboard-${period.from}-to-${period.to}.csv`;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success(`Exported ${shown.length} ${shown.length === 1 ? 'settlement' : 'settlements'}`, { description: narrowed ? 'Only the rows currently showing in the grid.' : period.label });
  };
  const sortBy = (kind: 'date' | 'amount') => set({ s: kind === 'date' ? (sort === 'date_asc' ? 'date_desc' : null) : (sort === 'amount_desc' ? 'amount_asc' : 'amount_desc') });
  const sortIcon = (kind: 'date' | 'amount') => !sort.startsWith(kind) ? null : sort.endsWith('asc') ? <ArrowUp className="w-3 h-3" aria-hidden /> : <ArrowDown className="w-3 h-3" aria-hidden />;

  if (!brokerId) return <p className={FF.empty}>No brokerage is linked to this sign-in, so there are no settlements to show.</p>;
  if (error) return <div className={`${FF.card} text-sm`} role="alert"><p className="font-semibold">The settlements couldn’t be loaded.</p><Button variant="outline" size="sm" className="mt-2" onClick={() => void refetch()}>Try again</Button></div>;

  const tickCell = (row: WbRow, key: TickKey) => {
    const on = row.ticks[key]; const busy = saving === `${row.id}:${key}`;
    return <button type="button" role="checkbox" aria-checked={on} aria-label={`${tickLabel(key)} for ${row.name}`} data-testid={`tick-${key}`} disabled={busy || row.virtual} title={row.virtual ? 'This deal has no settlement row yet, so there is nothing to tick' : undefined}
      onClick={event => { event.stopPropagation(); void saveTick(row, key, !on); }}
      className={`inline-flex h-7 w-7 sm:h-6 sm:w-6 items-center justify-center rounded border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${on ? 'border-success bg-success text-success-foreground' : 'border-border bg-card hover:border-foreground'}`}>
      {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> : on ? <Check className="w-3.5 h-3.5" aria-hidden /> : null}
    </button>;
  };

  return <div className="space-y-4" data-testid="whiteboard">
    <div><h2 className={FF.pageTitle} data-testid="whiteboard-title">{viewTitle(brokerName)}</h2><p className={FF.pageLead}>Every deal with a settlement date, straight from the deal. Ticks are saved here, and the projected date of a loan that has not settled can be changed (it updates the deal). A row entered by hand (pencil) can also be corrected.</p></div>

    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 lg:items-start" data-testid="coming-panels">
      <MonthPanel view={thisMonth} today={today} onOpen={jumpTo} onDate={changeDate} />
      <QuarterPanel coming={nextQuarter} today={today} onOpen={jumpTo} onDate={changeDate} />
    </div>

    <div className="flex flex-wrap items-end justify-between gap-3 pt-2">
      <div className="min-w-0"><h3 className={FF.columnTitle}>Whiteboard grid</h3><p className={FF.meta}>The period chosen here sets the grid, its totals and the lead sources. The panels above always count from today.</p></div>
      <PeriodControls mode={mode} anchor={anchor} period={period} today={today} set={set} />
    </div>

    <section aria-label={`Totals for ${period.label}`} className="grid grid-cols-2 lg:grid-cols-4 gap-2" data-testid="totals">
      {[{ id: 'loans', label: 'Loans', n: sums.count, v: null as number | null }, { id: 'value', label: 'Total value', n: null as number | null, v: sums.value }, { id: 'settled', label: 'Settled', n: sums.settledCount, v: sums.settledValue }, { id: 'to-settle', label: 'Still to settle', n: sums.toSettleCount, v: sums.toSettleValue }].map(tile =>
        <div key={tile.id} className={`${FF_STAT.card} p-3`} data-testid={`total-${tile.id}`}>
          <p className={FF_STAT.label}>{tile.label}</p>
          <p className={`${FF_STAT.number} mt-1 text-2xl`}>{tile.n !== null ? tile.n : money(tile.v ?? 0)}</p>
          <p className={FF_STAT.note}>{tile.n !== null && tile.v !== null ? money(tile.v) : period.label}</p>
        </div>)}
    </section>

    <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-[10rem] flex-1"><Search className={FF.searchIcon} aria-hidden /><Input className={`${FF.search} !h-10`} aria-label="Search by client, lender or address" placeholder="Search client, lender or address…" value={search} onChange={event => set({ q: event.target.value || null })} /></div>
      <div role="group" aria-label="Filter" className={`${FF.viewGroup} max-w-full flex-wrap`}>{FILTERS.map(f => <button key={f.key} type="button" title={f.key === 'booked' ? 'Not yet settled: booked and estimated' : undefined} aria-pressed={filter === f.key} data-testid={`filter-${f.key}`} onClick={() => set({ f: f.key === 'all' ? null : f.key })} className={`${FF.viewButton} ${filter === f.key ? FF.viewOn : FF.viewOff}`}>{f.label}<span className="tabular-nums opacity-80">{periodRows.filter(r => matchesFilter(r, f.key)).length}</span></button>)}</div>
      <Button variant="outline" className="h-10" data-testid="export-csv" disabled={!shown.length} onClick={exportCsv}><Download className="w-4 h-4 mr-1.5" />Export CSV</Button>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs" aria-live="polite">
      <p data-testid="narrow-note" className={narrowed ? `${FF.iconChip} ${FF.amber} !rounded-md` : 'text-muted-foreground'}>
        {narrowed ? <>Showing {shown.length} of {periodRows.length} — your search or filter narrows the grid and the export only. The totals above still cover all of {period.label}. <button type="button" className="font-bold underline" onClick={() => set({ q: null, f: null })}>Clear</button></> : `${periodRows.length} ${periodRows.length === 1 ? 'settlement' : 'settlements'} in ${period.label} — the totals above match this grid.`}
        {!narrowed && built.hidden.lost + built.hidden.parked > 0 && ` Not shown: ${built.hidden.lost + built.hidden.parked} unsettled ${built.hidden.lost + built.hidden.parked === 1 ? 'deal' : 'deals'} sitting in Lost or Parked with a settlement date.`}
      </p>
      {feedback && <p data-testid="tick-feedback" role="status" className={`${FF.iconChip} ${feedback.kind === 'saved' ? FF.green : FF.red} !rounded-md`}>{feedback.kind === 'saved' ? <Check className="w-3 h-3" aria-hidden /> : <AlertTriangle className="w-3 h-3" aria-hidden />}{feedback.text}</p>}
    </div>

    <div className="ff-card max-h-[70vh] overflow-auto" data-testid="grid-scroll">
      <table className="w-full border-separate border-spacing-0 text-xs" data-testid="grid">
        <thead><tr>
          <th scope="col" className={`${TH} sm:left-0 z-30 min-w-[9rem] sm:min-w-[11rem]`}>Name</th>
          <th scope="col" className={TH} aria-sort={sort === 'date_asc' ? 'ascending' : sort === 'date_desc' ? 'descending' : 'none'}><button type="button" data-testid="sort-date" className="inline-flex items-center gap-1 uppercase tracking-wider hover:underline" onClick={() => sortBy('date')}>Settlement date{sortIcon('date')}</button></th>
          <th scope="col" className={TH}>Status</th>
          <th scope="col" className={`${TH} text-right`} aria-sort={sort === 'amount_asc' ? 'ascending' : sort === 'amount_desc' ? 'descending' : 'none'}><button type="button" data-testid="sort-amount" className="inline-flex items-center gap-1 uppercase tracking-wider hover:underline" onClick={() => sortBy('amount')}>Loan amount{sortIcon('amount')}</button></th>
          <th scope="col" className={`${TH} text-right`}>Pending approval</th>
          <th scope="col" className={`${TH} text-center`}>Pre-settle check</th>
          <th scope="col" className={TH}>Lender</th><th scope="col" className={TH}>Application type</th><th scope="col" className={TH}>Lead source</th><th scope="col" className={TH}>Contact</th>
          <th scope="col" className={TH}>Discharge &amp; date to OFI</th>
          <th scope="col" className={TH}>Security address</th>
          <th scope="col" className={`${TH} text-center`}>Referrer paid</th><th scope="col" className={`${TH} text-center`}>Commission paid</th>
          <th scope="col" className={TH}>Broker</th><th scope="col" className={TH}>Lending assistant</th>
        </tr></thead>
        <tbody>
          {isLoading && <tr><td colSpan={16} className="px-3 py-10 text-center text-muted-foreground">Loading settlements…</td></tr>}
          {!isLoading && shown.length === 0 && <tr><td colSpan={16} className="px-3 py-10 text-center text-muted-foreground" data-testid="grid-empty">{periodRows.length ? 'No settlement in this period matches your search or filter.' : `No settlements booked or settled in ${period.label}. Put a settlement date on a deal and it appears here.`}</td></tr>}
          {shown.map(row => {
            const lit = highlight === row.id; const missing = missingTicks(row); const bg = lit ? 'bg-warning/25' : 'bg-card group-hover:bg-muted';
            return <tr key={row.id} id={`wb-row-${row.id}`} data-testid="grid-row" data-highlight={lit} className="group cursor-pointer" onClick={() => openDeal(row)}>
              <th scope="row" className={`${TD} ${bg} sm:sticky sm:left-0 z-10 max-w-[15rem] border-r text-left font-semibold`}>
                <button type="button" className="max-w-[calc(100%-2.75rem)] truncate align-middle text-left hover:underline underline-offset-4 focus-visible:outline-none focus-visible:underline" title={row.leadId ? `Open the deal for ${row.name}` : `${row.name} — entered by hand: opens its details to edit`} data-testid="row-name" onClick={event => { event.stopPropagation(); openDeal(row); }}>{row.name}</button>
                {!row.leadId && <button type="button" data-testid="edit-manual" aria-label={`Edit the hand-entered settlement for ${row.name}`} title="Entered by hand — edit its details" className="ml-1 inline-flex h-7 w-7 sm:h-5 sm:w-5 items-center justify-center rounded align-middle text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={event => { event.stopPropagation(); editManual(row); }}><Pencil className="w-3 h-3" aria-hidden /></button>}
                {missing.length > 0 && <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-warning align-middle" title={`Missing: ${missing.map(tickLabel).join(', ')}`} aria-label={`${missing.length} ticks missing`} />}
              </th>
              <td className={`${TD} ${bg}`}><ProjectedDate row={row} onChange={changeDate} /></td>
              <td className={`${TD} ${bg}`}><StatusChip row={row} /></td>
              <td className={`${TD} ${bg} text-right font-semibold tabular-nums`}>{row.amount ? money(row.amount) : '—'}</td>
              <td className={`${TD} ${bg} text-right tabular-nums`}>{row.pendingApproval === null ? '—' : money(row.pendingApproval)}</td>
              <td className={`${TD} ${bg} text-center`}>{tickCell(row, 'pre_settlement_check_completed')}</td>
              <td className={`${TD} ${bg}`}>{dash(row.lender)}</td><td className={`${TD} ${bg}`}>{dash(row.applicationType)}</td><td className={`${TD} ${bg}`}>{dash(row.source)}</td><td className={`${TD} ${bg}`}>{dash(row.contact)}</td>
              <td className={`${TD} ${bg}`}><span className="inline-flex items-center gap-1.5">{tickCell(row, 'discharge_completed')}
                {row.ticks.discharge_completed && <input type="date" aria-label={`Date the discharge for ${row.name} was submitted to OFI`} data-testid="discharge-date" className="h-7 sm:h-6 rounded border border-border bg-card px-1 text-xs tabular-nums" value={row.dischargeDate || ''} onClick={event => event.stopPropagation()} onChange={event => { if (event.target.value) void saveTick(row, 'discharge_completed', true, event.target.value); }} />}</span></td>
              <td className={`${TD} ${bg} max-w-[18rem] truncate`} title={row.address || undefined}>{dash(row.address)}</td>
              <td className={`${TD} ${bg} text-center`}>{tickCell(row, 'referrer_paid')}</td><td className={`${TD} ${bg} text-center`}>{tickCell(row, 'commission_paid')}</td>
              <td className={`${TD} ${bg}`}>{dash(row.broker)}</td><td className={`${TD} ${bg}`}>{dash(row.assistant)}</td>
            </tr>;
          })}
        </tbody>
      </table>
    </div>

    <section aria-label="Lead sources" data-testid="sources" className={`${FF.card} min-w-0`}>
        <div className={FF.columnHead}><h3 className={FF.columnTitle}>Lead sources — {period.label}</h3><span className={FF.count}>{sources.length}</span></div>
        {sources.length ? <ul className="space-y-1.5 text-xs">{sources.map(item => <li key={item.source} data-testid="source-row"><div className="flex items-center justify-between gap-2"><span className="min-w-0 truncate font-semibold">{item.source}</span><span className="shrink-0 tabular-nums"><span className="text-muted-foreground">{item.count} · </span><span className="font-semibold">{money(item.value)}</span></span></div><div className={FF.bar}><div className="h-full bg-primary" style={{ width: `${sums.value > 0 ? Math.max(2, Math.round((item.value / sums.value) * 100)) : 0}%` }} /></div></li>)}</ul> : <p className={FF.empty}>No settlements in {period.label}.</p>}
      </section>
    <Dialog open={!!editing} onOpenChange={open => { if (!open && !editing?.busy) setEditing(null); }}>
      {editing && <DialogContent className="sm:max-w-[520px]" data-testid="manual-dialog">
        <DialogHeader><DialogTitle>Edit the settlement for {editing.name}</DialogTitle><DialogDescription>This settlement was entered by hand and has no deal behind it. Its ticks are kept. Nothing is emailed or sent.</DialogDescription></DialogHeader>
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={event => { event.preventDefault(); void saveManual(); }}>
          {([['client_name', 'Client name', 'sm:col-span-2', 'text'], ['settlement_date', 'Settlement date', '', 'date'], ['loan_amount', 'Loan amount', '', 'money'], ['lender', 'Lender', '', 'text'], ['application_type', 'Application type', '', 'text'], ['lead_source', 'Lead source', '', 'text'], ['contact_name', 'Contact', '', 'text'], ['security_address', 'Security address', 'sm:col-span-2', 'text']] as const).map(([key, label, span, kind]) =>
            <div key={key} className={`space-y-1 ${span}`}><Label htmlFor={`manual-${key}`} className="text-xs">{label}</Label>
              <Input id={`manual-${key}`} type={kind === 'date' ? 'date' : 'text'} inputMode={kind === 'money' ? 'numeric' : undefined} className="h-10" value={kind === 'money' && editing.form[key] ? `$${editing.form[key]}` : editing.form[key]}
                onChange={event => { const raw = event.target.value; const value = kind === 'money' ? (raw.replace(/[^0-9]/g, '') ? Number(raw.replace(/[^0-9]/g, '')).toLocaleString('en-AU') : '') : raw; setEditing(current => current && { ...current, form: { ...current.form, [key]: value } }); }} /></div>)}
          <div className="space-y-1 sm:col-span-2"><Label htmlFor="manual-status" className="text-xs">Status</Label>
            <select id="manual-status" className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm" value={editing.form.status} onChange={event => setEditing(current => current && { ...current, form: { ...current.form, status: event.target.value } })}>{MANUAL_STATUSES.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></div>
          {editing.error && <p role="alert" data-testid="manual-error" className={`${FF.iconChip} ${FF.red} !rounded-md sm:col-span-2`}>{editing.error}</p>}
          <DialogFooter className="sm:col-span-2"><Button type="button" variant="outline" disabled={editing.busy} onClick={() => setEditing(null)}>Cancel</Button><Button type="submit" disabled={editing.busy} data-testid="save-manual">{editing.busy ? 'Saving…' : 'Save changes'}</Button></DialogFooter>
        </form>
      </DialogContent>}
    </Dialog>
  </div>;
}
