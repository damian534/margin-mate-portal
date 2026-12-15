import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FF } from '@/lib/ffLook';
import { useWhiteboard } from '@/hooks/useWhiteboard';
import type { whiteboardApi } from '@/lib/whiteboardApi';
import { StatusChip } from '@/components/settlements/TopPanels';
import { DealName } from '@/components/settlements/DealPanel';
import { TICKS, money, needsAttention, shortDate, todayIso, type WbRow } from '@/lib/whiteboard';

/** How many loans need attention, for the tab's badge. */
export function useAttentionCount(today: string = todayIso()) { const wb = useWhiteboard(undefined, today); return useMemo(() => needsAttention(wb.rows, today).length, [wb.rows, today]); }

/** The Needs attention tab: every loan due within 7 days with a tick missing, or overdue and not marked settled. A click shows the loan in the Whiteboard grid. */
export function AttentionTab({ api, today = todayIso() }: { api?: typeof whiteboardApi; today?: string }) {
  const wb = useWhiteboard(api, today);
  const [, setParams] = useSearchParams();
  const attention = useMemo(() => needsAttention(wb.rows, today), [wb.rows, today]);
  const go = (patch: Record<string, string | null>) => setParams(prev => { const next = new URLSearchParams(prev); next.delete('view'); for (const [key, value] of Object.entries(patch)) { if (value) next.set(key, value); else next.delete(key); } return next; });
  const jumpTo = (row: WbRow) => go({ p: null, d: row.date, f: null, q: null, hl: row.id });
  if (wb.isLoading) return <p className="py-16 text-center text-muted-foreground">Loading…</p>;
  return <div className="space-y-4" data-testid="attention-tab">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h2 className={`${FF.pageTitle} inline-flex items-center gap-2`}>Needs attention<span className={FF.count} data-testid="attention-total">{attention.length}</span></h2><p className={FF.pageLead}>Due within 7 days with ticks missing, or overdue and not marked settled. Click a name to open its deal beside this page, or the arrow to see it in the Whiteboard grid.</p></div>
      <Button variant="outline" className="h-10" data-testid="attention-missing" onClick={() => go({ f: 'missing' })}>All missing ticks in the Whiteboard<ArrowRight className="ml-1.5 h-4 w-4" aria-hidden /></Button>
    </div>
    {attention.length === 0
      ? <p className={`${FF.card} flex items-center gap-2 text-sm`} data-testid="attention-clear"><CheckCircle2 className="w-4 h-4 text-success" aria-hidden /><span><span className="font-semibold">All clear.</span> <span className="text-muted-foreground">Nothing due in the next 7 days is missing a tick, and nothing is overdue.</span></span></p>
      : <ul className={FF.list} data-testid="attention">{attention.map(item => <li key={item.row.id} className={FF.row}><div className={FF.rowHead}>
          <div className={FF.rowMain}>
            <AlertTriangle className={`h-4 w-4 shrink-0 ${item.overdue ? 'text-primary' : 'text-warning'}`} aria-hidden />
            <DealName row={item.row} testId="attention-item" className={`${FF.rowTitle} ${FF.rowTitleButton}`} />
            <span className="text-xs tabular-nums">{shortDate(item.row.date)}</span><StatusChip row={item.row} />
            <span className={`${FF.iconChip} ${item.overdue ? FF.red : FF.amber} !rounded-md`}>{[item.overdue ? 'overdue, not marked settled' : null, ...item.missing.map(key => `no ${TICKS.find(t => t.key === key)!.short.toLowerCase()}`)].filter(Boolean).join(', ')}</span>
          </div>
          <div className={FF.rowActions}><span className="shrink-0 text-xs font-semibold tabular-nums">{item.row.amount ? money(item.row.amount) : '—'}</span><Button variant="ghost" size="icon" className={FF.iconButton} data-testid="attention-jump" aria-label={`Show ${item.row.name} in the Whiteboard grid`} title="Show in the Whiteboard grid" onClick={() => jumpTo(item.row)}><ArrowRight className="h-4 w-4" aria-hidden /></Button></div>
        </div></li>)}</ul>}
  </div>;
}
