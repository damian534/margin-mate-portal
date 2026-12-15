import { useState } from 'react';
import { CalendarDays, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { shortDate, type WbRow } from '@/lib/whiteboard';

const toDate = (iso: string) => new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
const fromDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const valid = (iso: string) => /^\d{4}-\d{2}-\d{2}$/.test(iso) && !Number.isNaN(Date.parse(iso));

/**
 * A loan's settlement date. A settled loan shows its actual date and cannot be changed. Any other loan's projected date
 * opens a picker on a deliberate click; nothing changes until Save date, and Cancel or clicking away leaves it as it was.
 */
export function ProjectedDate({ row, onChange }: { row: WbRow; onChange: (row: WbRow, date: string) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(row.date);
  const [month, setMonth] = useState(() => toDate(row.date));
  const [busy, setBusy] = useState(false);
  if (row.status === 'settled') return <span className="tabular-nums" data-testid="date-settled" title="Settled — this is the actual settlement date">{shortDate(row.date)}</span>;
  const pick = (iso: string) => { setDraft(iso); if (valid(iso)) setMonth(toDate(iso)); };
  const save = async () => { if (!valid(draft) || draft === row.date) return; setBusy(true); const ok = await onChange(row, draft); setBusy(false); if (ok) setOpen(false); };
  return <Popover open={open} onOpenChange={next => { if (busy) return; setOpen(next); if (next) pick(row.date); }}>
    <PopoverTrigger asChild>
      <button type="button" data-testid="date-edit" onClick={event => event.stopPropagation()} aria-label={`Change the projected settlement date for ${row.name}, now ${shortDate(row.date)}`} title="Change the projected settlement date"
        className="-mx-1 inline-flex items-center gap-1 rounded px-1 py-0.5 tabular-nums underline decoration-dotted decoration-muted-foreground underline-offset-4 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {shortDate(row.date)}<CalendarDays className="h-3 w-3 text-muted-foreground" aria-hidden />
      </button>
    </PopoverTrigger>
    <PopoverContent align="start" className="w-auto p-0" data-testid="date-popover" onClick={event => event.stopPropagation()}>
      <div className="border-b border-border px-3 py-2"><p className="ff-eyebrow">Projected settlement date</p><p className="text-sm font-semibold">{row.name}</p></div>
      <Calendar mode="single" selected={valid(draft) ? toDate(draft) : undefined} month={month} onMonthChange={setMonth} onSelect={day => { if (day) pick(fromDate(day)); }} initialFocus className="p-3 pointer-events-auto" />
      <div className="space-y-2 border-t border-border px-3 py-2">
        <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">Or type a date
          <input type="date" data-testid="date-input" aria-label={`New projected settlement date for ${row.name}`} className="h-8 rounded border border-input bg-card px-2 text-xs tabular-nums text-foreground" value={draft} onChange={event => pick(event.target.value)} /></label>
        <p className="text-xs tabular-nums" data-testid="date-change">{draft === row.date || !valid(draft) ? <span className="text-muted-foreground">Currently {shortDate(row.date)} — pick a new date.</span> : <><span className="text-muted-foreground">{shortDate(row.date)} → </span><span className="font-semibold">{shortDate(draft)}</span></>}</p>
        <div className="flex justify-end gap-1.5">
          <Button type="button" variant="ghost" size="sm" className="h-8" disabled={busy} data-testid="date-cancel" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="button" size="sm" className="h-8" disabled={busy || !valid(draft) || draft === row.date} data-testid="date-save" onClick={() => void save()}>{busy ? <><Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden />Saving…</> : 'Save date'}</Button>
        </div>
      </div>
    </PopoverContent>
  </Popover>;
}
