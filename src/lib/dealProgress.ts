// The two measures of a deal's progress, worked out in one place for every card, list, page and panel:
//   Fact find  — how much of the fact find is completed; 100% once every applicant has submitted, whatever the documents say.
//   Documents  — requested documents uploaded, out of those still needed, always with how many of them are Checked OK.
// They are never blended: a single figure used to hold a completed fact find at 50% until its documents arrived.
import { supabase } from '@/integrations/supabase/client';
import { loadChecklistDuplicates } from '../../supabase/functions/_shared/dealChecklist';
import { awaitingRequest } from '../../supabase/functions/_shared/factFindDocuments';
import { LAST_STEP } from '../../supabase/functions/_shared/factFindAnswers';
import { applicantDocuments, consentsOf, type FactFindApplicantRow, type FactFindRow } from './factFindBroker';
import { brokerSummary, statusFromRequest, statusFromState, type BrokerStatus } from './brokerDocuments';

/** Fact find completion only, averaged across applicants. Never reads as finished until everyone has submitted. */
export function factFindPercent(find: FactFindRow) {
  const people = find.fact_find_applicants;
  if (!people.length) return 0;
  if (people.every(applicant => applicant.signed_at)) return 100;
  const sum = people.reduce((total, applicant) => total + (applicant.signed_at ? 100 : consentsOf(applicant).length ? 100 * Math.min(applicant.current_step, LAST_STEP) / LAST_STEP : 0), 0);
  return Math.min(95, Math.round(sum / people.length));
}
/** Every requested item on one applicant's checklist. Optional items and removed requests are not on it, and a file sent before anything was requested is not a request. */
export const applicantStatuses = (applicant: FactFindApplicantRow, purpose?: string | null): BrokerStatus[] => (awaitingRequest({ mode: applicant.doc_mode, request: applicant.doc_request }) ? [] : applicantDocuments(applicant, purpose)?.lines ?? []).filter(line => !line.item.optional).map(line => statusFromState(line.state));
/** A document requested on the deal itself; one not sent to the client yet is not a request. */
export const requestedStatus = (doc: { status: string; requested_at?: string | null }): BrokerStatus => doc.requested_at || doc.status === 'waived' ? statusFromRequest(doc) : 'not_sent';
/** The deal's Documents measure: its fact-find checklist and its own requested documents together. */
export const dealDocuments = (find: FactFindRow | null | undefined, dealStatuses: BrokerStatus[] = []) => brokerSummary([...(find?.fact_find_applicants ?? []).flatMap(applicant => applicantStatuses(applicant, find!.doc_purpose)), ...dealStatuses]);
export type DocumentsMeasure = ReturnType<typeof brokerSummary>;
/**
 * What the screens show. `percent` is the share uploaded (awaiting check + Checked OK; one sent back for re-upload is
 * not), and only `complete` means finished: every counted document Checked OK. Display only — stages, reminders and
 * automatic Documents complete never read it.
 */
export function documentsDisplay(docs: DocumentsMeasure) {
  const uploaded = docs.checked + docs.toCheck;
  // Rounding never shows 0% once something is in, nor 100% while something is missing.
  const percent = !docs.total ? null : uploaded === docs.total ? 100 : uploaded ? Math.min(99, Math.max(1, Math.round(100 * uploaded / docs.total))) : 0;
  const description = !docs.total ? documentsLabel(docs) : [`${uploaded} of ${docs.total} uploaded`, `${docs.checked} checked OK`, `${docs.toCheck} awaiting check`, docs.reupload ? reuploadLabel(docs) : '', docs.outstanding ? `${docs.outstanding} not yet uploaded` : ''].filter(Boolean).join(', ');
  return { uploaded, percent, complete: docs.total > 0 && docs.checked === docs.total, allUploaded: docs.total > 0 && uploaded === docs.total, description };
}
export const reuploadLabel = (docs: DocumentsMeasure) => `${docs.reupload} need${docs.reupload === 1 ? 's' : ''} re-upload`;
export const documentsLabel = (docs: DocumentsMeasure) => docs.total ? `${docs.checked + docs.toCheck} of ${docs.total} uploaded, ${docs.checked} checked` : docs.waived ? 'None needed — all waived' : 'Not requested';
export const DOCUMENTS_MEANING = 'The share of requested documents uploaded. Green is Checked OK, amber is uploaded and awaiting a check. Documents are complete only when every one is Checked OK. Needing re-upload does not count as uploaded; documents marked not needed and removed ones are left out.';
/** Browser event: a document requested on a deal changed, so every measure of it is read again. */
export const DEAL_DOCUMENTS_CHANGED = 'deal-documents-changed';
/** Reads one deal's own requested documents and says where each stands, leaving out any asked for through the fact-find checklist and lender requests, which have their own MIR tab. */
export async function loadRequestedDealDocs(leadId: string): Promise<BrokerStatus[]> {
  const { data, error } = await supabase.from('document_requests').select('lead_id,name,status,requested_at,applicant_id,is_mir,file_name,fact_find_item,fact_find_applicant_id').eq('lead_id', leadId).not('requested_at', 'is', null).is('removed_at', null).order('id').limit(1000);
  if (error) throw error;
  const own = (data ?? []).filter(doc => !doc.is_mir && !doc.fact_find_applicant_id && !doc.fact_find_item);
  if (!own.length) return [];
  const duplicate = await loadChecklistDuplicates(supabase, [leadId]);
  return own.filter(doc => !duplicate(doc)).map(requestedStatus);
}
