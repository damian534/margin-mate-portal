// Finds the deal documents that duplicate a fact-find checklist item and hold nothing yet, so the client upload page,
// the reminder emails and the board progress bars all leave out the same ones. Works with the server or browser client.

import { askedThroughChecklist, dealChecklistKeys, requestChecklistItem, type ChecklistKeys, type DocRequest } from './factFindDocuments.ts';

type Find = { deal_id: string; doc_purpose?: string | null; fact_find_applicants?: { display_order: number; signed_at?: string | null; doc_id_type?: string | null; doc_mode?: string | null; doc_request?: DocRequest | null; answers?: unknown }[] | null };
type LeadApplicant = { id: string; lead_id: string; display_order: number | null };
export type DealDocument = { lead_id: string; requested_at?: string | null; name?: string | null; applicant_id?: string | null; status?: string | null; is_mir?: boolean | null; file_name?: string | null; files?: unknown[] | null; fact_find_item?: string | null };

/** Pure: given each deal's fact find and its deal applicants, says whether a deal document is asked for through the checklist instead. */
export function checklistDuplicates(finds: Find[], leadApplicants: LeadApplicant[]) {
  const keysByLead = new Map<string, ChecklistKeys>();
  for (const find of finds) keysByLead.set(find.deal_id, dealChecklistKeys(find.doc_purpose, find.fact_find_applicants ?? []));
  const order = new Map(leadApplicants.map(a => [a.id, a.display_order ?? 0]));
  return (doc: DealDocument) => {
    const keys = keysByLead.get(doc.lead_id);
    return !!keys && askedThroughChecklist(doc, !!requestChecklistItem(doc, id => order.get(id), keys));
  };
}

const CHUNK = 150; const PAGE = 1000;
// deno-lint-ignore no-explicit-any
type Db = { from: (table: string) => any };
/**
 * Loads what `checklistDuplicates` needs for the given deals (or every fact find the caller may read when none are
 * named). If a read fails nothing is treated as a duplicate, so a document is never dropped by mistake.
 */
export async function loadChecklistDuplicates(db: Db, leadIds?: string[]) {
  try {
    const finds: Find[] = [];
    const select = 'deal_id,doc_purpose,fact_find_applicants(display_order,signed_at,doc_id_type,doc_mode,doc_request,answers)';
    if (leadIds) {
      for (let i = 0; i < leadIds.length; i += CHUNK) {
        const { data, error } = await db.from('fact_finds').select(select).in('deal_id', leadIds.slice(i, i + CHUNK));
        if (error) throw error;
        finds.push(...(data ?? []));
      }
    } else {
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await db.from('fact_finds').select(select).order('id').range(from, from + PAGE - 1);
        if (error) throw error;
        finds.push(...(data ?? []));
        if ((data ?? []).length < PAGE) break;
      }
    }
    const dealIds = finds.map(f => f.deal_id); const applicants: LeadApplicant[] = [];
    for (let i = 0; i < dealIds.length; i += CHUNK) {
      const { data, error } = await db.from('lead_applicants').select('id,lead_id,display_order').in('lead_id', dealIds.slice(i, i + CHUNK));
      if (error) throw error;
      applicants.push(...(data ?? []));
    }
    return checklistDuplicates(finds, applicants);
  } catch (e) {
    console.error('checklist duplicates could not be loaded', e);
    return (_doc: DealDocument) => false;
  }
}
