// Pure rules behind the broker's view of a client's requested documents: the same grouping the client sees, one set of
// status words, the progress counts, and what Approve / Reject / Remove change. The database and the fact-find
// function apply the same rules; the `apply…` helpers mirror them for sample mode, where nothing is saved.
import { BANKSTATEMENTS_RECEIVED, PHOTO_ID, hasRequest, isBankStatementItem, isManualMode, requestKey, type DocItem, type DocStateKey } from '../../supabase/functions/_shared/factFindDocuments';
import { portalSection } from '../../supabase/functions/_shared/personDocuments';
import { type DocLine, type FactFindApplicantRow, type FactFindFileRow, type FactFindRequestRow, type FactFindRow } from './factFindBroker';

export type BrokerStatus = 'not_sent' | 'not_uploaded' | 'awaiting_check' | 'checked' | 'reupload' | 'waived';
export const BROKER_STATUS_LABEL: Record<BrokerStatus, string> = { not_sent: 'Not sent to client yet', not_uploaded: 'Not uploaded', awaiting_check: 'Uploaded — awaiting check', checked: 'Approved', reupload: 'Rejected', waived: 'Not needed' };
const FROM_STATE: Record<DocStateKey, BrokerStatus> = { needed: 'not_uploaded', requested: 'not_uploaded', received: 'awaiting_check', checked: 'checked', flagged: 'reupload', waived: 'waived' };
export const statusFromState = (state: DocStateKey) => FROM_STATE[state];
/** Where a document sits under its person: approved, rejected, still to upload, awaiting our check, or not needed. */
export type DocumentSectionKey = 'approved' | 'rejected' | 'still_to_upload' | 'awaiting_check' | 'not_needed';
export const DOCUMENT_SECTIONS: [DocumentSectionKey, string][] = [['approved', 'Approved'], ['rejected', 'Rejected'], ['still_to_upload', 'Still to upload'], ['awaiting_check', 'Awaiting check'], ['not_needed', 'Not needed']];
export const sectionOf = (status: BrokerStatus): DocumentSectionKey => status === 'reupload' ? 'rejected' : status === 'checked' ? 'approved' : status === 'waived' ? 'not_needed' : status === 'awaiting_check' ? 'awaiting_check' : 'still_to_upload';
/** The same words for a deal document request, from its saved status. */
export function statusFromRequest(doc: { status: string; requested_at?: string | null }): BrokerStatus {
  if (doc.status === 'waived') return 'waived';
  if (doc.status === 'approved') return 'checked';
  if (doc.status === 'rejected') return 'reupload';
  if (doc.status === 'uploaded') return 'awaiting_check';
  return doc.requested_at ? 'not_uploaded' : 'not_sent';
}
/**
 * The one count of requested documents. `percent` is Checked OK out of the documents still needed: a document not sent
 * to the client, or waived, is left out, and null means there is nothing to measure. Screens show documentsDisplay
 * (src/lib/dealProgress.ts) instead, so uploads waiting for a check are never read as 0%.
 */
export function brokerSummary(statuses: BrokerStatus[]) {
  const count = (status: BrokerStatus) => statuses.filter(entry => entry === status).length;
  const checked = count('checked'); const toCheck = count('awaiting_check'); const waived = count('waived'); const notSent = count('not_sent');
  const total = statuses.length - waived - notSent;
  // Rounding never shows 100% while something is still to be checked.
  const percent = !total ? null : checked === total ? 100 : Math.min(99, Math.round(100 * checked / total));
  return { total, checked, percent, toCheck, reupload: count('reupload'), outstanding: count('not_uploaded'), waived, notSent };
}

// ── Client upload page grouping, shared by the client page and the broker view of it ──────────────────────────────────
export const PORTAL_SECTIONS = ['Identity', 'Income', 'Bank Statements', 'Tax Returns', 'Additional', 'Other'];
export { portalSection };
export function portalGroups<T extends { name: string; description?: string | null; section?: string | null }>(docs: T[]) {
  const titles = [...PORTAL_SECTIONS, ...new Set(docs.map(portalSection).filter(title => !PORTAL_SECTIONS.includes(title)))];
  return titles.map(title => ({ title, items: docs.filter(doc => portalSection(doc) === title) })).filter(group => group.items.length > 0);
}

// ── Fact-find checklist ───────────────────────────────────────────────────────────────────────────────────────────────
/** How the database function names each template in the request history. */
const HISTORY_NAME: Record<string, string> = { photo_id: 'Photo ID', medicare: 'Medicare card', payslip_recent: 'Most recent payslip', payslip_previous: 'Previous payslip', income_statement: 'Income statement', bank_statements: 'Everyday account statements', bank_savings: 'Savings account statements', tax_returns: 'Tax returns', noa: 'ATO Notices of Assessment', company_tax_returns: 'Company / trust tax returns', bas: 'BAS statements', business_bank: 'Business bank statements', loan_statements: 'Existing loan statements', rates_notice: 'Council rates notice', rental_income: 'Rental income evidence', rental_ledger: 'Rental ledger', contract_of_sale: 'Contract of sale' };
/** When this item was (last) asked for: the history entry that added it, or the request's own date when none names it. */
export function requestedOn(find: Pick<FactFindRow, 'request_history'>, applicant: FactFindApplicantRow, item: DocItem): string | null {
  const names = [HISTORY_NAME[requestKey(item)], item.name].filter(Boolean);
  const added = (find.request_history ?? []).filter(entry => entry.applicants?.some(person => person.applicant === applicant.name && person.added?.some(name => names.includes(name))));
  return added.at(-1)?.at ?? applicant.doc_request?.requested_at ?? null;
}
/** What Remove takes off the list. The two licence photos and the passport are one request, so they go together. */
export const removalName = (item: DocItem) => requestKey(item) === PHOTO_ID ? 'Photo ID (every photo ID item)' : item.name;
export const canReview = (line: DocLine) => line.files.length > 0 || !!line.external;
export const removedRequests = (applicant: FactFindApplicantRow) => (applicant.document_requests ?? []).filter(row => row.removed_at);

const patchApplicant = (find: FactFindRow, id: string, change: (applicant: FactFindApplicantRow) => FactFindApplicantRow): FactFindRow => ({ ...find, fact_find_applicants: find.fact_find_applicants.map(applicant => applicant.id === id ? change(applicant) : applicant) });
export type ReviewState = 'received' | 'checked' | 'flagged' | 'waived' | 'clear';
/** Sample mode only: what the fact-find function's review does, on screen. Files are never touched. */
export function applyDocReview(find: FactFindRow, applicantId: string, item: DocItem, state: ReviewState, reason?: string, at = new Date().toISOString()): FactFindRow {
  return patchApplicant(find, applicantId, applicant => {
    const waived = { ...(applicant.doc_waived ?? {}) }; delete waived[item.key];
    if (state === 'waived') waived[item.key] = { at };
    let rows = applicant.document_requests ?? []; const row = rows.find(entry => entry.fact_find_item === item.key);
    const external = row?.file_name === BANKSTATEMENTS_RECEIVED; const files = row?.document_request_files.length ?? 0;
    if (state === 'received' && isBankStatementItem(item) && !row) rows = [...rows, { id: `sample-${item.key}`, name: item.name, fact_find_item: item.key, status: 'uploaded', file_name: BANKSTATEMENTS_RECEIVED, uploaded_at: at, document_request_files: [] }];
    else if (state === 'clear' && row && external && !files && row.status === 'uploaded') rows = rows.filter(entry => entry !== row);
    else if (row && (state === 'checked' || state === 'flagged' || state === 'clear')) {
      const next: FactFindRequestRow = { ...row, status: state === 'checked' ? 'approved' : state === 'flagged' ? 'rejected' : 'uploaded', reviewed_at: state === 'clear' ? null : at, rejection_reason: state === 'flagged' ? reason ?? null : null };
      rows = rows.map(entry => entry === row ? next : entry);
    }
    const waiting = { ...(applicant.doc_updates ?? {}) }; if (row) delete waiting[item.key];
    return { ...applicant, doc_waived: waived, doc_updates: waiting, document_requests: rows };
  });
}
/** Sample mode only: mirrors fact_find_remove_document. The item leaves the list; its row and files stay on record. */
export function applyDocRemoval(find: FactFindRow, applicantId: string, item: DocItem, byName: string, at = new Date().toISOString()): FactFindRow {
  const key = requestKey(item); const keys = key === PHOTO_ID ? ['licence_front', 'licence_back', 'passport'] : [key]; let kept = 0; let who = '';
  const next = patchApplicant(find, applicantId, applicant => {
    who = applicant.name; const request = applicant.doc_request ?? {}; const waived = { ...(applicant.doc_waived ?? {}) }; for (const entry of keys) delete waived[entry];
    const rows = (applicant.document_requests ?? []).map(row => { if (!row.fact_find_item || !keys.includes(row.fact_find_item) || row.superseded_at) return row; kept += row.document_request_files.length; return { ...row, removed_at: at, fact_find_item: `removed:${row.id ?? ''}:${row.fact_find_item}` }; });
    return { ...applicant, doc_waived: waived, document_requests: rows, doc_request: { ...request, ...(hasRequest(request) ? { items: request.items!.filter(entry => entry !== key), custom: (request.custom ?? []).filter(entry => entry.key !== key) } : {}), removed: [...(request.removed ?? []).filter(entry => entry !== key), key] } };
  });
  return { ...next, request_history: [...(find.request_history ?? []), { at, by_name: byName, removal: true, files_kept: kept, applicants: [{ applicant: who, removed: [HISTORY_NAME[key] ?? item.name] }] }] };
}
/** Who marked a document as not needed, when and why. Saved on the fact find item, or on the deal document itself. */
export type Waiver = { at: string; by_name?: string | null; reason?: string | null };
/** Anything not approved can be marked as not needed; an approved document keeps its own Remove. */
export const canWaive = (status: BrokerStatus) => status === 'not_sent' || status === 'not_uploaded' || status === 'awaiting_check' || status === 'reupload';
/** Sample mode only: mirrors document_set_needed for a fact find item. Photo ID goes and comes back as one. Files are never touched. */
export function applyDocWaiver(find: FactFindRow, applicantId: string, item: DocItem, needed: boolean, reason: string, byName: string, at = new Date().toISOString()): FactFindRow {
  const key = requestKey(item); let who = '';
  const next = patchApplicant(find, applicantId, applicant => {
    who = applicant.name; const approved = (applicant.document_requests ?? []).filter(row => row.status === 'approved' && !row.removed_at && !row.superseded_at).map(row => row.fact_find_item);
    const keys = (key === PHOTO_ID ? [PHOTO_ID, 'licence_front', 'licence_back', 'passport'] : [key]).filter(entry => needed || !approved.includes(entry));
    const waived = { ...(applicant.doc_waived ?? {}) } as Record<string, unknown>; for (const entry of keys) { if (needed) delete waived[entry]; else waived[entry] = { at, by_name: byName, reason }; }
    return { ...applicant, doc_waived: waived };
  });
  return { ...next, request_history: [...(find.request_history ?? []), waiverEntry(who, HISTORY_NAME[key] ?? item.name, needed, reason, byName, at)] };
}
export const waiverEntry = (applicant: string, document: string, needed: boolean, reason: string, byName: string, at = new Date().toISOString()) => ({ at, by_name: byName, waiver: needed ? 'restored' as const : 'waived' as const, ...(needed ? {} : { reason }), applicants: [{ applicant, documents: [document] }] });
/** What the client's own page reads for this applicant, built the way the fact-find function builds it. */
export function clientDocState(find: FactFindRow, applicant: FactFindApplicantRow) {
  return { purpose: find.doc_purpose ?? null, id_type: applicant.doc_id_type ?? null, mode: isManualMode(applicant.doc_mode) ? 'manual' : applicant.doc_mode ?? null, request: applicant.doc_request ?? null, waived: Object.keys(applicant.doc_waived ?? {}),
    uploads: (applicant.document_requests ?? []).filter(row => !row.removed_at).map(row => ({ item: row.fact_find_item, status: row.status, rejection_reason: row.rejection_reason, external: row.file_name === BANKSTATEMENTS_RECEIVED, files: row.document_request_files as FactFindFileRow[] })) };
}
