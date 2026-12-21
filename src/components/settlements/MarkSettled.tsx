import { useRef, useState } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { STATUS_LABEL, money, monthLabel, quarterOf, settledDateProblem, shortDate, type WbRow } from '@/lib/whiteboard';

/** Today on this person's own device, as a calendar date. */
export const localToday = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

/**
 * "Mark settled" for a deal that has not settled, from the Settlements side panel. Nothing changes until Confirm: the
 * dialog names the client, amount, lender and current stage, and the settled date starts at today and can be changed.
 * One confirm makes one save; an error keeps the dialog and its date as they were.
 */
export function MarkSettled({ row, onConfirm }: { row: WbRow; onConfirm: (row: WbRow, date: string, today: string) => Promise<string | null> }) {
  const [open, setOpen] = useState(false);
  const [today, setToday] = useState(localToday);
  const [date, setDate] = useState(today);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false);
  const done = useRef(false);
  const problem = settledDateProblem(date, today);
  const begin = () => { const now = localToday(); setToday(now); setDate(now); setError(null); done.current = false; setOpen(true); };
  const confirm = async () => {
    // One confirm, one save: a second click is ignored while the first is saving and after it has succeeded.
    if (sending.current || done.current || problem) return;
    sending.current = true; setBusy(true); setError(null);
    const failed = await onConfirm(row, date, today);
    sending.current = false; setBusy(false);
    if (failed) setError(failed); else { done.current = true; setOpen(false); }
  };
  const moves = !problem && monthLabel(date) !== monthLabel(row.date);
  return <>
    <Button type="button" className="h-10 w-full gap-1.5 sm:w-auto" data-testid="mark-settled" onClick={begin}><CheckCircle2 className="h-4 w-4" aria-hidden />Mark settled</Button>
    <Dialog open={open} onOpenChange={next => { if (!busy) setOpen(next); }}>
      <DialogContent className="sm:max-w-md" data-testid="mark-settled-dialog">
        <DialogHeader><DialogTitle>Mark {row.name} as settled?</DialogTitle><DialogDescription>This moves the deal to Settled and saves its settled date, the same as settling it from the deal. Nothing is emailed.</DialogDescription></DialogHeader>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-md border border-border bg-muted/40 p-3 text-sm" data-testid="mark-settled-summary">
          {([['Client', row.name], ['Loan amount', row.amount ? money(row.amount) : '—'], ['Lender', row.lender || '—'], ['Current stage', `${row.stage || '—'} (${STATUS_LABEL[row.status]})`], ['Projected date', shortDate(row.date)]] as [string, string][]).map(([label, value]) =>
            <div key={label} className="min-w-0"><dt className="text-[11px] font-semibold text-muted-foreground">{label}</dt><dd className="break-words font-medium">{value}</dd></div>)}
        </dl>
        <label className="block space-y-1 text-sm font-semibold">Settled date
          <input type="date" data-testid="mark-settled-date" max={today} disabled={busy} value={date} onChange={event => { setDate(event.target.value); setError(null); }} className="block h-10 w-full rounded-md border border-input bg-card px-3 text-sm font-normal tabular-nums" />
        </label>
        {problem ? <p className="text-sm text-destructive" role="alert" data-testid="mark-settled-problem">{problem}</p>
          : <p className="text-xs text-muted-foreground" data-testid="mark-settled-effect">Counts as settled in {monthLabel(date)} ({quarterOf(date).label}){moves ? `, instead of its projected ${monthLabel(row.date)}` : ''}.</p>}
        {error && <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert" data-testid="mark-settled-error">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="ghost" disabled={busy} data-testid="mark-settled-cancel" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="button" disabled={busy || !!problem} data-testid="mark-settled-confirm" onClick={() => void confirm()}>{busy ? <><Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />Saving…</> : `Confirm — settled ${problem ? '' : shortDate(date)}`}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
