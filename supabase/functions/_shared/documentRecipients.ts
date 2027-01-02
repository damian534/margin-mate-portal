// Who a document request or reminder goes to on a deal. Dependency-free: the send functions, the daily reminder job and
// the tests share these rules. Everything here is worked out from saved records, never from the browser, and every
// applicant stands alone: their own address, their own greeting, their own documents and their own link.
const EMAIL = /^[^\s@,;<>()"']+@[^\s@,;<>()"']+\.[A-Za-z]{2,}$/;
export const validAddress = (value?: string | null): string | null => { const email = (value ?? '').trim(); return email.length <= 254 && EMAIL.test(email) ? email : null; };
const key = (value?: string | null) => (value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
export const sameAddress = (a?: string | null, b?: string | null) => !!key(a) && key(a) === key(b);
export const sameName = sameAddress;
export const firstNameOf = (name?: string | null) => (name ?? '').trim().split(/\s+/)[0] || 'there';

export type DealPerson = { id: string; name: string; email?: string | null; display_order?: number | null };
export type FactFindPerson = { id: string; name: string; email?: string | null; display_order: number; source_applicant_id?: string | null };
export type DealLead = { first_name?: string | null; last_name?: string | null; email?: string | null };
export type Recipient = { applicantId: string; name: string; firstName: string; primary: boolean; /** Null when nothing usable is saved. */ email: string | null; /** What is saved, when it is not a usable address. */ badEmail: string | null };

/** The deal's own record of a fact find applicant: linked by id, otherwise the same name. */
const dealRecord = (person: FactFindPerson, deal: DealPerson[]) => deal.find(row => row.id === person.source_applicant_id) ?? deal.find(row => key(row.name) === key(person.name));
/**
 * Every applicant on the fact find, main applicant first. The main applicant's address is the deal's; a co-applicant's is the
 * one staff keep on the deal, falling back to the one on their fact find.
 */
export function factFindRecipients(lead: DealLead, people: FactFindPerson[], deal: DealPerson[] = []): Recipient[] {
  return [...people].sort((a, b) => a.display_order - b.display_order).map(person => {
    const primary = person.display_order === 0; const saved = dealRecord(person, deal);
    const options = primary ? [lead.email, saved?.email, person.email] : [saved?.email, person.email];
    return { applicantId: person.id, name: person.name.trim() || (primary ? 'Main applicant' : 'Co-applicant'), firstName: (primary ? (lead.first_name ?? '').trim() : '') || firstNameOf(person.name), primary,
      email: options.map(validAddress).find(Boolean) ?? null, badEmail: options.map(value => (value ?? '').trim()).find(Boolean) ?? null };
  }).map(person => ({ ...person, badEmail: person.email ? null : person.badEmail }));
}
export type DealDocument = { id: string; name: string; status: string; rejection_reason?: string | null; applicant_id?: string | null };
/**
 * The deal documents one person's upload page lists: theirs alone. The main applicant also holds any saved against nobody on the
 * deal (requested before every document had a person). A link that names nobody is the main applicant's.
 */
export function documentsOnLink<T extends { applicant_id?: string | null }>(deal: Pick<DealPerson, 'id' | 'display_order'>[], applicantId: string | null, docs: T[]): T[] {
  const main = deal.find(row => (row.display_order ?? 0) === 0)?.id ?? null; const known = new Set(deal.map(row => row.id));
  return applicantId && applicantId !== main ? docs.filter(doc => doc.applicant_id === applicantId) : docs.filter(doc => !doc.applicant_id || doc.applicant_id === main || !known.has(doc.applicant_id));
}
/** The deal's own record for a fact find applicant, and the deal documents emailed to them: their own, and for the main applicant those saved against nobody too. */
export function dealDocumentsFor(person: FactFindPerson, deal: DealPerson[], docs: DealDocument[]): { dealApplicantId: string | null; documents: DealDocument[] } {
  const primary = person.display_order === 0; const row = primary ? deal.find(one => one.display_order === 0) : dealRecord(person, deal.filter(one => one.display_order !== 0));
  return { dealApplicantId: row?.id ?? null, documents: docs.filter(doc => (doc.status === 'pending' || doc.status === 'rejected') && (doc.applicant_id ? doc.applicant_id === row?.id : primary)) };
}
/** People on the deal who have no place on the fact find, so they have no personal link and cannot be emailed from it. */
export function notOnFactFind(lead: DealLead, people: FactFindPerson[], deal: DealPerson[], contact?: { name: string; email?: string | null } | null): string[] {
  const known = (name: string, email?: string | null) => key(name) === key(`${lead.first_name ?? ''} ${lead.last_name ?? ''}`) || people.some(person => key(person.name) === key(name) || (person.display_order !== 0 && sameAddress(person.email, email)));
  const missing = deal.filter(row => row.display_order !== 0 && !people.some(person => person.source_applicant_id === row.id) && !known(row.name, row.email)).map(row => row.name.trim());
  if (contact?.name.trim() && !known(contact.name, contact.email) && !deal.some(row => key(row.name) === key(contact.name) || sameAddress(row.email, contact.email))) missing.push(contact.name.trim());
  return [...new Set(missing.filter(Boolean))];
}
/** One applicant of the deal's own document list. A null id is the main applicant before they have a saved row. */
export function dealRecipient(lead: DealLead, deal: DealPerson[], applicantId: string | null): { applicantId: string | null; name: string; email: string | null } | null {
  const row = applicantId ? deal.find(person => person.id === applicantId) : deal.find(person => (person.display_order ?? 0) === 0);
  if (applicantId && !row) return null;
  const primary = !row || (row.display_order ?? 0) === 0;
  return { applicantId: row?.id ?? null, name: row?.name.trim() || `${lead.first_name ?? ''} ${lead.last_name ?? ''}`.trim(), email: validAddress(row?.email) ?? (primary ? validAddress(lead.email) : null) };
}

// ── Reminders ────────────────────────────────────────────────────────────────────────────────────────────────────
export type PastSend = { lead_id: string; recipient_email?: string | null; recipient_name?: string | null; day_offset: number };
/** Two applicants can share one address. Then the name tells their reminders apart; otherwise the address alone does. */
export const sharesAddress = (email: string, all: { email: string | null }[]) => all.filter(person => sameAddress(person.email, email)).length > 1;
/** True when this person's reminder for this day has already been claimed or sent, whatever became of it. */
export const alreadyReminded = (past: PastSend[], leadId: string, day: number, email: string, name: string, shared: boolean) =>
  past.some(row => row.lead_id === leadId && row.day_offset === day && sameAddress(row.recipient_email, email) && (!shared || key(row.recipient_name) === key(name)));

export type PendingDoc = { name: string; section: string | null; applicant_id: string | null };
export type DealReminder = { applicantId: string | null; name: string; email: string; shared: boolean; docs: PendingDoc[] };
/**
 * Splits a deal's outstanding documents between its applicants: each is reminded only of their own. Documents with no
 * applicant belong to the main applicant. Someone with no usable address is left out, never passed to another applicant.
 */
export function dealReminders(lead: DealLead, deal: DealPerson[], docs: PendingDoc[]): DealReminder[] {
  const groups = new Map<string, DealReminder>();
  for (const doc of docs) {
    const who = (doc.applicant_id ? dealRecipient(lead, deal, doc.applicant_id) : null) ?? dealRecipient(lead, deal, null);
    if (!who?.email) continue;
    const id = who.applicantId ?? 'main'; const group = groups.get(id) ?? { applicantId: who.applicantId, name: who.name, email: who.email, shared: false, docs: [] };
    group.docs.push(doc); groups.set(id, group);
  }
  const all = [...groups.values()];
  return all.map(group => ({ ...group, shared: sharesAddress(group.email, all) }));
}
