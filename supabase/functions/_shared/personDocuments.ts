// One upload page per person: everything asked of them, from their fact find and from the deal's own list, as one set of
// documents. Dependency-free: the fact-find function, the reminders, sample mode and the tests share these rules.
import { BANK_STATEMENTS_SECTION, isBankStatementRequest, type DocItem, type DocUpload } from './factFindDocuments.ts';
import { dealDocumentsFor, documentsOnLink, type DealPerson, type FactFindPerson } from './documentRecipients.ts';

const PREFIX = 'deal:';
export const dealItemKey = (id: string) => `${PREFIX}${id}`;
/** The deal document behind a page item, or null for a fact find item. */
export const dealItemId = (key: string) => key.startsWith(PREFIX) ? key.slice(PREFIX.length) : null;
/** How a lender's request reads to a client. */
export const LENDER_SECTION = 'For your lender';

export function portalSection(doc: { name: string; description?: string | null; section?: string | null }) {
  if (doc.section?.trim()) return doc.section.trim();
  const text = `${doc.name} ${doc.description || ''}`.toLowerCase();
  if (/(driver|licence|license|passport|medicare|identity|id\b)/.test(text)) return 'Identity';
  if (/(payslip|pay slip|income statement|salary|employment|mygov)/.test(text)) return 'Income';
  if (/(bank|statement|savings|everyday|account)/.test(text)) return BANK_STATEMENTS_SECTION;
  if (/(tax|ato|return)/.test(text)) return 'Tax Returns';
  return 'Other';
}
/** The deal's own documents that belong to this fact find applicant, and to nobody else. */
export function personDealDocuments<T extends { applicant_id?: string | null }>(person: FactFindPerson, deal: DealPerson[], docs: T[]): T[] {
  if (person.display_order === 0) return documentsOnLink(deal, null, docs);
  const { dealApplicantId } = dealDocumentsFor(person, deal, []);
  return dealApplicantId ? docs.filter(doc => doc.applicant_id === dealApplicantId) : [];
}
/** The other way round: the fact find applicant a deal applicant is, so an older upload link opens that person's page. Null when they are not on it. */
export function factFindPersonFor<T extends FactFindPerson>(people: T[], deal: DealPerson[], dealApplicantId: string | null): T | null {
  const row = dealApplicantId ? deal.find(one => one.id === dealApplicantId) : deal.find(one => (one.display_order ?? 0) === 0);
  if (dealApplicantId && !row) return null;
  if (!row || (row.display_order ?? 0) === 0) return people.find(person => person.display_order === 0) ?? null;
  return people.find(person => person.display_order !== 0 && dealDocumentsFor(person, deal, []).dealApplicantId === row.id) ?? null;
}
export type PageDealDocument = { id: string; name: string; description?: string | null; section?: string | null; status: string; rejection_reason?: string | null; file_name?: string | null; is_mir?: boolean | null; files?: { id: string; file_name: string; uploaded_at?: string }[] };
/** Deal documents in the shape the one upload page lists. */
export function dealPageItems(docs: PageDealDocument[]): { items: DocItem[]; uploads: DocUpload[] } {
  return {
    items: docs.map(doc => ({ key: dealItemKey(doc.id), group: 'docs', name: doc.name, hint: doc.description?.trim() ?? '', multiple: true, section: doc.is_mir ? LENDER_SECTION : isBankStatementRequest(doc) ? BANK_STATEMENTS_SECTION : portalSection(doc) })),
    // A document marked complete without a file (statements sent through a link) still counts as in.
    uploads: docs.filter(doc => doc.status !== 'pending' || doc.files?.length).map(doc => ({ item: dealItemKey(doc.id), status: doc.status, rejection_reason: doc.rejection_reason ?? null, files: doc.files?.length ? doc.files : [{ id: doc.id, file_name: doc.file_name || (doc.status === 'approved' ? 'Already with your broker' : 'Sent') }] })),
  };
}
