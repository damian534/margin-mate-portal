import { useEffect, useState, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { auditTrail, type FactFindRow } from '@/lib/factFindBroker';
import { dealChecklistKeys } from '../../../supabase/functions/_shared/factFindDocuments';
import { useRequestedDealDocs } from '@/components/DealProgress';
import { dealDocuments } from '@/lib/dealProgress';
import { DocumentsView, type DealDocuments } from '@/components/documents/DocumentsView';
import { RequestPanel, saveRequest, type RequestResult } from './FactFindRequest';
import { applyRequest, requestToast, sampleComposer, type Selections } from '@/lib/factFindRequest';
import { useDealFactFind, type DealFactFindFile } from '@/hooks/useDealFactFind';
import type { ProposedDocuments } from '@/lib/factFindAssistant';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';

/**
 * The deal's Documents tab: one calm list per person, covering the fact-find documents (exactly as that client sees them)
 * and, when given, the deal's own requests, with the manual Request documents flow.
 */
export function DealDocumentChecklist({ leadId, isPreviewMode, file: shared, requestSignal, requestProposal, onOpenFactFind, onChecklist, onSaved, deal, extra }: { /** The deal's own document requests, shown under the same names. */ deal?: DealDocuments; /** Settings shown after the lists. */ extra?: ReactNode; leadId: string; isPreviewMode: boolean; /** The deal file's shared copy of the fact find; read here when the section stands alone. */ file?: DealFactFindFile; /** Changes when the Onboarding tab's Next steps ask for the Request documents window. */ requestSignal?: number; /** The draft list that window starts from, when opened from one. */ requestProposal?: ProposedDocuments[] | null; onOpenFactFind?: () => void; /** Told which items each applicant's checklist holds (by applicant order), so the deal's own list can drop duplicates. */ onChecklist?: (keys: Record<number, string[]>) => void; onSaved?: () => void | Promise<void> }) {
  const own = useDealFactFind(leadId, isPreviewMode, { enabled: !shared }); const { find, loaded, error, load, changed, change } = shared ?? own;
  const dealDocs = useRequestedDealDocs(leadId, !isPreviewMode);
  const [opened, setOpened] = useState<{ n: number; at?: number }>({ n: 0 });
  useEffect(() => {
    onChecklist?.(find ? dealChecklistKeys(find.doc_purpose, find.fact_find_applicants) : {});
  }, [find, onChecklist]);
  /** Saves (or, in sample mode, shows) the document request. Nothing is ever sent from here. */
  const confirm = async (current: FactFindRow, selections: Selections): Promise<RequestResult | null> => {
    if (isPreviewMode) {
      const result = applyRequest(current, selections, 'Sample Broker');
      if (result.changed) change(() => result.find);
      toast.success(result.changed ? requestToast(current, result) : 'Nothing changed — this is the same request', { description: 'Sample mode — nothing was saved or sent.' });
      return { changed: result.changed, first: result.first, stageMoved: result.stageMoved, dealMoved: false };
    }
    try {
      const result = await saveRequest(current, selections);
      await changed(); await onSaved?.();
      toast.success(result.changed ? requestToast(current, result) : 'Nothing changed — this is the same request', result.dealMoved ? { description: 'The deal also moved to Pending Documents on the Onboarding board.' } : undefined);
      return result;
    } catch (e) { toast.error((e as Error).message); await load(); return null; }
  };
  // The checklist arrives after the rest of the tab, so say so rather than look as if nothing was requested.
  if (!loaded) return <section aria-label="Fact find documents" aria-busy="true" data-testid="deal-documents-loading" className="ff-card p-5">
    <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Loading requested documents…</p>
  </section>;
  // The header button opens the request window on a clean selection; a proposal belongs only to the Next steps signal that brought it.
  const proposal = opened.n && opened.at === requestSignal ? null : requestProposal;
  const notice = error ? <div role="alert" className="text-sm text-destructive">{error}<Button variant="outline" className="ml-2" onClick={() => void load()}>Retry documents</Button></div>
    : !find ? <div className="space-y-3 rounded-xl bg-muted/70 p-5"><p className="text-[15px] text-muted-foreground" data-testid="deal-documents-empty">No documents requested yet. This list needs a fact find on the deal, because that is where the applicant and their secure upload link come from. It does not need to be completed before you request documents.</p>{onOpenFactFind && <Button variant="outline" className="h-11" onClick={onOpenFactFind}>Go to the Fact Find tab</Button>}</div> : null;
  const history = find && !error && <details className="px-1" data-testid="deal-documents-history"><summary className="cursor-pointer text-sm font-medium text-muted-foreground">Request, reminder and upload history</summary>
    {(() => { const events = auditTrail(find).filter(event => ['request', 'email', 'upload', 'review'].includes(event.kind)).slice(0, 40);
      return events.length ? <ol className="pt-2">{events.map((event, i) => <li key={`${event.at}-${i}`} className="flex flex-col gap-x-4 border-b border-border py-2 text-sm last:border-b-0 sm:flex-row"><time className="shrink-0 tabular-nums text-muted-foreground sm:w-44" dateTime={event.at}>{new Date(event.at).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })}</time><span className="min-w-0 break-words">{event.text}</span></li>)}</ol>
        : <p className="pt-2 text-sm text-muted-foreground">Nothing requested, emailed or received yet.</p>; })()}</details>;
  return <div data-testid="deal-document-checklist">
    <DocumentsView find={error ? null : find} sample={isPreviewMode} overall={error ? null : dealDocuments(find, dealDocs)} deal={deal} notice={notice} history={history} extra={extra} onChanged={load} onSample={isPreviewMode ? change : undefined}
      onRequest={find && !error && find.fact_find_applicants.length ? () => setOpened(current => ({ n: current.n + 1, at: requestSignal })) : undefined}
      request={find && !error && <RequestPanel quiet find={find} onConfirm={confirm} openSignal={(requestSignal ?? 0) + opened.n} proposal={proposal} composer={{ target: { factFindId: find.id }, onSent: () => void changed(), sample: isPreviewMode ? sampleComposer(find) : null }} />} />
  </div>;
}
