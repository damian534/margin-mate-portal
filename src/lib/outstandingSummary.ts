// One deal's outstanding documents, per person, as plain data and as words. It is built from the very rows the Documents tab
// shows, so the assistant reading the page, the copied text and the screen can never disagree, and nobody sees more than the
// page already gives them. Names and reasons only: never files, links, contact details or answers.
import { checkedProgress, neededGroups, type DocumentPerson, type NeededDocument } from './documentPeople';
import type { BrokerStatus } from './brokerDocuments';

export type MirDocument = { name: string; status: string; applicant_id: string | null; rejection_reason?: string | null; lender?: string | null; due?: string | null };
export type OutstandingMir = { document: string; lender: string | null; due_date: string | null; status: 'rejected' | 'still_to_upload'; what_to_fix: string | null };
export type OutstandingPerson = {
  name: string; rejected: { document: string; what_to_fix: string | null; asked_again: boolean }[]; still_to_upload: { document: string; sent_to_client: boolean }[];
  counts: { rejected: number; still_to_upload: number; awaiting_check: number; approved: number }; /** Lender requests, kept apart from the counts above. */ lender_requests: OutstandingMir[];
};
export type OutstandingSummary = { format: 'margin-outstanding-v1'; deal_id: string | null; outstanding_total: number; people: OutstandingPerson[] };

export function outstandingSummary({ dealId, people, needed, statuses, mir = [], ownerOf }: { dealId?: string | null; people: DocumentPerson[]; needed: NeededDocument[]; statuses: (person: DocumentPerson) => BrokerStatus[]; mir?: MirDocument[]; /** Whose lender document it is. */ ownerOf: (applicantId: string | null) => string }): OutstandingSummary {
  return { format: 'margin-outstanding-v1', deal_id: dealId ?? null, outstanding_total: needed.length, people: people.map(person => {
    const [back, open] = neededGroups(needed.filter(doc => doc.owner === person.key)).map(group => group.documents); const progress = checkedProgress(statuses(person));
    return { name: person.name, rejected: back.map(doc => ({ document: doc.name, what_to_fix: doc.reason || null, asked_again: doc.asked })), still_to_upload: open.map(doc => ({ document: doc.name, sent_to_client: doc.status !== 'not_sent' })),
      counts: { rejected: back.length, still_to_upload: open.length, awaiting_check: progress.toCheck, approved: progress.checked },
      lender_requests: mir.filter(doc => ownerOf(doc.applicant_id) === person.key && (doc.status === 'pending' || doc.status === 'rejected')).map(doc => ({ document: doc.name, lender: doc.lender ?? null, due_date: doc.due?.slice(0, 10) ?? null, status: doc.status === 'rejected' ? 'rejected' as const : 'still_to_upload' as const, what_to_fix: doc.rejection_reason || null })) };
  }) };
}
const day = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
/** The same summary to paste into a message or a note. */
export function summaryText(summary: OutstandingSummary, now = new Date()) {
  const people = summary.people.map(person => {
    const { counts } = person; const lines = [`${person.name}`];
    if (counts.rejected) lines.push(`Rejected (${counts.rejected})`, ...person.rejected.map(doc => `• ${doc.document}${doc.what_to_fix ? ` — to fix: ${doc.what_to_fix}` : ''}`));
    if (counts.still_to_upload) lines.push(`Still to upload (${counts.still_to_upload})`, ...person.still_to_upload.map(doc => `• ${doc.document}${doc.sent_to_client ? '' : ' (not requested yet)'}`));
    if (!counts.rejected && !counts.still_to_upload) lines.push('Nothing outstanding');
    lines.push(`Awaiting our check: ${counts.awaiting_check} · Approved: ${counts.approved}`);
    if (person.lender_requests.length) lines.push(`Lender requests (${person.lender_requests.length})`, ...person.lender_requests.map(doc => `• ${doc.document}${doc.lender ? ` — ${doc.lender}` : ''}${doc.due_date ? `, due ${day(doc.due_date)}` : ''}${doc.what_to_fix ? ` — to fix: ${doc.what_to_fix}` : ''}`));
    return lines.join('\n');
  });
  return [`Documents outstanding — ${now.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })}`, ...people].join('\n\n');
}
