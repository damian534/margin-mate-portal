// Pure rules behind the per-person Documents layout: whose document is whose, what each person's progress is, and exactly
// which declined documents one re-request covers.
import { documentUpdates } from '../../supabase/functions/_shared/documentUpdates';
import { applicantDocuments, type FactFindApplicantRow } from './factFindBroker';
import { brokerSummary, type BrokerStatus } from './brokerDocuments';

export const SHARED = 'shared';
export type DealPersonRow = { id: string; name: string; display_order: number };
/** One person on the deal, joining their fact find place with their place on the deal's own document list. */
export type DocumentPerson = { key: string; name: string; primary: boolean; applicant?: FactFindApplicantRow; /** Their id on the deal's own document list, when they are on it. */ dealId?: string };
const same = (a: string, b: string) => a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase();
/**
 * Main applicants are the same person; anyone else is matched by full name only. Two records that do not match stay two
 * people, so a document is never shown under the wrong name.
 */
export function documentPeople(applicants: FactFindApplicantRow[], deal: DealPersonRow[]): DocumentPerson[] {
  const left = [...deal].sort((a, b) => a.display_order - b.display_order);
  const people: DocumentPerson[] = [...applicants].sort((a, b) => a.display_order - b.display_order).map(applicant => {
    const primary = applicant.display_order === 0; const at = left.findIndex(row => primary ? row.display_order === 0 : row.display_order !== 0 && same(row.name, applicant.name)); const row = at < 0 ? undefined : left.splice(at, 1)[0];
    return { key: applicant.id, name: applicant.name, primary, applicant, dealId: row?.id };
  });
  return [...people, ...left.map(row => ({ key: row.id, name: row.name, primary: row.display_order === 0, dealId: row.id }))];
}
/** Shared means exactly this: the saved request names nobody on the deal. It is never worked out from a document's wording. */
export const documentOwner = (people: DocumentPerson[], applicantId: string | null | undefined) => people.find(person => !!applicantId && person.dealId === applicantId)?.key ?? SHARED;

/** "2 of 5 checked OK". A document still waiting for a check never counts as checked. */
export function checkedProgress(statuses: BrokerStatus[]) {
  const s = brokerSummary(statuses);
  return { ...s, label: s.total ? `${s.checked} of ${s.total} checked OK` : s.waived ? 'None needed' : 'Nothing requested', done: s.total > 0 && s.checked === s.total };
}

export type DeclinedDocument = { id: string; name: string; reason: string; source: 'fact_find' | 'deal' };
export type DeclinedDealDocument = { id: string; name: string; rejection_reason?: string | null; applicant_id: string | null };
/**
 * What one “Re-request all declined” covers: every declined document in both lists, under the person it is emailed to. A
 * shared document goes to the main applicant, as every document request on the deal does.
 */
export function declinedByPerson(people: DocumentPerson[], purpose: string | null | undefined, deal: DeclinedDealDocument[], only?: string | null) {
  const main = people.find(person => person.primary)?.key ?? people[0]?.key;
  const own = deal.map(doc => ({ doc, owner: documentOwner(people, doc.applicant_id) })).filter(row => !only || row.owner === only);
  return people.map(person => {
    const factFind: DeclinedDocument[] = person.applicant && (!only || only === person.key) ? documentUpdates(person.applicant, purpose, true).lines.filter(line => line.kind === 'reupload').map(line => ({ id: line.key, name: line.name, reason: person.applicant!.document_requests?.find(row => row.fact_find_item === line.key && !row.removed_at)?.rejection_reason ?? '', source: 'fact_find' })) : [];
    const dealOnes: DeclinedDocument[] = own.filter(row => (row.owner === SHARED ? main : row.owner) === person.key).map(({ doc }) => ({ id: doc.id, name: doc.name, reason: doc.rejection_reason ?? '', source: 'deal' }));
    return { person, documents: [...factFind, ...dealOnes] };
  }).filter(row => row.documents.length > 0);
}
/** Declined, but only asked for “if it applies”: the client email never lists these, so a re-request cannot carry them. */
export const declinedOptional = (person: DocumentPerson, purpose?: string | null) => person.applicant ? (applicantDocuments(person.applicant, purpose)?.lines ?? []).filter(line => line.state === 'flagged' && line.item.optional).map(line => line.item.name) : [];
