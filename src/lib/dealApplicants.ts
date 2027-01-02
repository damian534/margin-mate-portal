// Who is on a deal, for the deal file's header and the Onboarding cards: the main applicant, the contacts linked to the deal and
// everyone on its fact find, each once. Display only: the links themselves are made by the database (sync_deal_applicants).
import type { FactFindRow } from './factFindBroker';

export type DealContactLinks = { co_applicant_contact_id?: string | null; co_applicant_contact_id_2?: string | null; co_applicant_contact_id_3?: string | null };
export type DealContact = { id: string; first_name: string; last_name: string; email?: string | null; phone?: string | null };
const key = (value?: string | null) => (value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const full = (row: { first_name?: string | null; last_name?: string | null }) => `${row.first_name ?? ''} ${row.last_name ?? ''}`.replace(/\s+/g, ' ').trim();
export const linkedIds = (deal: DealContactLinks) => [deal.co_applicant_contact_id ?? null, deal.co_applicant_contact_id_2 ?? null, deal.co_applicant_contact_id_3 ?? null];
/** True when the deal on screen does not show the contacts the database now has for it. */
export const linksDiffer = (deal: DealContactLinks, contacts: (string | null)[]) => linkedIds(deal).some((id, i) => id !== (contacts[i] ?? null));

/** Main applicant first. Two records are one person when the name matches, or the email does and the main applicant does not share it. */
export function dealApplicantNames(deal: DealContactLinks & { first_name?: string | null; last_name?: string | null; email?: string | null }, contacts: Map<string, DealContact>, find?: Pick<FactFindRow, 'fact_find_applicants'> | null): string[] {
  const applicants = [...(find?.fact_find_applicants ?? [])].sort((a, b) => a.display_order - b.display_order); const main = full(deal) || applicants.find(a => a.display_order === 0)?.name.trim() || '';
  const people = main ? [{ name: main, email: '' }] : []; const shared = key(deal.email ?? applicants.find(a => a.display_order === 0)?.email);
  const add = (name: string, email?: string | null) => { const at = key(email) === shared ? '' : key(email); if (name && !people.some(person => key(person.name) === key(name) || (at && person.email === at))) people.push({ name, email: at }); };
  for (const applicant of applicants) if (applicant.display_order > 0) add(applicant.name.trim(), applicant.email);
  for (const id of linkedIds(deal)) { const contact = id ? contacts.get(id) : undefined; if (contact) add(full(contact), contact.email); }
  return people.map(person => person.name);
}
/** "Jordan Joint and Riley Joint" */
export const joinNames = (names: string[]) => names.length < 2 ? names[0] ?? '' : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
