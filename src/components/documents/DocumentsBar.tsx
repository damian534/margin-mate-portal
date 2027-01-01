import { documentsDisplay, type DocumentsMeasure } from '@/lib/dealProgress';

/**
 * The one documents bar, for every broker view and the client's own page: green for Checked OK, amber for uploaded and
 * awaiting a check, grey for the rest. It is fully green only when every counted document is Checked OK.
 */
export function DocumentsBar({ docs, className = '' }: { docs: DocumentsMeasure; className?: string }) {
  const shown = documentsDisplay(docs);
  const segment = (count: number, tone: string, id: string) => count > 0 && <div className={`h-full transition-all ${tone}`} style={{ width: `${100 * count / docs.total}%` }} data-testid={id} />;
  return <div className={`flex gap-px overflow-hidden rounded-full bg-muted ${className}`} role="progressbar" aria-label="Documents uploaded" aria-valuemin={0} aria-valuemax={100} aria-valuenow={shown.percent ?? undefined} aria-valuetext={shown.description}>
    {segment(docs.checked, 'bg-success', 'bar-checked')}{segment(docs.toCheck, 'bg-warning', 'bar-awaiting')}
  </div>;
}

/** What the two colours mean. Left out while nothing is uploaded, when the bar has no colour to explain. */
export function DocumentsLegend({ docs, className = '' }: { docs: DocumentsMeasure; className?: string }) {
  if (!documentsDisplay(docs).uploaded) return null;
  const entry = (tone: string, text: string) => <li className="inline-flex items-center gap-1"><span className={`h-2 w-2 shrink-0 rounded-full ${tone}`} aria-hidden />{text}</li>;
  return <ul className={`flex flex-wrap gap-x-3 gap-y-0.5 text-muted-foreground ${className}`} aria-label="What the bar colours mean" data-testid="documents-legend">{entry('bg-success', 'Checked OK')}{entry('bg-warning', 'Awaiting check')}</ul>;
}
