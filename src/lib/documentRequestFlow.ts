// Pure rules behind the one “Request documents” flow: what can be asked of each person, what they have already been asked for,
// what a whole checklist ticks, and exactly what one review would save and email. Nothing here saves or sends.
import { PHOTO_ID, MAX_CUSTOM_ITEMS, YEAR_MAX, documentCatalogue, hasRequest, isBankStatementItem, isBankStatementRequest, isCustomKey, isYearKey, requestKey, requestOnChecklist, yearFor, yearParts, type CustomDoc } from '../../supabase/functions/_shared/factFindDocuments';
import { PHOTO_ID_LABEL, documentUpdates, isAsked, plainLine } from '../../supabase/functions/_shared/documentUpdates';
import { documentRequestBody, DOCUMENT_REQUEST_SUBJECT } from '../../supabase/functions/_shared/connectEmail';
import { applicantDocuments, type FactFindApplicantRow, type FactFindRow } from './factFindBroker';
import { portalSection, requestedOn, statusFromRequest, statusFromState, type BrokerStatus } from './brokerDocuments';
import { applyRequest, cleanCustomName, cleanCustomNote, fullPreset, newCustomKey, normalise, startingSelection, type Selection, type Selections } from './factFindRequest';
import { SHARED, requestGroups, type DocumentPerson, type NeededDocument, type RequestGroup } from './documentPeople';

export const REQUEST_GROUPS = ['ID', 'Income', 'Bank statements', 'Property', 'Other'] as const;
export type RequestGroupName = typeof REQUEST_GROUPS[number];
const PROPERTY = ['rates_notice', 'rental_income', 'rental_ledger', 'contract_of_sale'];
const groupOf = (section: string, key = ''): RequestGroupName => PROPERTY.includes(key) ? 'Property' : section === 'Identity' ? 'ID' : section === 'Income' || section === 'Tax Returns' ? 'Income' : section === 'Bank Statements' ? 'Bank statements' : 'Other';

export type Extra = { key: string; name: string; note: string; section: string };
/** What is ticked for one person in the open window. It lives on screen only. */
export type Pick = { items: string[]; extras: Extra[]; years: Record<string, string> };
export type Picks = Record<string, Pick>;
export const NO_PICK: Pick = { items: [], extras: [], years: {} };
type DealDoc = { id: string; name: string; description: string | null; section: string | null; status: string; requested_at: string | null };
export type Choice = {
  key: string; name: string; hint: string; section: string; group: RequestGroupName; bank: boolean; suggested: boolean; /** Carries a year or period. */ year: string | null;
  /** Where it already stands for this person; null when they have never been asked. */ status: BrokerStatus | null; requestedAt: string | null;
  /** Free to tick: never asked for, or on the list but not sent yet. */ open: boolean; /** The deal document already on the list for it. */ dealId?: string;
};
const same = (a: string, b: string) => cleanCustomName(a).toLowerCase() === cleanCustomName(b).toLowerCase();
const LICENCE = ['licence_front', 'licence_back', 'passport'];
/** The standard document these words ask for, if it is one of `keys`. Wording that asks for something more stays its own document. */
export function standardKey(name: string, choices: Few<Choice, 'key' | 'name'>[]): string | null {
  const exact = choices.find(choice => same(choice.name, name)); if (exact) return exact.key;
  if (/birth certificate/i.test(name)) return null;
  const keys = choices.map(choice => choice.key); const found = requestOnChecklist(name, keys.includes(PHOTO_ID) ? [...keys, ...LICENCE] : keys);
  // “Car loan statement” names one loan, so it is not every existing loan's statement.
  return found === 'loan_statements' ? null : found && LICENCE.includes(found) ? PHOTO_ID : found;
}
type Few<T, K extends keyof T> = { [P in K]: T[P] };
const overall = (statuses: BrokerStatus[]): BrokerStatus | null => (['reupload', 'not_uploaded', 'awaiting_check', 'checked', 'waived', 'not_sent'] as const).find(status => statuses.includes(status)) ?? null;
/** Already on the person's saved list, so a new request adds to it and never replaces it. */
export const savedSelection = (applicant: FactFindApplicantRow, purpose?: string | null): Selection => hasRequest(applicant.doc_request) || (applicant.signed_at && applicant.doc_mode !== 'manual') ? startingSelection(applicant, purpose) : { items: [], custom: [] };

/** Every document that can be asked of one person (or Shared), with the ones already asked for marked rather than offered again. */
export function requestChoices(find: FactFindRow | null, applicant: FactFindApplicantRow | undefined, docs: DealDoc[], years: Record<string, string> = {}): Choice[] {
  const saved = applicant?.doc_request?.years ?? {}; const shownYears = { ...saved, ...years }; const suggested = new Set(applicant ? fullPreset(applicant, find?.doc_purpose) : []);
  const lines = applicant && find ? applicantDocuments(applicant, find.doc_purpose)?.lines ?? [] : []; const choices: Choice[] = []; const entries = (applicant?.doc_updates ?? {}) as Record<string, { at: string; sent_at?: string | null }>;
  for (const item of documentCatalogue(applicant?.doc_id_type, applicant?.answers, { custom: applicant?.doc_request?.custom, years: shownYears })) {
    const key = requestKey(item); if (choices.some(choice => choice.key === key)) continue;
    const own = lines.filter(line => requestKey(line.item) === key); let status = overall(own.map(line => statusFromState(line.state)));
    // Saved on their list but never emailed: it can still go in this request.
    if (status === 'not_uploaded' && isAsked(entries[key] as never)) status = 'not_sent';
    choices.push({ key, name: key === PHOTO_ID ? PHOTO_ID_LABEL : item.name, hint: key === PHOTO_ID ? 'Driver licence (front and back) or passport photo page.' : item.hint, section: item.section, group: groupOf(item.section, key), bank: isBankStatementItem(item), suggested: suggested.has(key), year: isYearKey(key) ? yearFor(key, shownYears) : null,
      status, requestedAt: status && status !== 'not_sent' && applicant && find ? requestedOn(find, applicant, own[0].item) : null, open: !status || status === 'not_sent' });
  }
  const standard = choices.filter(choice => !isCustomKey(choice.key)); const other: Choice[] = [];
  for (const doc of docs) {
    const status = statusFromRequest(doc); const key = standardKey(doc.name, standard); const at = choices.findIndex(choice => choice.key === key);
    const held = { status, requestedAt: doc.requested_at, open: status === 'not_sent', dealId: doc.id };
    if (at >= 0 && !choices[at].status) choices[at] = { ...choices[at], name: doc.name, year: null, ...held };
    else other.push({ key: `deal:${doc.id}`, name: doc.name, hint: doc.description ?? '', section: portalSection(doc), group: groupOf(portalSection(doc)), bank: isBankStatementRequest(doc), suggested: false, year: null, ...held });
  }
  return [...choices, ...other];
}
/** What is really ticked: a document asked for meanwhile is left out. */
export const pickedChoices = (choices: Choice[], pick: Pick = NO_PICK) => choices.filter(choice => choice.open && pick.items.includes(choice.key));
export const pickCount = (choices: Choice[], pick: Pick = NO_PICK) => pickedChoices(choices, pick).length + pick.extras.length;

const room = (applicant: FactFindApplicantRow | undefined, pick: Pick) => applicant ? MAX_CUSTOM_ITEMS - (applicant.doc_request?.custom ?? []).length - pick.extras.length : Infinity;
/** “Add something else”: a name and what they should send. Only the open window changes. */
export function addExtra(pick: Pick, choices: Choice[], applicant: FactFindApplicantRow | undefined, entry: { name: string; note: string; section?: string }, makeKey = newCustomKey): { pick: Pick; problem?: undefined } | { problem: string; pick?: undefined } {
  const name = cleanCustomName(entry.name); if (!name) return { problem: 'Give the document a name.' };
  const match = choices.find(choice => same(choice.name, name));
  if (match && !match.open) return { problem: `“${match.name}” has already been requested, so it was not added again.` };
  if (match) return { pick: { ...pick, items: [...new Set([...pick.items, match.key])] } };
  if (pick.extras.some(extra => same(extra.name, name))) return { problem: `“${name}” is already in this request.` };
  if (room(applicant, pick) < 1) return { problem: `Each person can have up to ${MAX_CUSTOM_ITEMS} added documents. Nothing was added.` };
  return { pick: { ...pick, extras: [...pick.extras, { key: makeKey(), name, note: cleanCustomNote(entry.note), section: entry.section ?? 'Additional' }] } };
}
/** Settings' checklist names in plain words. */
export const checklistLabel = (name: string) => /^payg$/i.test(name.trim()) ? 'PAYG employee' : /^sole trader$/i.test(name.trim()) ? 'Sole trader' : /^company\s*\/\s*trust$/i.test(name.trim()) ? 'Company or trust' : name;
export type ChecklistItem = { section: string; name: string; description?: string; label?: string; year?: string };
/** Ticks everything on one checklist from Settings. Standard documents are ticked once, anything else keeps its own wording, and nothing already requested is asked for twice. */
export function applyChecklist(items: ChecklistItem[], pick: Pick, choices: Choice[], applicant: FactFindApplicantRow | undefined, makeKey = newCustomKey) {
  let next = pick; let already = 0; let full = 0; const years: Record<string, string[]> = {};
  for (const item of items) {
    const key = standardKey(item.name, choices); const choice = choices.find(one => one.key === key);
    if (choice && !choice.open) { already++; continue; }
    if (choice) { next = { ...next, items: [...new Set([...next.items, choice.key])] }; (years[choice.key] ??= []).push(yearParts(item).year); continue; }
    if (next.extras.some(extra => same(extra.name, item.name))) continue;
    const note = /^use https?:/i.test(item.description?.trim() ?? '') ? '' : item.description ?? '';
    const added = addExtra(next, choices, applicant, { name: item.name, note, section: item.section }, makeKey); if (added.pick) next = added.pick; else full++;
  }
  // One item with a year sets it; several years of the same thing are one document covering them all.
  const set = Object.entries(years).filter(([key, list]) => isYearKey(key) && list.length === 1 && list[0]).map(([key, list]) => [key, list[0].slice(0, YEAR_MAX)]);
  return { pick: { ...next, years: { ...next.years, ...Object.fromEntries(set) } }, added: next.items.length + next.extras.length - pick.items.length - pick.extras.length, already, full };
}

/** A new document for the deal's own list. Its id is made here, so the reviewed email and the saved row are the same document. */
export type NewDealDocument = { id: string; /** The person's id on the deal's list; null is shared. */ applicant_id: string | null; name: string; description: string | null; section: string };
export type RequestDraft = { picks: Picks; /** The fact find as it would read once saved. */ after: FactFindRow | null; rows: NewDealDocument[]; groups: RequestGroup[] };
/** The saved list plus the ticks, for the applicants who keep their documents on the fact find. */
export function draftSelections(find: FactFindRow, people: DocumentPerson[], picks: Picks, docs: (owner: string) => DealDoc[], only?: string[]): Selections {
  return Object.fromEntries(find.fact_find_applicants.flatMap(applicant => {
    const person = people.find(one => one.applicant?.id === applicant.id); const pick = person && picks[person.key]; if (!person || !pick || (only && !only.includes(person.key))) return [];
    const items = pickedChoices(requestChoices(find, applicant, docs(person.key), pick.years), pick).filter(choice => !choice.dealId).map(choice => choice.key); if (!items.length && !pick.extras.length) return [];
    const base = savedSelection(applicant, find.doc_purpose); const custom: CustomDoc[] = pick.extras.map(({ key, name, note, section }) => ({ key, name, section, ...(note ? { note } : {}) }));
    // A year typed here belongs to what was ticked here: a document already requested keeps its own.
    const years = Object.fromEntries(Object.entries(pick.years).filter(([key]) => items.includes(key)));
    return [[applicant.id, normalise(applicant, { items: [...base.items, ...items, ...custom.map(doc => doc.key)], custom: [...base.custom, ...custom], years: { ...(base.years ?? {}), ...years } }, find.doc_purpose)]];
  }));
}
/**
 * Exactly what a review shows, saves and emails. Someone on the fact find is asked through their own link; anyone else, and
 * Shared, through the deal's upload page. Both end up in the same one email per person.
 */
export function draftRequest({ find, people, picks, docs, bankUrl, newId = () => crypto.randomUUID() }: { find: FactFindRow | null; people: DocumentPerson[]; picks: Picks; docs: (owner: string) => DealDoc[]; bankUrl?: string; newId?: () => string }): RequestDraft {
  const selections = find ? draftSelections(find, people, picks, docs) : {}; const after = find && Object.keys(selections).length ? applyRequest(find, selections, 'You').find : find;
  const needed: NeededDocument[] = []; const held: NeededDocument[] = []; const fresh: (Omit<NewDealDocument, 'id'> & { owner: string; note: string })[] = [];
  const make = (owner: string, source: NeededDocument['source'], id: string, name: string, reason: string, covers: string[] = []): NeededDocument => ({ key: `new:${owner}:${id}`, owner, source, id, covers, name, status: 'not_sent', reason, asked: false, requestable: true });
  for (const owner of [...people.map(person => person.key), SHARED]) {
    const pick = picks[owner]; if (!pick) continue; const person = people.find(one => one.key === owner); const applicant = find ? person?.applicant : undefined;
    const ticked = pickedChoices(requestChoices(find, applicant, docs(owner), pick.years), pick);
    for (const choice of ticked) if (choice.dealId) held.push(make(owner, 'deal', choice.dealId, choice.name, choice.hint));
    const open = ticked.filter(choice => !choice.dealId);
    if (applicant) {
      const keys = new Set([...open.map(choice => choice.key), ...pick.extras.map(extra => extra.key)]); const notes = new Map(pick.extras.map(extra => [extra.key, extra.note]));
      const saved = after!.fact_find_applicants.find(row => row.id === applicant.id)!;
      for (const line of documentUpdates(saved, find!.doc_purpose).lines) if (line.entry && keys.has(line.entry)) needed.push(make(owner, 'fact_find', line.key, line.name, notes.get(line.entry) ?? '', [line.entry]));
    } else {
      const to = owner === SHARED ? null : person?.dealId ?? null;
      for (const choice of open) fresh.push({ owner, applicant_id: to, name: choice.name, description: choice.bank && bankUrl ? `Use ${bankUrl}` : choice.hint || null, section: choice.section, note: '' });
      for (const extra of pick.extras) fresh.push({ owner, applicant_id: to, name: extra.name, description: extra.note || (extra.section === 'Bank Statements' && bankUrl ? `Use ${bankUrl}` : null), section: extra.section, note: extra.note });
    }
  }
  // In the order the send function reads them: what is already on the list, then the new ones, which share one saved time and so go by id.
  const ids = fresh.map(() => newId()).sort(); const rows = fresh.map(({ owner: _owner, note: _note, ...row }, i) => ({ id: ids[i], ...row }));
  const order = new Map([...new Set([...people.map(person => person.key), SHARED])].flatMap(docs).map((doc, i) => [doc.id, i])); held.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  const groups = requestGroups(people, [...needed, ...held, ...fresh.map((row, i) => make(row.owner, 'deal', ids[i], row.name, row.note))]);
  return { picks, after, rows, groups };
}
/** One applicant's email for documents not saved yet, worded by the same rules the send function applies once they are. */
export function draftEmail(draft: RequestDraft, { person, documents }: RequestGroup, sender: { from: string; replyTo: string | null; brokerName: string | null }, recipient: { firstName: string; email: string | null; badEmail: string | null } | undefined) {
  const applicant = draft.after!.fact_find_applicants.find(row => row.id === person.applicant!.id)!; const keys = documents.filter(doc => doc.source === 'fact_find').map(doc => doc.id);
  const items = documentUpdates(applicant, draft.after!.doc_purpose).lines.filter(line => keys.includes(line.key)).map(line => line.label);
  return { from: sender.from, replyTo: sender.replyTo, to: recipient?.email ?? null, badEmail: recipient?.badEmail ?? null, subject: DOCUMENT_REQUEST_SUBJECT, held: [],
    body: documentRequestBody({ firstName: recipient?.firstName, items, pageItems: documents.filter(doc => doc.source === 'deal').map(doc => plainLine(doc.name)), brokerName: sender.brokerName }) };
}
