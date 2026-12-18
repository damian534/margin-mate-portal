import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { YEAR_MAX, cleanYear, docLabel, withYear, yearParts } from '../../../supabase/functions/_shared/factFindDocuments';

export type YearItem = { section: string; name: string; description?: string; label?: string; year?: string };
/** The items of a checklist that carry a year, by position. */
export const yearItems = (items: YearItem[]) => items.map((item, index) => ({ index, ...yearParts(item) })).filter(entry => cleanYear(entry.year));
/** The checklist with the chosen years applied, and a line for each year that was changed (for the deal's timeline). */
export function applyYears(items: YearItem[], years: Record<number, string>) {
  const changes: string[] = [];
  const next = items.map((item, index) => {
    if (!(index in years)) return item;
    const parts = yearParts(item); const updated = withYear(item, parts.label, years[index]);
    if (cleanYear(updated.year) !== cleanYear(parts.year)) changes.push(`${parts.label.trim()}: ${cleanYear(parts.year) || 'no year'} → ${cleanYear(updated.year) || 'no year'}`);
    return updated;
  });
  return { items: next, changes };
}

/**
 * Shown before a checklist with year-bearing documents is added to a deal: the year on each can be changed for this
 * request, with the exact wording the client will see. The template in Settings is not changed.
 */
export function TemplateYearDialog({ open, templateName, clientName, items, onCancel, onConfirm }: { open: boolean; templateName: string; clientName: string; items: YearItem[]; onCancel: () => void; onConfirm: (years: Record<number, string>) => void }) {
  const list = yearItems(items); const [years, setYears] = useState<Record<number, string>>({});
  useEffect(() => { if (open) setYears(Object.fromEntries(yearItems(items).map(entry => [entry.index, entry.year]))); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Dialog open={open} onOpenChange={next => { if (!next) onCancel(); }}>
    <DialogContent className="sm:max-w-lg" data-testid="template-year-dialog">
      <DialogHeader><DialogTitle>Check the year — {templateName} checklist for {clientName}</DialogTitle>
        <DialogDescription>These documents belong to a year. Change the year if needed, then add the checklist. This only adds the documents to the deal — nothing is sent to the client yet, and the template in Settings is not changed.</DialogDescription></DialogHeader>
      <ul className="space-y-4">{list.map(entry => <li key={entry.index} className="space-y-1.5" data-testid={`template-year-${entry.index}`}>
        <Label htmlFor={`ty-${entry.index}`} className="text-sm font-medium">{docLabel(entry.label)}</Label>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Year / period</span>
          <Input id={`ty-${entry.index}`} className="h-9 w-32" maxLength={YEAR_MAX} placeholder="e.g. 2026" value={years[entry.index] ?? ''} onChange={event => setYears(current => ({ ...current, [entry.index]: event.target.value }))} />
          <span className="text-xs text-muted-foreground" data-testid={`template-year-preview-${entry.index}`}>Client sees: <span className="font-medium text-foreground">{docLabel(entry.label, years[entry.index])}</span></span>
        </div>
      </li>)}</ul>
      <DialogFooter className="gap-2"><Button variant="ghost" onClick={onCancel}>Cancel</Button><Button data-testid="template-year-confirm" onClick={() => onConfirm(years)}>Add checklist</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
