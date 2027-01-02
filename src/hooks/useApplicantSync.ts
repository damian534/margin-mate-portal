import { useEffect, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import type { FactFindRow } from '@/lib/factFindBroker';

export type SyncedDeal = { deal_id: string; changed: boolean; /** The contacts linked to the deal card, in order. */ contacts: (string | null)[] };
/**
 * Asks the database to link anyone on these fact finds who is missing from their deal, once per deal and again only when its
 * people change. It is the same rule the database runs when a co-applicant is added, and it changes nothing when all is in order.
 * Quiet on failure: the names still show from the fact find, and the next opening tries again.
 */
export function useApplicantSync(finds: FactFindRow[], enabled: boolean, onSynced: (deals: SyncedDeal[]) => void) {
  const done = useRef(new Map<string, string>()); const report = useRef(onSynced); report.current = onSynced;
  useEffect(() => {
    if (!enabled) return;
    const due = finds.flatMap(find => { const people = find.fact_find_applicants.filter(a => a.display_order > 0); if (!people.length) return [];
      const signature = JSON.stringify(people.map(a => [a.id, a.name, a.email, a.phone]).sort()); return done.current.get(find.deal_id) === signature ? [] : [[find.deal_id, signature] as const]; }).slice(0, 500);
    if (!due.length) return;
    due.forEach(([id, signature]) => done.current.set(id, signature));
    void (async () => {
      const { data, error } = await supabase.rpc('sync_my_deal_applicants', { _deal_ids: due.map(([id]) => id) });
      if (error) { due.forEach(([id]) => done.current.delete(id)); console.error('Applicants could not be checked against the deal', error.message); return; }
      const deals = (data ?? []) as unknown as SyncedDeal[]; if (deals.length) report.current(deals);
    })();
  }, [finds, enabled]);
}
