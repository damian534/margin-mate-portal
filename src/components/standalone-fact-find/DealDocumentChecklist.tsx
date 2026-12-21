import { useCallback, useEffect, useState } from 'react';
import { ClipboardList, Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { FACT_FIND_SELECT, applicantUploads, auditTrail, type FactFindRow } from '@/lib/factFindBroker';
import { dealChecklistKeys, supersededId } from '../../../supabase/functions/_shared/factFindDocuments';
import { factFindDocumentsLine, useFactFindAutoRefresh } from './FactFindApplicantPanel';
import { WaitingOn } from './FactFindWaitingOn';
import { RequestPanel, saveRequest } from './FactFindRequest';
import { applyRequest, type Selections } from '@/lib/factFindRequest';
import { sampleFactFinds } from '@/lib/factFindSamples';
import { sampleOnboardingDealId } from '@/lib/leadSamples';
import { FACT_FIND_CHANGED } from '../../../supabase/functions/_shared/factFindDocuments';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';

/**
 * The deal's requested documents, read from the same fact-find records as the Fact Finds page: ID first, grouped,
 * with each item's state, files and the broker's review actions. A change here shows there, and the other way round.
 */
export function DealDocumentChecklist({ leadId, isPreviewMode, onChecklist, onSaved }: { leadId: string; isPreviewMode: boolean; /** Told which items each applicant's checklist holds (by applicant order), so the deal's own list can drop duplicates. */ onChecklist?: (keys: Record<number, string[]>) => void; onSaved?: () => void | Promise<void> }) {
  const [find, setFind] = useState<FactFindRow | null>(null); const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const queryClient = useQueryClient();
  const load = useCallback(async () => {
    if (isPreviewMode) { setFind(sampleFactFinds().find(item => sampleOnboardingDealId(item.id) === leadId) ?? null); setLoaded(true); return; }
    const { data, error } = await supabase.from('fact_finds').select(FACT_FIND_SELECT).eq('deal_id', leadId).maybeSingle();
    setError(error ? 'Could not load documents. Please retry before making changes.' : '');
    if (!error) setFind(data as unknown as FactFindRow | null);
    setLoaded(true);
  }, [leadId, isPreviewMode]);
  useEffect(() => { setFind(null); setLoaded(false); void load(); }, [load]);
  useFactFindAutoRefresh(load, !isPreviewMode);
  useEffect(() => {
    onChecklist?.(find ? dealChecklistKeys(find.doc_purpose, find.fact_find_applicants) : {});
  }, [find, onChecklist]);
  const confirm = async (current: FactFindRow, selections: Selections) => {
    if (isPreviewMode) {
      const result = applyRequest(current, selections, 'Sample Broker');
      setFind(result.find);
      toast.success('Sample request updated — nothing saved or sent.');
      return { changed: result.changed, first: result.first, stageMoved: result.stageMoved, dealMoved: false };
    }
    try {
      const result = await saveRequest(current, selections);
      await load();
      void queryClient.invalidateQueries({ queryKey: ['deal-fact-find-states'] });
      window.dispatchEvent(new Event(FACT_FIND_CHANGED));
      await onSaved?.();
      toast.success('Document request saved.');
      return result;
    } catch (e) { toast.error((e as Error).message); return null; }
  };
  // The checklist arrives after the rest of the tab, so say so rather than look as if nothing was requested.
  if (!loaded) return <section aria-label="Documents review" aria-busy="true" data-testid="deal-documents-loading" className="rounded-lg border border-border bg-card p-4 space-y-3">
    <div className="flex items-center gap-x-3"><ClipboardList className="h-4 w-4 text-primary" /><h3 className="text-sm font-semibold">Documents review</h3></div>
    <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Loading requested documents…</p>
  </section>;
  const people = find ? [...find.fact_find_applicants].sort((a, b) => a.display_order - b.display_order) : [];
  return <section aria-label="Documents review" data-testid="deal-document-checklist" className="rounded-lg border border-border bg-card p-4 space-y-4">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <ClipboardList className="h-4 w-4 text-primary" /><h3 className="text-sm font-semibold">Documents review</h3>
      {find && <span className="text-xs text-muted-foreground" data-testid="deal-documents-summary">{factFindDocumentsLine(find)}</span>}
    </div>
    {error ? <div role="alert" className="text-sm text-destructive">{error}<Button variant="outline" className="ml-2" onClick={() => void load()}>Retry documents</Button></div> : !find ? <p className="text-sm text-muted-foreground" data-testid="deal-documents-empty">No documents requested yet. They can’t be requested here until this deal has a fact find, because that is where the applicant and their secure upload link come from. Set up a fact find above — it does not need to be completed before you request documents. Other files and document tools remain in Documents.</p>
      : people.map(applicant => { const oldId = supersededId(applicant.doc_id_type, applicantUploads(applicant));
        return <div key={applicant.id} data-testid="deal-documents-applicant" className="space-y-2 border-t border-border pt-4 first:border-t-0 first:pt-0">
          {people.length > 1 && <p className="text-sm font-semibold">{applicant.name}<span className="font-normal text-muted-foreground"> · {applicant.display_order === 0 ? 'Primary applicant' : 'Co-applicant'}</span></p>}
          <div className="flex flex-wrap gap-x-2 gap-y-1 text-sm"><WaitingOn applicant={applicant} purpose={find.doc_purpose} dense /></div>
          <details className="rounded-lg border border-border p-3"><summary className="cursor-pointer text-sm font-medium">Review checklist and received files{people.length > 1 ? ` — ${applicant.name}` : ''}</summary><div className="pt-3"><WaitingOn applicant={applicant} purpose={find.doc_purpose} review={!isPreviewMode} onChanged={load} /></div></details>
          {oldId && <p className="text-xs text-muted-foreground">Superseded ID: {oldId.label} — {oldId.files} file{oldId.files === 1 ? '' : 's'} kept, not counted</p>}
        </div>; })}
    {find && !error && <RequestPanel find={find} onConfirm={confirm} composer={{ target: { factFindId: find.id }, onSent: () => { void load(); window.dispatchEvent(new Event(FACT_FIND_CHANGED)); },
      sample: isPreviewMode ? { clientEmail: find.leads?.email || 'sample.client@example.com', firstName: (people[0]?.name ?? '').split(' ')[0], brokerName: 'Sample Broker', linkAvailable: true } : null }} />}
    {find && !error && <details className="rounded-lg border border-border p-3" data-testid="deal-documents-history"><summary className="cursor-pointer text-sm font-medium">Request, reminder and upload history</summary>
      {(() => { const events = auditTrail(find).filter(event => ['request', 'email', 'upload', 'review'].includes(event.kind)).slice(0, 40);
        return events.length ? <ol className="pt-2">{events.map((event, i) => <li key={`${event.at}-${i}`} className="flex flex-col gap-x-4 border-b border-border py-2 text-sm last:border-b-0 sm:flex-row"><time className="shrink-0 tabular-nums text-muted-foreground sm:w-44" dateTime={event.at}>{new Date(event.at).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })}</time><span className="min-w-0 break-words">{event.text}</span></li>)}</ol>
          : <p className="pt-2 text-sm text-muted-foreground">Nothing requested, emailed or received yet.</p>; })()}</details>}
    <p className="text-xs text-muted-foreground">Staff select, tick and add every document by hand, before or after the fact find is completed. Saving a selection never emails the client; an email goes only after Review and send, then Confirm send.</p>
  </section>;
}
