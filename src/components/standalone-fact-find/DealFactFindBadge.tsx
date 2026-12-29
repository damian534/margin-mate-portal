import { useQuery } from '@tanstack/react-query';
import { ClipboardCheck } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { withDealDocuments } from '@/lib/factFindLoad';
import { FACT_FIND_SELECT, dealFactFindState, stateText, type DealFactFindState, type FactFindRow } from '@/lib/factFindBroker';

/** The live fact find of every deal that has one, shared by all deal cards on screen. */
export function useDealFactFinds() {
  const { effectiveBrokerId, isPreviewMode } = useAuth();
  return useQuery({
    queryKey: ['deal-fact-find-states', effectiveBrokerId], enabled: !!effectiveBrokerId && !isPreviewMode, staleTime: 15_000, refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('fact_finds').select(FACT_FIND_SELECT);
      if (error) throw error;
      return new Map((await withDealDocuments(data as unknown as FactFindRow[])).map(find => [find.deal_id, find]));
    },
  }).data;
}

export function FactFindStateBadge({ state, className = '' }: { state: DealFactFindState; className?: string }) {
  return <span data-testid="deal-fact-find-state" data-state={state.key} title={`${state.label}${state.join ?? ' · '}${state.detail}`}
    className={`inline-flex max-w-full items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold leading-tight ${state.pending ? 'bg-warning/10 text-warning border-warning/30' : 'bg-success/10 text-success border-success/30'} ${className}`}>
    <ClipboardCheck className="w-3 h-3 shrink-0" aria-hidden /><span className="truncate">{stateText(state)}</span></span>;
}

/** Pending / complete fact-find flag on a deal card; renders nothing for deals without a fact find. */
export function DealFactFindBadge({ leadId, className }: { leadId: string; className?: string }) {
  const find = useDealFactFinds()?.get(leadId); const state = find && dealFactFindState(find);
  return state ? <FactFindStateBadge state={state} className={className} /> : null;
}
