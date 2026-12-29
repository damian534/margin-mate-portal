import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { factFindCall } from '@/lib/factFindApi';
import { FACT_FIND_SELECT, type FactFindRow } from '@/lib/factFindBroker';
import { withDealDocuments } from '@/lib/factFindLoad';
import { withLinksRevoked } from '@/lib/closeFile';
import { sampleFactFinds } from '@/lib/factFindSamples';
import { sampleOnboardingDealId } from '@/lib/leadSamples';
import { useFactFindAutoRefresh } from '@/components/standalone-fact-find/FactFindApplicantPanel';
import { FACT_FIND_CHANGED } from '../../supabase/functions/_shared/factFindDocuments';

/**
 * One deal's fact find, read once for the whole deal file: its header, Fact Find tab and Documents tab share this copy,
 * so switching tabs reads nothing again and they can never disagree. Sample mode changes live on screen only.
 */
export function useDealFactFind(leadId: string, sample: boolean, { enabled = true, linksCancelledAt }: { enabled?: boolean; /** Sample mode: when the file was closed on screen, its links show as cancelled. */ linksCancelledAt?: string | null } = {}) {
  const [find, setFind] = useState<FactFindRow | null>(null); const [loaded, setLoaded] = useState(false); const [error, setError] = useState('');
  const queryClient = useQueryClient(); const on = enabled && !!leadId; const wanted = useRef(leadId); wanted.current = leadId; const held = useRef(false); held.current = !!find;
  const load = useCallback(async () => {
    if (!on) return;
    if (sample) { setFind(prev => prev ?? sampleFactFinds().find(item => sampleOnboardingDealId(item.id) === leadId) ?? null); setLoaded(true); return; }
    const { data, error: failed } = await supabase.from('fact_finds').select(FACT_FIND_SELECT).eq('deal_id', leadId).maybeSingle();
    let next: FactFindRow | null = null; let error: unknown = failed;
    if (data && !failed) try { [next] = await withDealDocuments([data as unknown as FactFindRow]); } catch (e) { error = e; }
    if (wanted.current !== leadId) return; // Another deal was opened meanwhile.
    // A failed background refresh keeps what is on screen, with anything half-filled in it.
    if (!error) { setFind(next); setError(''); }
    else if (!held.current) setError('Could not load this deal’s fact find. Please retry before making changes.');
    setLoaded(true);
  }, [leadId, sample, on]);
  useEffect(() => { setFind(null); setLoaded(false); setError(''); void load(); }, [load]);
  useFactFindAutoRefresh(load, on && !sample);
  /** After a saved change: read it again here, then tell the boards and every progress figure. */
  const changed = useCallback(async () => {
    if (sample) return;
    await load(); void queryClient.invalidateQueries({ queryKey: ['deal-fact-find-states'] }); window.dispatchEvent(new Event(FACT_FIND_CHANGED));
  }, [load, sample, queryClient]);
  const create = async () => { await factFindCall({ action: 'create', deal_id: leadId }); await changed(); };
  const shown = useMemo(() => find && sample && linksCancelledAt ? withLinksRevoked(find, linksCancelledAt) : find, [find, sample, linksCancelledAt]);
  /** Applies a change on screen only (sample mode, or while a save is under way). */
  const change = useCallback((next: (find: FactFindRow) => FactFindRow | null) => setFind(current => current && next(current)), []);
  return { find: shown, loaded, error, load, changed, change, create };
}
export type DealFactFindFile = ReturnType<typeof useDealFactFind>;
