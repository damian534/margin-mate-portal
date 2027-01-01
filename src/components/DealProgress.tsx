import { useQuery } from '@tanstack/react-query';
import { type FactFindRow } from '@/lib/factFindBroker';
import { type BrokerStatus } from '@/lib/brokerDocuments';
import { DOCUMENTS_MEANING, dealDocuments, documentsDisplay, documentsLabel, factFindPercent, loadRequestedDealDocs, reuploadLabel, type DocumentsMeasure } from '@/lib/dealProgress';
import { FF } from '@/lib/ffLook';
import { DocumentsBar, DocumentsLegend } from './documents/DocumentsBar';
import { useDealFactFinds } from './standalone-fact-find/DealFactFindBadge';

export const DEAL_DOC_STATUSES = 'deal-doc-statuses';
/** Where each document requested on the deal itself stands (fact-find items are read from the fact find). */
export const useRequestedDealDocs = (leadId: string, enabled = true) => useQuery({ queryKey: [DEAL_DOC_STATUSES, leadId], enabled, staleTime: 15_000, queryFn: () => loadRequestedDealDocs(leadId) }).data;

const Bar = ({ label, percent, tone, none = 'Not requested' }: { label: string; percent: number | null; tone: string; /** What an empty measure means, read out to screen readers. */ none?: string }) => <div className={`${FF.bar} !h-1.5`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? undefined} aria-valuetext={percent === null ? none : `${percent}%`}><div className={`h-full transition-all ${tone}`} style={{ width: `${percent ?? 0}%` }} /></div>;
/** Fact find and Documents side by side, each with its own bar. Never one blended figure. Documents leads with the share uploaded and splits its bar into checked and awaiting check. */
export function SplitProgress({ find, documents, only, showEmpty = false, className = '' }: { find?: FactFindRow | null; documents: DocumentsMeasure; /** Show just one of the two, on that measure's own tab. */ only?: 'fact_find' | 'documents'; /** Say so when there is no fact find, instead of leaving it out. */ showEmpty?: boolean; className?: string }) {
  const percent = find ? factFindPercent(find) : null; const done = percent === 100;
  const state = !find ? 'Not set up' : done ? 'Completed' : percent === 0 ? 'Not started' : 'In progress';
  const shown = documentsDisplay(documents);
  const first = only !== 'documents' && (!!find || showEmpty); const second = only !== 'fact_find';
  // Side by side where both figures fit, one above the other on a narrow board card.
  return <div className={`grid gap-3 text-xs grid-cols-[repeat(auto-fit,minmax(min(10rem,100%),1fr))] ${className}`} data-testid="split-progress">
    {first && <div className="min-w-0 space-y-1" data-testid="fact-find-progress" title="How much of the fact find is completed. Documents do not affect it.">
      <p className={FF.cardFigures}><span className="text-muted-foreground">Fact find</span><span className="font-semibold tabular-nums">{percent === null ? '—' : `${percent}%`}</span></p>
      <Bar label="Fact find" percent={percent} none="Not set up" tone={done ? 'bg-success' : 'bg-primary'} /><p className="text-[11px] leading-4 text-muted-foreground">{state}</p></div>}
    {second && <div className="min-w-0 space-y-1" data-testid="documents-progress" title={DOCUMENTS_MEANING}>
      <p className={FF.cardFigures}><span className="text-muted-foreground">Documents</span><span className="font-semibold tabular-nums">{shown.percent === null ? '—' : `${shown.percent}% uploaded`}</span></p>
      <DocumentsBar docs={documents} className="h-1.5" /><p className="text-[11px] leading-4 text-muted-foreground">{documentsLabel(documents)}{documents.reupload > 0 && <span className="text-destructive"> · {reuploadLabel(documents)}</span>}</p><DocumentsLegend docs={documents} className="text-[11px] leading-4" /></div>}
  </div>;
}
/** The same two measures for a deal, from the fact find every card shares. Nothing for a deal with neither. */
export function DealProgress({ leadId, statuses, className }: { leadId: string; /** Where its own requested documents stand, when the screen already holds them. */ statuses?: BrokerStatus[]; className?: string }) {
  const find = useDealFactFinds()?.get(leadId); const loaded = useRequestedDealDocs(leadId, !statuses); const documents = dealDocuments(find, statuses ?? loaded);
  return find || documents.total ? <SplitProgress find={find} documents={documents} className={className} /> : null;
}
