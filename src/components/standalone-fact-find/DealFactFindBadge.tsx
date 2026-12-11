import { useQuery } from '@tanstack/react-query';
import { ClipboardCheck } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { FACT_FIND_SELECT, dealFactFindState, type DealFactFindState, type FactFindRow } from '@/lib/factFindBroker';

/** Live fact-find state for every deal that has one, shared by all deal cards on screen. */
export function useDealFactFindStates() {
  const { effectiveBrokerId, isPreviewMode } = useAuth();
  return useQuery({
    queryKey: ['deal-fact-find-states', effectiveBrokerId], enabled: !!effectiveBrokerId && !isPreviewMode, staleTime: 15_000, refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('fact_finds').select(FACT_FIND_SELECT);
      if (error) throw error;
      return new Map((data as unknown as FactFindRow[]).map(find => [find.deal_id, dealFactFindState(find)]));
    },
  }).data;
}

export function FactFindStateBadge({ state, className = '' }: { state: DealFactFindState; className?: string }) {
  return <span data-testid="deal-fact-find-state" data-state={state.key} title={`${state.label} · ${state.detail}`}
    className={`inline-flex max-w-full items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold leading-tight ${state.pending ? 'bg-warning/10 text-warning border-warning/30' : 'bg-success/10 text-success border-success/30'} ${className}`}>
    <ClipboardCheck className="w-3 h-3 shrink-0" aria-hidden /><span className="truncate">{state.pending ? `${state.label} · ${state.detail}` : state.label}</span></span>;
}

/** Pending / complete fact-find flag on a deal card; renders nothing for deals without a fact find. */
export function DealFactFindBadge({ leadId, className }: { leadId: string; className?: string }) {
  const state = useDealFactFindStates()?.get(leadId);
  return state ? <FactFindStateBadge state={state} className={className} /> : null;
}
