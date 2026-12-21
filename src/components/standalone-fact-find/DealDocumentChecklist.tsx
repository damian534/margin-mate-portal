import { useCallback, useEffect, useState } from 'react';
import { ClipboardList, Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { FACT_FIND_SELECT, applicantUploads, type FactFindRow } from '@/lib/factFindBroker';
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
      toast.success('Document request saved. No email was sent.');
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
    {error ? <div role="alert" className="text-sm text-destructive">{error}<Button variant="outline" className="ml-2" onClick={() => void load()}>Retry documents</Button></div> : !find ? <p className="text-sm text-muted-foreground" data-testid="deal-documents-empty">No documents requested yet. Set up a fact find above, review it when completed, then choose the documents manually. Other files and document tools remain in Documents.</p>
      : people.map(applicant => { const oldId = supersededId(applicant.doc_id_type, applicantUploads(applicant));
        return <div key={applicant.id} data-testid="deal-documents-applicant" className="space-y-2 border-t border-border pt-4 first:border-t-0 first:pt-0">
          {people.length > 1 && <p className="text-sm font-semibold">{applicant.name}<span className="font-normal text-muted-foreground"> · {applicant.display_order === 0 ? 'Primary applicant' : 'Co-applicant'}</span></p>}
          <div className="flex flex-wrap gap-x-2 gap-y-1 text-sm"><WaitingOn applicant={applicant} purpose={find.doc_purpose} dense /></div>
          <details className="rounded-lg border border-border p-3"><summary className="cursor-pointer text-sm font-medium">Review checklist and received files{people.length > 1 ? ` — ${applicant.name}` : ''}</summary><div className="pt-3"><WaitingOn applicant={applicant} purpose={find.doc_purpose} review={!isPreviewMode} onChanged={load} /></div></details>
          {oldId && <p className="text-xs text-muted-foreground">Superseded ID: {oldId.label} — {oldId.files} file{oldId.files === 1 ? '' : 's'} kept, not counted</p>}
        </div>; })}
    {find && !error && <RequestPanel find={find} onConfirm={confirm} />}
    <p className="text-xs text-muted-foreground">Staff select, tick and add documents after review. Saving a request does not email the client; use Send email separately.</p>
  </section>;
}
