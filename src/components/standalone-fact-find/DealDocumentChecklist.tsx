import { useEffect } from 'react';
import { ClipboardList, Loader2 } from 'lucide-react';
import { applicantUploads, auditTrail, linkState, type FactFindRow } from '@/lib/factFindBroker';
import { dealChecklistKeys, supersededId } from '../../../supabase/functions/_shared/factFindDocuments';
import { SplitProgress, useRequestedDealDocs } from '@/components/DealProgress';
import { DOCUMENTS_MEANING, dealDocuments } from '@/lib/dealProgress';
import { BrokerDocuments } from './BrokerDocuments';
import { RequestPanel, saveRequest, type RequestResult } from './FactFindRequest';
import { applyRequest, requestToast, type Selections } from '@/lib/factFindRequest';
import { useDealFactFind, type DealFactFindFile } from '@/hooks/useDealFactFind';
import type { ProposedDocuments } from '@/lib/factFindAssistant';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';

/**
 * The first half of the deal's Documents tab: the deal's Documents %, the Request documents flow and, for each applicant,
 * the fact-find documents exactly as that client sees them, with the broker's review actions.
 */
export function DealDocumentChecklist({ leadId, isPreviewMode, file: shared, requestSignal, requestProposal, onOpenFactFind, onChecklist, onSaved }: { leadId: string; isPreviewMode: boolean; /** The deal file's shared copy of the fact find; read here when the section stands alone. */ file?: DealFactFindFile; /** Changes when the Onboarding tab's Next steps ask for the Request documents window. */ requestSignal?: number; /** The draft list that window starts from, when opened from one. */ requestProposal?: ProposedDocuments[] | null; onOpenFactFind?: () => void; /** Told which items each applicant's checklist holds (by applicant order), so the deal's own list can drop duplicates. */ onChecklist?: (keys: Record<number, string[]>) => void; onSaved?: () => void | Promise<void> }) {
  const own = useDealFactFind(leadId, isPreviewMode, { enabled: !shared }); const { find, loaded, error, load, changed, change } = shared ?? own;
  const dealDocs = useRequestedDealDocs(leadId, !isPreviewMode);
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
  const people = find ? [...find.fact_find_applicants].sort((a, b) => a.display_order - b.display_order) : []; const primary = people[0];
  return <div data-testid="deal-document-checklist" className="space-y-5">
    {!error && <div data-testid="deal-documents-summary" className="space-y-1"><SplitProgress only="documents" find={find} documents={dealDocuments(find, dealDocs)} className="max-w-sm" /><p className="text-xs text-muted-foreground">{DOCUMENTS_MEANING}</p></div>}
    {find && !error && <RequestPanel find={find} onConfirm={confirm} openSignal={requestSignal} proposal={requestProposal} composer={{ target: { factFindId: find.id }, onSent: () => void changed(),
      sample: isPreviewMode ? { clientEmail: primary?.email || find.leads?.email || 'sample.client@example.com', firstName: (primary?.name ?? '').split(' ')[0], brokerName: 'Sample Broker', linkAvailable: linkState(primary?.fact_find_links).state === 'active' } : null }} />}
    <section aria-label="Fact find documents" data-testid="fact-find-documents" className="ff-card p-5 space-y-4">
      <div className="space-y-1"><h3 className="flex items-center gap-2 text-base font-semibold"><ClipboardList className="h-4 w-4 text-primary" />Fact find documents</h3><p className="text-xs text-muted-foreground">Requested through the client’s fact find link.</p></div>
      {error ? <div role="alert" className="text-sm text-destructive">{error}<Button variant="outline" className="ml-2" onClick={() => void load()}>Retry documents</Button></div>
        : !find ? <div className="space-y-3"><p className="text-sm text-muted-foreground" data-testid="deal-documents-empty">No documents requested yet. This list needs a fact find on the deal, because that is where the applicant and their secure upload link come from. It does not need to be completed before you request documents.</p>{onOpenFactFind && <Button variant="outline" size="sm" className="h-11 sm:h-9" onClick={onOpenFactFind}>Go to the Fact Find tab</Button>}</div>
          : people.map(applicant => { const oldId = supersededId(applicant.doc_id_type, applicantUploads(applicant));
            return <div key={applicant.id} data-testid="deal-documents-applicant" className="space-y-2 border-t border-border pt-4 first-of-type:border-t-0">
              {people.length > 1 && <p className="text-sm font-semibold">{applicant.name}<span className="font-normal text-muted-foreground"> · {applicant.display_order === 0 ? 'Primary applicant' : 'Co-applicant'}</span></p>}
              <BrokerDocuments find={find} applicant={applicant} onChanged={load} onSample={isPreviewMode ? change : undefined} />
              {oldId && <p className="text-xs text-muted-foreground" data-testid="superseded-id">Superseded ID: {oldId.label} — {oldId.files} file{oldId.files === 1 ? '' : 's'} kept, not counted</p>}
            </div>; })}
      {find && !error && <details className="rounded-lg border border-border p-3" data-testid="deal-documents-history"><summary className="cursor-pointer text-sm font-medium">Request, reminder and upload history</summary>
        {(() => { const events = auditTrail(find).filter(event => ['request', 'email', 'upload', 'review'].includes(event.kind)).slice(0, 40);
          return events.length ? <ol className="pt-2">{events.map((event, i) => <li key={`${event.at}-${i}`} className="flex flex-col gap-x-4 border-b border-border py-2 text-sm last:border-b-0 sm:flex-row"><time className="shrink-0 tabular-nums text-muted-foreground sm:w-44" dateTime={event.at}>{new Date(event.at).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })}</time><span className="min-w-0 break-words">{event.text}</span></li>)}</ol>
            : <p className="pt-2 text-sm text-muted-foreground">Nothing requested, emailed or received yet.</p>; })()}</details>}
    </section>
  </div>;
}
