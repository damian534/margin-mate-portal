// Pure rules behind the per-person Documents layout: whose document is whose, what each person's progress is, and exactly
// what is still needed from each person and who each request goes to.
import { PHOTO_ID_LABEL, documentUpdates } from '../../supabase/functions/_shared/documentUpdates';
import { applicantDocuments, type FactFindApplicantRow } from './factFindBroker';
import { brokerSummary, type BrokerStatus } from './brokerDocuments';

export type DealPersonRow = { id: string; name: string; display_order: number };
/** One person on the deal, joining their fact find place with their place on the deal's own document list. */
export type DocumentPerson = { key: string; name: string; primary: boolean; applicant?: FactFindApplicantRow; /** Their id on the deal's own document list, when they are on it. */ dealId?: string };
const same = (a: string, b: string) => a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase();
/**
 * Main applicants are the same person; anyone else is matched by their saved link, then by full name only. Two records that
 * do not match stay two people, so a document is never shown under the wrong name.
 */
export function documentPeople(applicants: FactFindApplicantRow[], deal: DealPersonRow[]): DocumentPerson[] {
  const left = [...deal].sort((a, b) => a.display_order - b.display_order);
  const people: DocumentPerson[] = [...applicants].sort((a, b) => a.display_order - b.display_order).map(applicant => {
    const primary = applicant.display_order === 0; const linked = primary ? -1 : left.findIndex(row => row.display_order !== 0 && row.id === applicant.source_applicant_id); const at = linked >= 0 ? linked : left.findIndex(row => primary ? row.display_order === 0 : row.display_order !== 0 && !applicants.some(other => other.source_applicant_id === row.id) && same(row.name, applicant.name)); const row = at < 0 ? undefined : left.splice(at, 1)[0];
    return { key: applicant.id, name: applicant.name, primary, applicant, dealId: row?.id };
  });
  return [...people, ...left.map(row => ({ key: row.id, name: row.name, primary: row.display_order === 0, dealId: row.id }))];
}
const mainPerson = (people: DocumentPerson[]) => people.find(person => person.primary) ?? people[0];
/** Every document belongs to a named person. One saved against nobody (requested as “Shared” before 2 Jan 2027) is the main applicant's; its saved row is left as it was. */
export const documentOwner = (people: DocumentPerson[], applicantId: string | null | undefined) => people.find(person => !!applicantId && person.dealId === applicantId)?.key ?? mainPerson(people)?.key ?? '';
/** What History says about documents that used to sit under Shared, so the move can be traced. */
export const wasShared = (people: DocumentPerson[], docs: { id: string; name: string; applicant_id: string | null }[]) => docs.filter(doc => !doc.applicant_id).map(doc => ({ id: doc.id, text: `${doc.name} — was shared, now under ${mainPerson(people)?.name ?? 'the main applicant'}. Nothing else about it changed.` }));

/** "2 of 5 approved". A document still waiting for a check never counts as checked. */
export function checkedProgress(statuses: BrokerStatus[]) {
  const s = brokerSummary(statuses);
  return { ...s, label: s.total ? `${s.checked} of ${s.total} approved` : s.waived ? 'None needed' : 'Nothing requested', done: s.total > 0 && s.checked === s.total };
}

export type NeededDocument = {
  /** Unique across people and both lists, and different once its state changes, so a tick never carries over to a new situation. */ key: string;
  /** Whose list it is on. */ owner: string; source: 'fact_find' | 'deal'; id: string; /** The fact find items it stands for: photo ID is asked for once, whichever card is ticked. */ covers: string[];
  name: string; status: 'rejected' | 'not_uploaded' | 'not_sent'; reason: string; /** Rejected, and the client has been emailed for a better copy since. */ asked: boolean; /** False when a request email cannot carry it. */ requestable: boolean;
};
export type NeededDealDocument = { id: string; name: string; status: string; rejection_reason?: string | null; applicant_id: string | null; requested_at?: string | null; reviewed_at?: string | null };
export const NEEDED_LABEL: Record<NeededDocument['status'], string> = { rejected: 'Rejected', not_uploaded: 'Not uploaded', not_sent: 'Not sent to client yet' };
export type NeededGroupKey = 'rejected' | 'still_to_upload';
export const NEEDED_GROUPS: [NeededGroupKey, string][] = [['rejected', 'Rejected — needs a better copy'], ['still_to_upload', 'Still to upload']];
/** The two groups inside one person's Outstanding list. Both feed the same selection and one-email-per-person request. */
export function neededGroups(docs: NeededDocument[]) {
  return NEEDED_GROUPS.map(([key, label]) => ({ key, label, documents: docs.filter(doc => (doc.status === 'rejected' ? 'rejected' : 'still_to_upload') === key) }));
}
/** Everything still needed from the clients, in the order the page lists people: rejected first, then not uploaded. Never anything waiting for our own check. */
export function neededDocuments(people: DocumentPerson[], purpose: string | null | undefined, deal: NeededDealDocument[]): NeededDocument[] {
  const make = (row: Omit<NeededDocument, 'key'>): NeededDocument => ({ ...row, key: [row.owner, row.source, row.id, row.status, row.asked ? 'asked' : ''].join(':') });
  const own = deal.map(doc => make({ owner: documentOwner(people, doc.applicant_id), source: 'deal', id: doc.id, covers: [], name: doc.name, status: doc.status === 'rejected' ? 'rejected' : doc.requested_at ? 'not_uploaded' : 'not_sent', reason: doc.status === 'rejected' ? doc.rejection_reason ?? '' : '', asked: doc.status === 'rejected' && !!doc.requested_at && !!doc.reviewed_at && Date.parse(doc.requested_at) > Date.parse(doc.reviewed_at), requestable: true }));
  const rejectedFirst = (rows: NeededDocument[]) => [...rows.filter(row => row.status === 'rejected'), ...rows.filter(row => row.status !== 'rejected')];
  return people.flatMap(person => {
    const { applicant } = person; const mine = own.filter(row => row.owner === person.key); if (!applicant) return rejectedFirst(mine);
    const reasonFor = (item: string) => applicant.document_requests?.find(row => row.fact_find_item === item && !row.removed_at)?.rejection_reason ?? '';
    const listed = documentUpdates(applicant, purpose, true).lines.map(line => make({ owner: person.key, source: 'fact_find', id: line.key, covers: line.name === PHOTO_ID_LABEL ? [line.key, 'photo_id', 'licence_front', 'licence_back', 'passport'] : [line.key], name: line.name, status: line.kind === 'reupload' ? 'rejected' : 'not_uploaded', reason: line.kind === 'reupload' ? reasonFor(line.key) : '', asked: line.kind === 'reupload' && !!applicant.doc_updates?.[line.key]?.sent_at, requestable: true }));
    // Only asked for “if it applies”, so no request email lists it: shown, and never tickable.
    const optional = (applicantDocuments(applicant, purpose)?.lines ?? []).filter(line => line.state === 'flagged' && line.item.optional).map(line => make({ owner: person.key, source: 'fact_find', id: line.item.key, covers: [line.item.key], name: line.item.name, status: 'rejected', reason: reasonFor(line.item.key), asked: false, requestable: false }));
    return rejectedFirst([...listed, ...optional, ...mine]);
  });
}
/** Ticked to begin with: every rejected document the client has not already been asked to send again. */
export const startsTicked = (doc: NeededDocument) => doc.requestable && doc.status === 'rejected' && !doc.asked;
export type RequestGroup = { person: DocumentPerson; documents: NeededDocument[] };
/** Who a selection is emailed to: one group, and so one email, per person. */
export function requestGroups(people: DocumentPerson[], docs: NeededDocument[]): RequestGroup[] {
  return people.map(person => ({ person, documents: docs.filter(doc => doc.requestable && doc.owner === person.key) })).filter(group => group.documents.length > 0);
}
