import { useCallback, useEffect, useState } from 'react';
import { ClipboardCheck, Plus, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { factFindCall } from '@/lib/factFindApi';
import { AddCoApplicant, FACT_FIND_SELECT, FactFindApplicantPanel, FactFindStatusBadge, factFindOverview, useFactFindAutoRefresh, type FactFindRow } from './FactFindApplicantPanel';
import { dealFactFindState } from '@/lib/factFindBroker';
import { FactFindStateBadge } from './DealFactFindBadge';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

/** Client fact find status and personal links, shown on the deal view. */
export function DealFactFindCard({ leadId, isPreviewMode }: { leadId: string; isPreviewMode: boolean }) {
  const [find, setFind] = useState<FactFindRow | null>(null); const [loaded, setLoaded] = useState(false); const [busy, setBusy] = useState(false); const queryClient = useQueryClient();
  const load = useCallback(async () => {
    if (isPreviewMode) { setLoaded(true); return; }
    const { data, error } = await supabase.from('fact_finds').select(FACT_FIND_SELECT).eq('deal_id', leadId).maybeSingle();
    if (!error) setFind(data as unknown as FactFindRow | null);
    setLoaded(true);
  }, [leadId, isPreviewMode]);
  useEffect(() => { setFind(null); setLoaded(false); void load(); }, [load]);
  useFactFindAutoRefresh(load, !isPreviewMode);
  const create = async () => {
    setBusy(true);
    try { await factFindCall({ action: 'create', deal_id: leadId }); await load(); void queryClient.invalidateQueries({ queryKey: ['deal-fact-find-states'] }); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  if (!loaded) return null;
  return <section aria-label="Client fact find" className="border-b border-border px-5 py-4 sm:px-8 space-y-3">
    <div className="flex items-center justify-between gap-3 flex-wrap">
      <div className="flex items-center gap-2"><ClipboardCheck className="h-4 w-4 text-primary" /><h3 className="text-sm font-semibold">Client fact find</h3><FactFindStatusBadge status={find ? factFindOverview(find).status : 'not_started'} />{find && <FactFindStateBadge state={dealFactFindState(find)} />}{find && factFindOverview(find).label && <span className="text-xs text-muted-foreground" data-testid="applicants-signed">{factFindOverview(find).label}</span>}</div>
      {find ? <Button variant="ghost" size="sm" title="Refresh fact find status" onClick={() => void load()}><RefreshCw className="h-3.5 w-3.5" /></Button>
        : <Button variant="outline" size="sm" disabled={busy || isPreviewMode} onClick={() => void create()} className="gap-2"><Plus className="h-3.5 w-3.5" />Set up fact find</Button>}
    </div>
    {find ? [...find.fact_find_applicants].sort((a, b) => a.display_order - b.display_order).map(applicant => <FactFindApplicantPanel key={applicant.id} applicant={applicant} purpose={find.doc_purpose} enteredByName={find.fact_find_applicants.find(other => other.id === applicant.entered_by_applicant_id)?.name} onChanged={load} compact />)
      : <p className="text-xs text-muted-foreground">Set up a fact find to get a personal link you can send to this client.</p>}
    {find && <AddCoApplicant findId={find.id} disabled={isPreviewMode} onAdded={load} />}
  </section>;
}
