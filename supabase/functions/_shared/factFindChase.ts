// The chase for documents requested through a fact find. Pure, so the daily job and the tests share one rule set.
// A chase starts only from a document request email that staff confirmed, runs as ONE sequence per file whether the
// fact find is finished or not, lists only what is still outstanding, and stops by itself once everything is in.
import { BANKSTATEMENTS_RECEIVED, checklistFor, hasRequest, itemComplete, type DocRequest, type DocUpload } from './factFindDocuments.ts';
import { factFindRecipients, sameAddress, sharesAddress, validAddress, type DealLead, type DealPerson } from './documentRecipients.ts';

/** Days after the first request email on which a reminder goes: the same taper as the deal documents reminder. */
export const CHASE_DAYS = [2, 4, 7, 11, 16, 22, 30] as const;
/** Requests emailed before this went live are never chased, so nobody is surprised by a reminder for an old request. */
export const CHASE_FROM = '2026-12-21T02:30:00.000Z';
export const CHASE_SELECT = 'id,deal_id,doc_purpose,email_history,fact_find_applicants(id,name,email,source_applicant_id,display_order,signed_at,doc_id_type,doc_mode,doc_request,doc_waived,answers,fact_find_links(id),document_requests(fact_find_item,status,rejection_reason,file_name,document_request_files(id)))';

type Row = { fact_find_item?: string | null; status?: string | null; rejection_reason?: string | null; file_name?: string | null; document_request_files?: { id: string }[] | null };
export type ChasePerson = { id: string; name: string; email?: string | null; source_applicant_id?: string | null; display_order: number; signed_at?: string | null; doc_id_type?: string | null; doc_mode?: string | null; doc_request?: DocRequest | null; doc_waived?: Record<string, unknown> | null; answers?: unknown; fact_find_links?: { id: string }[] | null; document_requests?: Row[] | null };
export type ChaseFind = { doc_purpose?: string | null; email_history?: { at?: string; kind?: string; to?: string; link_id?: string | null }[] | null; fact_find_applicants?: ChasePerson[] | null };
export type ChasePlan = { start: string; dayOffset: number; people: { applicantId: string; name: string; primary: boolean; names: string[] }[] };

const uploadsOf = (person: ChasePerson): DocUpload[] => (person.document_requests ?? []).map(row => ({ item: row.fact_find_item ?? null, status: row.status ?? '', rejection_reason: row.rejection_reason, external: row.file_name === BANKSTATEMENTS_RECEIVED, files: row.document_request_files ?? [] })) as DocUpload[];
/** What each applicant with a request still owes: received, checked or waived items are left out. */
export function outstandingDocuments(find: ChaseFind): ChasePlan['people'] {
  return [...(find.fact_find_applicants ?? [])].sort((a, b) => a.display_order - b.display_order).flatMap(person => {
    if (!hasRequest(person.doc_request)) return [];
    const uploads = uploadsOf(person); const waived = person.doc_waived ?? {};
    const items = checklistFor({ purpose: find.doc_purpose, idType: person.doc_id_type, answers: person.answers as never, mode: 'manual', request: person.doc_request, uploads }) ?? [];
    const names = items.filter(item => !item.optional && !(item.key in waived) && !itemComplete(item.key, uploads)).map(item => item.name);
    return names.length ? [{ applicantId: person.id, name: person.name, primary: person.display_order === 0, names: [...new Set(names)] }] : [];
  });
}
const requestEmails = (find: ChaseFind) => (find.email_history ?? []).filter(entry => entry?.kind === 'document_request' && entry.at && entry.to && entry.at >= CHASE_FROM).sort((a, b) => a.at!.localeCompare(b.at!));
/** The first confirmed document request email starts the chase for everyone on the file; later ones never start a second. */
export function chaseStart(find: ChaseFind): { at: string } | null {
  const sent = requestEmails(find);
  return sent.length ? { at: sent[0].at! } : null;
}
const dayStart = (date: Date) => Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
/** Null when nothing was emailed or nothing is outstanding; otherwise where the file is in its one sequence today. */
export function chasePlan(find: ChaseFind, now: Date): ChasePlan | null {
  const start = chaseStart(find); if (!start) return null;
  const people = outstandingDocuments(find); if (!people.length) return null;
  return { start: start.at, dayOffset: Math.floor((dayStart(now) - dayStart(new Date(start.at))) / 86_400_000), people };
}
export const chaseDue = (plan: ChasePlan | null) => !!plan && (CHASE_DAYS as readonly number[]).includes(plan.dayOffset);
export type ChaseRecipient = { applicantId: string; /** How the email greets them. */ firstName: string; name: string; /** Null: no usable address, so they are left out and nobody else is asked for their documents. */ to: string | null; shared: boolean; names: string[] };
/**
 * Everyone who still owes something, each with their own address, greeting and documents. The main applicant's reminder goes
 * where their latest request went, in case staff corrected the address; a co-applicant's goes to the one saved for them.
 */
export function chaseRecipients(find: ChaseFind, plan: ChasePlan, lead: DealLead, deal: DealPerson[] = []): ChaseRecipient[] {
  const everyone = factFindRecipients(lead, find.fact_find_applicants ?? [], deal);
  const others = everyone.filter(person => !person.primary);
  const corrected = requestEmails(find).map(entry => entry.to!).filter(to => sameAddress(to, lead.email) || !others.some(person => sameAddress(person.email, to))).map(validAddress).filter(Boolean).at(-1);
  const all = everyone.map(person => person.primary ? { ...person, email: corrected ?? person.email } : person);
  return plan.people.flatMap(owing => {
    const person = all.find(one => one.applicantId === owing.applicantId);
    return person ? [{ applicantId: person.applicantId, firstName: person.firstName, name: owing.name, to: person.email, shared: !!person.email && sharesAddress(person.email, all), names: owing.names }] : [];
  });
}
/** The audit entry a sent reminder leaves on the fact find. */
export const chaseAuditEntry = (person: ChaseRecipient, day: number, subject: string, at: Date, linkId: string) => ({ at: at.toISOString(), kind: 'document_reminder', by_name: 'Automatic reminder', to: person.to, subject, link_included: true, link_id: linkId, day, outstanding: person.names.length });
