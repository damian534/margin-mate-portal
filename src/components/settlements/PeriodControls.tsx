import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { FF } from '@/lib/ffLook';
import { inPeriod, periodFor, shiftPeriod, type Period, type PeriodMode } from '@/lib/whiteboard';

const MODES: { key: PeriodMode; label: string }[] = [{ key: 'month', label: 'Month' }, { key: 'quarter', label: 'Quarter' }, { key: 'fy', label: 'FY' }];

/** The period in the page address (p = month / quarter / fy, d = a date inside it), shared by the Whiteboard grid and Performance. */
export function usePeriod(today: string) {
  const [params, setParams] = useSearchParams();
  const mode = (['month', 'quarter', 'fy'].includes(params.get('p') || '') ? params.get('p') : 'month') as PeriodMode;
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(params.get('d') || '') ? params.get('d')! : today;
  const set = (patch: Record<string, string | null>) => setParams(prev => { const next = new URLSearchParams(prev); for (const [key, value] of Object.entries(patch)) { if (value) next.set(key, value); else next.delete(key); } return next; }, { replace: true });
  return { params, mode, anchor, period: periodFor(mode, anchor), set };
}

/** Month / Quarter / FY with previous, next and a way back to today. */
export function PeriodControls({ mode, anchor, period, today, set }: { mode: PeriodMode; anchor: string; period: Period; today: string; set: (patch: Record<string, string | null>) => void }) {
  return <div className="flex flex-wrap items-center gap-2">
    <div role="group" aria-label="Period" className={`${FF.viewGroup} max-w-full flex-wrap`}>{MODES.map(m => <button key={m.key} type="button" aria-pressed={mode === m.key} data-testid={`period-${m.key}`} onClick={() => set({ p: m.key === 'month' ? null : m.key })} className={`${FF.viewButton} ${mode === m.key ? FF.viewOn : FF.viewOff}`}>{m.label}</button>)}</div>
    <div className="flex max-w-full flex-wrap items-center gap-1">
      <Button variant="outline" size="icon" className="h-10 w-10 sm:h-9 sm:w-9" aria-label="Previous period" onClick={() => set({ d: shiftPeriod(mode, anchor, -1) })}><ChevronLeft className="w-4 h-4" /></Button>
      <span className="ff-head sm:min-w-[9rem] px-2 text-center text-sm font-bold" data-testid="period-label" aria-live="polite">{period.label}</span>
      <Button variant="outline" size="icon" className="h-10 w-10 sm:h-9 sm:w-9" aria-label="Next period" onClick={() => set({ d: shiftPeriod(mode, anchor, 1) })}><ChevronRight className="w-4 h-4" /></Button>
      {!inPeriod(today, period) && <Button variant="ghost" size="sm" className="h-10 sm:h-9" onClick={() => set({ d: null })}>Today</Button>}
    </div>
  </div>;
}
