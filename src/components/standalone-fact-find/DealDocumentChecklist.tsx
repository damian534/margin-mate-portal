import { useCallback, useEffect, useState } from 'react';
import { ClipboardList, Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { FACT_FIND_SELECT, applicantDocuments, applicantUploads, type FactFindRow } from '@/lib/factFindBroker';
import { supersededId } from '../../../supabase/functions/_shared/factFindDocuments';
import { factFindDocumentsLine, useFactFindAutoRefresh } from './FactFindApplicantPanel';
import { WaitingOn } from './FactFindWaitingOn';

/**
 * The deal's requested documents, read from the same fact-find records as the Fact Finds page: ID first, grouped,
 * with each item's state, files and the broker's review actions. A change here shows there, and the other way round.
 */
export function DealDocumentChecklist({ leadId, isPreviewMode, onChecklist }: { leadId: string; isPreviewMode: boolean; /** Told which items each applicant's checklist holds (by applicant order), so the deal's own list can drop duplicates. */ onChecklist?: (keys: Record<number, string[]>) => void }) {
  const [find, setFind] = useState<FactFindRow | null>(null); const [loaded, setLoaded] = useState(false);
  const load = useCallback(async () => {
    if (isPreviewMode) { setLoaded(true); return; }
    const { data, error } = await supabase.from('fact_finds').select(FACT_FIND_SELECT).eq('deal_id', leadId).maybeSingle();
    if (!error) setFind(data as unknown as FactFindRow | null);
    setLoaded(true);
  }, [leadId, isPreviewMode]);
  useEffect(() => { setFind(null); setLoaded(false); void load(); }, [load]);
  useFactFindAutoRefresh(load, !isPreviewMode);
  useEffect(() => {
    const keys: Record<number, string[]> = {};
    for (const person of find?.fact_find_applicants ?? []) { const documents = applicantDocuments(person, find!.doc_purpose); if (documents) keys[person.display_order] = documents.lines.filter(line => !line.item.placeholder).map(line => line.item.key); }
    onChecklist?.(keys);
  }, [find, onChecklist]);
  // The checklist arrives after the rest of the tab, so say so rather than look as if nothing was requested.
  if (!loaded) return <section aria-label="Requested documents" aria-busy="true" data-testid="deal-documents-loading" className="rounded-lg border border-border bg-card p-4 space-y-3">
    <div className="flex items-center gap-x-3"><ClipboardList className="h-4 w-4 text-primary" /><h3 className="text-sm font-semibold">Requested documents</h3></div>
    <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Loading requested documents…</p>
  </section>;
  const people = find ? [...find.fact_find_applicants].sort((a, b) => a.display_order - b.display_order) : [];
  return <section aria-label="Requested documents" data-testid="deal-document-checklist" className="rounded-lg border border-border bg-card p-4 space-y-4">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <ClipboardList className="h-4 w-4 text-primary" /><h3 className="text-sm font-semibold">Requested documents</h3>
      {find && <span className="text-xs text-muted-foreground" data-testid="deal-documents-summary">{factFindDocumentsLine(find)}</span>}
    </div>
    {!find ? <p className="text-sm text-muted-foreground" data-testid="deal-documents-empty">No documents requested yet. The checklist appears here once this deal has a fact find.</p>
      : people.map(applicant => { const oldId = supersededId(applicant.doc_id_type, applicantUploads(applicant));
        return <div key={applicant.id} data-testid="deal-documents-applicant" className="space-y-2 border-t border-border pt-4 first:border-t-0 first:pt-0">
          {people.length > 1 && <p className="text-sm font-semibold">{applicant.name}<span className="font-normal text-muted-foreground"> · {applicant.display_order === 0 ? 'Primary applicant' : 'Co-applicant'}</span></p>}
          <WaitingOn applicant={applicant} purpose={find.doc_purpose} review onChanged={load} />
          {oldId && <p className="text-xs text-muted-foreground">Superseded ID: {oldId.label} — {oldId.files} file{oldId.files === 1 ? '' : 's'} kept, not counted</p>}
        </div>; })}
  </section>;
}
