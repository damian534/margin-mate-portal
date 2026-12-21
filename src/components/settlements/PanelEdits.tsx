import { useRef, useState, type ReactNode } from 'react';
import { Loader2, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { STATUS_LABEL, amountProblem, money, shortDate, type DealChange, type WbRow, type WbStage } from '@/lib/whiteboard';
import { SettleDialog } from '@/components/settlements/MarkSettled';

export type SaveDeal = (row: WbRow, change: DealChange) => Promise<string | null>;
export type Dirty = (key: string, dirty: boolean) => void;
const INPUT = 'h-9 rounded-md border border-input bg-card px-2.5 text-sm';
const Problem = ({ children, testId }: { children: ReactNode; testId: string }) => <p className="text-xs text-destructive" role="alert" data-testid={testId}>{children}</p>;

/** A yes / no step naming the client, amount, lender and stage. Rendered only while open; one confirm makes one save, and an error keeps it open. */
export function ConfirmChange({ row, title, about, confirmLabel, testId, onClose, onConfirm }: { row: WbRow; title: string; about: string; confirmLabel: string; testId: string; onClose: () => void; onConfirm: () => Promise<string | null> }) {
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const sending = useRef(false); const done = useRef(false);
  const confirm = async () => {
    if (sending.current || done.current) return;
    sending.current = true; setBusy(true); setError(null);
    const failed = await onConfirm();
    sending.current = false; setBusy(false);
    if (failed) setError(failed); else { done.current = true; onClose(); }
  };
  return <Dialog open onOpenChange={next => { if (!busy && !next) onClose(); }}>
    <DialogContent className="sm:max-w-md" data-testid={testId}>
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{about}</DialogDescription></DialogHeader>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-md border border-border bg-muted/40 p-3 text-sm" data-testid={`${testId}-summary`}>
        {([['Client', row.name], ['Loan amount', row.amount ? money(row.amount) : '—'], ['Lender', row.lender || '—'], ['Current stage', `${row.stage || '—'} (${STATUS_LABEL[row.status]})`], [row.status === 'settled' ? 'Settled on' : 'Projected date', shortDate(row.date)]] as [string, string][]).map(([label, value]) =>
          <div key={label} className="min-w-0"><dt className="text-[11px] font-semibold text-muted-foreground">{label}</dt><dd className="break-words font-medium">{value}</dd></div>)}
      </dl>
      {error && <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert" data-testid={`${testId}-error`}>{error}</p>}
      <DialogFooter>
        <Button type="button" variant="ghost" disabled={busy} data-testid={`${testId}-cancel`} onClick={onClose}>Cancel</Button>
        <Button type="button" disabled={busy} data-testid={`${testId}-confirm`} onClick={() => void confirm()}>{busy ? <><Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />Saving…</> : confirmLabel}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

/**
 * The deal's stage, from the deal's own stage list. Settled goes through the settled-date confirmation; taking a settled
 * deal to another stage asks first (reopen); any other change saves at once.
 */
export function StageControl({ row, stages, onSave, onSettle }: { row: WbRow; stages: WbStage[]; onSave: SaveDeal; onSettle: (row: WbRow, date: string, today: string) => Promise<string | null> }) {
  const current = stages.find(s => s.label === row.stage)?.name ?? '';
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const [settle, setSettle] = useState(false); const [reopen, setReopen] = useState<WbStage | null>(null);
  if (!stages.length) return <>{row.stage || '—'}</>;
  const pick = async (name: string) => {
    const stage = stages.find(s => s.name === name); if (!stage || name === current || busy) return;
    setError(null);
    if (row.status === 'settled') { if (name !== 'settled') setReopen(stage); return; }
    if (name === 'settled') { setSettle(true); return; }
    setBusy(true); const failed = await onSave(row, { kind: 'stage', stage: name, label: stage.label }); setBusy(false);
    if (failed) setError(failed);
  };
  return <div className="space-y-1">
    <div className="flex items-center gap-1.5">
      <Select value={current} onValueChange={name => void pick(name)} disabled={busy}>
        <SelectTrigger className="h-9 w-full max-w-[16rem] bg-card" data-testid="panel-stage" aria-label={`Stage for ${row.name}`}><SelectValue placeholder={row.stage || 'Choose a stage'} /></SelectTrigger>
        <SelectContent>{stages.map(s => <SelectItem key={s.name} value={s.name} data-testid={`stage-${s.name}`}>{s.label}</SelectItem>)}</SelectContent>
      </Select>
      {busy && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Saving the stage" />}
    </div>
    {error && <Problem testId="panel-stage-error">{error}</Problem>}
    {settle && <SettleDialog row={row} mode="settle" onClose={() => setSettle(false)} onConfirm={(date, today) => onSettle(row, date, today)} />}
    {reopen && <ConfirmChange row={row} testId="reopen-dialog" title={`Take ${row.name} out of Settled?`} confirmLabel={`Confirm — move to ${reopen.label}`} onClose={() => setReopen(null)} onConfirm={() => onSave(row, { kind: 'reopen', stage: reopen.name, label: reopen.label })}
      about={`The deal moves to ${reopen.label} and its settled date of ${shortDate(row.date)} is removed, so it no longer counts as settled anywhere. It stays in Settlements as not yet settled on its projected date (or ${shortDate(row.date)} if it has none), which you can then change. Recorded on the deal’s timeline. Nothing is emailed or deleted.`} />}
  </div>;
}

/** A settled deal's date, with a deliberate step to correct it. */
export function SettledDate({ row, onSave }: { row: WbRow; onSave: SaveDeal }) {
  const [open, setOpen] = useState(false);
  return <span className="inline-flex flex-wrap items-center gap-1.5 tabular-nums">{shortDate(row.date)}
    <button type="button" data-testid="change-settled-date" className="rounded px-1 text-xs underline decoration-dotted underline-offset-4 hover:bg-muted" onClick={() => setOpen(true)}>Change</button>
    {open && <SettleDialog row={row} mode="date" onClose={() => setOpen(false)} onConfirm={(date, today) => onSave(row, { kind: 'settledDate', date, today })} />}
  </span>;
}

const digits = (text: string) => text.replace(/[^\d]/g, '');
/** The deal's loan amount: commas as you type, saved only on Save. `locked` gives the reason it cannot be changed here. */
export function AmountEdit({ row, locked, onSave, onDirty }: { row: WbRow; locked: string | null; onSave: SaveDeal; onDirty: Dirty }) {
  const [editing, setEditing] = useState(false); const [draft, setDraft] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const value = Number(draft); const problem = amountProblem(value);
  const stop = () => { setEditing(false); setError(null); onDirty('amount', false); };
  const save = async () => {
    if (busy) return; if (problem) { setError(problem); return; }
    if (value === row.amount) { stop(); return; }
    setBusy(true); setError(null); const failed = await onSave(row, { kind: 'amount', amount: value }); setBusy(false);
    if (failed) setError(failed); else stop();
  };
  if (!editing) return <span className="inline-flex flex-wrap items-center gap-1.5 tabular-nums" data-testid="panel-amount">{row.amount ? money(row.amount) : '—'}
    {locked ? <span className="text-xs text-muted-foreground" data-testid="amount-locked">{locked}</span>
      : <button type="button" data-testid="edit-amount" aria-label={`Change the loan amount for ${row.name}`} className="rounded p-1 hover:bg-muted" onClick={() => { setDraft(row.amount ? String(Math.round(row.amount)) : ''); setEditing(true); }}><Pencil className="h-3 w-3" aria-hidden /></button>}</span>;
  return <form className="space-y-1" onSubmit={event => { event.preventDefault(); void save(); }}>
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-sm">$</span>
      <input autoFocus inputMode="numeric" data-testid="amount-input" aria-label={`Loan amount for ${row.name}`} disabled={busy} className={`${INPUT} w-36 tabular-nums`} value={draft ? Number(draft).toLocaleString('en-AU') : ''}
        onChange={event => { const next = digits(event.target.value).slice(0, 12); setDraft(next); setError(null); onDirty('amount', Number(next) !== row.amount); }} />
      <Button type="submit" size="sm" className="h-9" disabled={busy} data-testid="amount-save">{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-label="Saving" /> : 'Save'}</Button>
      <Button type="button" size="sm" variant="ghost" className="h-9" disabled={busy} data-testid="amount-cancel" onClick={stop}>Cancel</Button>
    </div>
    {error && <Problem testId="amount-error">{error}</Problem>}
  </form>;
}

/** A note typed here is added to the deal's timeline. */
export function QuickNote({ onAdd, onDirty }: { onAdd: (text: string) => Promise<string | null>; onDirty: Dirty }) {
  const [text, setText] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const add = async () => { const note = text.trim(); if (busy || !note) return; setBusy(true); setError(null); const failed = await onAdd(note); setBusy(false); if (failed) setError(failed); else { setText(''); onDirty('note', false); } };
  return <div className="space-y-1.5" data-testid="quick-note">
    <textarea rows={2} maxLength={4000} disabled={busy} placeholder="Add a note to this deal’s timeline…" aria-label="New note" data-testid="note-input" className="w-full rounded-md border border-input bg-card px-2.5 py-2 text-sm" value={text} onChange={event => { setText(event.target.value); setError(null); onDirty('note', !!event.target.value.trim()); }} />
    <div className="flex items-center gap-2"><Button type="button" size="sm" className="h-8" disabled={busy || !text.trim()} data-testid="note-add" onClick={() => void add()}>{busy ? 'Saving…' : 'Add note'}</Button>{error && <Problem testId="note-error">{error}</Problem>}</div>
  </div>;
}

/** A task added here is a normal task on the deal, assigned to the person adding it. */
export function QuickTask({ onAdd, onDirty }: { onAdd: (title: string, due: string | null) => Promise<string | null>; onDirty: Dirty }) {
  const [title, setTitle] = useState(''); const [due, setDue] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const add = async () => { const name = title.trim(); if (busy || !name) return; setBusy(true); setError(null); const failed = await onAdd(name, due || null); setBusy(false); if (failed) setError(failed); else { setTitle(''); setDue(''); onDirty('task', false); } };
  return <form className="space-y-1.5" data-testid="quick-task" onSubmit={event => { event.preventDefault(); void add(); }}>
    <div className="flex flex-wrap items-center gap-1.5">
      <input maxLength={200} disabled={busy} placeholder="Add a task…" aria-label="New task" data-testid="task-input" className={`${INPUT} min-w-0 flex-1`} value={title} onChange={event => { setTitle(event.target.value); setError(null); onDirty('task', !!event.target.value.trim()); }} />
      <input type="date" disabled={busy} aria-label="Due date for the new task" data-testid="task-due" className={`${INPUT} tabular-nums`} value={due} onChange={event => setDue(event.target.value)} />
      <Button type="submit" size="sm" className="h-9" disabled={busy || !title.trim()} data-testid="task-add">{busy ? 'Saving…' : 'Add task'}</Button>
    </div>
    {error && <Problem testId="task-error">{error}</Problem>}
  </form>;
}
