// Finishes a fact-find read: every screen that shows the journey stage loads through here, so they all know about the
// documents requested on the deal itself and cannot disagree about when documents are complete.
import { supabase } from '@/integrations/supabase/client';
import { activeDealDocuments, ownDealDocuments, type FactFindRow, type LeadApplicantRow } from './factFindBroker';

const CHUNK = 150;
/**
 * Attaches each deal's own active document requests. Deal applicants are read separately (they have no database link
 * to embed through), and only for deals where a document assigned to a person could duplicate that person's checklist.
 * A failed read throws, so the caller keeps what is on screen rather than showing a stage worked out from half the facts.
 */
export async function withDealDocuments(finds: FactFindRow[]): Promise<FactFindRow[]> {
  const deals = [...new Set(finds.filter(find => ownDealDocuments(find).some(doc => doc.applicant_id && doc.status === 'pending')).map(find => find.deal_id))];
  const people: LeadApplicantRow[] = [];
  for (let i = 0; i < deals.length; i += CHUNK) {
    const { data, error } = await supabase.from('lead_applicants').select('id,lead_id,display_order').in('lead_id', deals.slice(i, i + CHUNK)).order('id').limit(1000);
    if (error) throw error;
    people.push(...(data ?? []));
  }
  return finds.map(find => ({ ...find, deal_documents: activeDealDocuments(find, people) }));
}
