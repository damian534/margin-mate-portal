// Pure helpers behind the broker's "Request documents" flow: what can be ticked, the presets, what a confirmation
// changes, and the copy-ready client message. The database function fact_find_request_documents applies the same rules.
import { earnsWage, runsBusiness } from '../../supabase/functions/_shared/factFindAnswers';
import { CUSTOM_NAME_MAX, CUSTOM_NOTE_MAX, MAX_CUSTOM_ITEMS, PHOTO_ID, PURPOSES, YEAR_DEFAULTS, YEAR_KEYS, cleanYear, customSection, documentCatalogue, documentChecklist, hasRequest, isBankStatementItem, isCustomKey, isYearKey, requestKey, yearFor, type CustomDoc, type DocRequest } from '../../supabase/functions/_shared/factFindDocuments';
import { PHOTO_ID_LABEL, documentUpdates, extraLabel } from '../../supabase/functions/_shared/documentUpdates';
import { factFindRecipients, sameAddress } from '../../supabase/functions/_shared/documentRecipients';
import { JOURNEY_LABEL, derivedStage, findName, journeyStage, linkState, type FactFindApplicantRow, type FactFindRow, type JourneyStage, type RequestEntry } from './factFindBroker';

export type RequestOption = { /** The key the item is requested under (one for the photo ID, whichever type). */ key: string; name: string; section: string; /** Holds a file, a received mark or a review: stays on the checklist even if unticked. */ locked: boolean; /** On the checklist the brokerage's templates would build for this applicant. */ suggested: boolean; bank: boolean; custom: boolean; /** The note typed for the client on an extra document. */ note: string; /** Can carry a year or period (income statement, tax returns, NOA, BAS). `name` already shows it. */ yearKey: boolean; year: string };
export type Selection = { items: string[]; custom: CustomDoc[]; /** Year or period per year-bearing item; an item left out uses its starting year. */ years?: Record<string, string> };
/** How a year-bearing item is named in the audit trail, matching the database function. */
export const YEAR_ITEM_NAME: Record<string, string> = { income_statement: 'Income statement', tax_returns: 'Tax returns', noa: 'ATO Notices of Assessment', company_tax_returns: 'Company / trust tax returns', bas: 'BAS statements' };
/** The year of every year-bearing item as it would be saved: what was typed, or the item's starting year. */
export const yearsOf = (years?: Record<string, string> | null): Record<string, string> => Object.fromEntries(YEAR_KEYS.map(key => [key, yearFor(key, years)]));
export type Selections = Record<string, Selection>;
export { PHOTO_ID_LABEL };
const unique = <T,>(values: T[]) => [...new Set(values)];
const validPurpose = (purpose?: string | null) => PURPOSES.some(entry => entry[0] === purpose) ? purpose! : 'other';

/** The full request for this applicant: what the brokerage's templates build from their answers and purpose. */
export function fullPreset(applicant: FactFindApplicantRow, purpose?: string | null) {
  return unique((documentChecklist(validPurpose(purpose), applicant.doc_id_type, applicant.answers) ?? []).filter(item => !item.optional).map(requestKey));
}
/** The basics: ID, the core income evidence for how they earn, and the everyday account statements. */
export function basicPreset(applicant: FactFindApplicantRow) {
  const job = applicant.answers?.jobs?.[0] as Parameters<typeof earnsWage>[0]; const company = (job as { structure?: string } | undefined)?.structure === 'company_trust';
  return [PHOTO_ID, 'medicare', ...(earnsWage(job) ? ['payslip_recent', 'payslip_previous'] : []), ...(runsBusiness(job) ? ['tax_returns', ...(company ? [] : ['noa'])] : []), 'bank_statements'];
}
/** Request keys that already hold something from the client or a broker's mark, so they can never be dropped. */
export function lockedKeys(applicant: FactFindApplicantRow) {
  return unique((applicant.document_requests ?? []).filter(row => row.fact_find_item && !row.superseded_at && !row.removed_at).map(row => ['licence_front', 'licence_back', 'passport'].includes(row.fact_find_item!) ? PHOTO_ID : row.fact_find_item!));
}
/** Everything the broker can tick for one applicant, in checklist order, with any extra items they added at the end of their section. */
export function requestOptions(applicant: FactFindApplicantRow, purpose?: string | null, custom: CustomDoc[] = applicant.doc_request?.custom ?? [], years: Record<string, string> | null | undefined = applicant.doc_request?.years): RequestOption[] {
  const locked = new Set(lockedKeys(applicant)); const suggested = new Set(fullPreset(applicant, purpose)); const options: RequestOption[] = [];
  for (const item of documentCatalogue(applicant.doc_id_type, applicant.answers, { custom, years })) {
    const key = requestKey(item);
    if (options.some(option => option.key === key)) continue;
    options.push({ key, name: key === PHOTO_ID ? PHOTO_ID_LABEL : item.name, section: item.group === 'id' ? 'Identity' : item.section, locked: locked.has(key), suggested: suggested.has(key), bank: isBankStatementItem(item), custom: isCustomKey(key), note: custom.find(entry => entry.key === key)?.note?.trim() ?? '', yearKey: isYearKey(key), year: isYearKey(key) ? yearFor(key, years) : '' });
  }
  return options;
}
/**
 * What is ticked when the flow opens: the saved request, or for a record still on the automatic checklist exactly
 * that checklist (so reopening changes nothing), or for a first request just the ID. An applicant who has not
 * completed their fact find starts with nothing ticked: staff choose every item. Held items are always included.
 */
export function startingSelection(applicant: FactFindApplicantRow, purpose?: string | null): Selection {
  const custom = (applicant.doc_request?.custom ?? []).filter(entry => isCustomKey(entry.key));
  const base = hasRequest(applicant.doc_request) ? applicant.doc_request.items ?? [] : applicant.doc_mode === 'manual' ? [PHOTO_ID, 'medicare'] : !applicant.signed_at ? [] : fullPreset(applicant, purpose).filter(key => !applicant.doc_request?.removed?.includes(key));
  return normalise(applicant, { items: base, custom, years: applicant.doc_request?.years ?? undefined }, purpose);
}
/** Keeps only known keys, in checklist order, drops unticked extra items and always keeps held items. */
export function normalise(applicant: FactFindApplicantRow, selection: Selection, purpose?: string | null): Selection {
  const options = requestOptions(applicant, purpose, selection.custom, selection.years); const wanted = new Set([...selection.items, ...lockedKeys(applicant)]);
  const items = options.filter(option => wanted.has(option.key)).map(option => option.key);
  // Every year-bearing item carries an explicit year (its starting year unless changed), so the request is a full snapshot.
  const years = Object.fromEntries(YEAR_KEYS.map(key => [key, cleanYear(selection.years?.[key] ?? YEAR_DEFAULTS[key])]));
  return { items, custom: selection.custom.filter(entry => items.includes(entry.key)).slice(0, MAX_CUSTOM_ITEMS), years };
}
export const cleanCustomName = (name: string) => name.replace(/\s+/g, ' ').trim().slice(0, CUSTOM_NAME_MAX);
export const cleanCustomNote = (note: string) => note.replace(/\s+/g, ' ').trim().slice(0, CUSTOM_NOTE_MAX);
export const newCustomKey = (random = Math.random) => `custom_${Array.from({ length: 10 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(random() * 36)]).join('')}`;
/**
 * Adds one extra document under a section, for one applicant or several at once. Each applicant gets their own item, so it
 * can be removed, uploaded and reviewed separately. Someone who already has it there is skipped; nothing is added to anyone
 * when one of them is at the limit. Only the open selection changes: nothing is saved or sent.
 */
export function addExtraDocument(people: FactFindApplicantRow[], selections: Selections, entry: { name: string; section: string; note?: string }, purpose?: string | null, makeKey: () => string = newCustomKey): { selections: Selections; added: string[]; problem?: undefined } | { problem: string } {
  const name = cleanCustomName(entry.name); const note = cleanCustomNote(entry.note ?? '');
  if (!name) return { problem: 'Give the document a name.' };
  const of = (id: string): Selection => selections[id] ?? { items: [], custom: [] };
  const need = people.filter(person => !of(person.id).custom.some(doc => customSection(doc) === entry.section && cleanCustomName(doc.name).toLowerCase() === name.toLowerCase()));
  if (!need.length) return { problem: `“${name}” is already listed there.` };
  const full = need.find(person => of(person.id).custom.length >= MAX_CUSTOM_ITEMS);
  if (full) return { problem: `${full.name} already has ${MAX_CUSTOM_ITEMS} extra documents, which is the most each applicant can have. Nothing was added.` };
  const next = { ...selections };
  for (const person of need) {
    const current = of(person.id); const key = makeKey();
    next[person.id] = normalise(person, { ...current, items: [...current.items, key], custom: [...current.custom, { key, name, section: entry.section, ...(note ? { note } : {}) }] }, purpose);
  }
  return { selections: next, added: need.map(person => person.name) };
}
/** How an item reads in an email or copied message. An extra document added under a section carries that section and its note. */
export const messageLabel = (option: Pick<RequestOption, 'name' | 'section' | 'custom' | 'note'>) => option.custom ? extraLabel(option) : option.name;
export function requestDiff(before: string[], after: string[]) {
  return { added: after.filter(key => !before.includes(key)), removed: before.filter(key => !after.includes(key)) };
}
const savedItems = (applicant: FactFindApplicantRow) => hasRequest(applicant.doc_request) ? applicant.doc_request.items ?? [] : [];
/** Every applicant, in order: documents can be requested whether or not their fact find is completed (Damian, 21 Dec 2026). */
export const requestable = (find: FactFindRow) => [...find.fact_find_applicants].sort((a, b) => a.display_order - b.display_order);
/** True once every applicant has submitted. Until then a request never moves the fact find stage or the deal. */
export const factFindComplete = (find: FactFindRow) => find.fact_find_applicants.length > 0 && find.fact_find_applicants.every(applicant => !!applicant.signed_at);

/**
 * The fact find as it reads straight after a confirmation, mirroring the database function: each signed applicant's
 * request is saved, a change is recorded once, and the stage moves to (or stays at) Documents requested. Confirming
 * the same selection again changes nothing. The deal's own move is the database's to make.
 */
export function applyRequest(find: FactFindRow, selections: Selections, byName: string, at = new Date().toISOString()): { find: FactFindRow; changed: boolean; first: boolean; stageMoved: boolean; from: JourneyStage } {
  const from = journeyStage(find); const first = !find.fact_find_applicants.some(applicant => hasRequest(applicant.doc_request));
  const summary: NonNullable<RequestEntry['applicants']> = []; let anyAdded = false;
  const people = find.fact_find_applicants.map(applicant => {
    const chosen = selections[applicant.id];
    if (!chosen) return applicant;
    const next = normalise(applicant, chosen, find.doc_purpose); const diff = requestDiff(savedItems(applicant), next.items);
    // A changed year on an item that was already requested is a change in its own right, recorded with both years.
    const before = yearsOf(applicant.doc_request?.years); const kept = next.items.filter(key => isYearKey(key) && savedItems(applicant).includes(key));
    const years = kept.filter(key => before[key] !== (next.years?.[key] ?? '')).map(key => `${YEAR_ITEM_NAME[key] ?? key}: ${before[key] || 'no year'} → ${next.years?.[key] || 'no year'}`);
    if (hasRequest(applicant.doc_request) && !diff.added.length && !diff.removed.length && !years.length) return applicant;
    const names = new Map(requestOptions(applicant, find.doc_purpose, [...(applicant.doc_request?.custom ?? []), ...next.custom], next.years).map(option => [option.key, option.name]));
    summary.push({ applicant: applicant.name, added: diff.added.map(key => names.get(key) ?? key), removed: diff.removed.map(key => names.get(key) ?? key), ...(years.length ? { years } : {}) });
    if (diff.added.length) anyAdded = true;
    const request: DocRequest = { items: next.items, custom: next.custom, years: Object.fromEntries(Object.entries(next.years ?? {}).filter(([key]) => next.items.includes(key))), removed: (applicant.doc_request?.removed ?? []).filter(key => !next.items.includes(key)), requested_at: applicant.doc_request?.requested_at ?? at, updated_at: at };
    // New items wait to be emailed, and removed ones stop waiting, as the database does on every save.
    const waiting = { ...(applicant.doc_updates ?? {}) }; for (const key of diff.added) waiting[key] = { at }; for (const key of diff.removed) delete waiting[key];
    return { ...applicant, doc_mode: 'manual', doc_request: request, doc_updates: waiting };
  });
  if (!summary.length) return { find, changed: false, first, stageMoved: false, from };
  const saved: FactFindRow = { ...find, fact_find_applicants: people };
  const stageMoved = factFindComplete(find) && find.stage !== 'documents_requested' && (from === 'pending_fact_find' || from === 'fact_find_completed' || (from === 'documents_complete' && anyAdded));
  const entry: RequestEntry = { at, by_name: byName, first, applicants: summary, ...(factFindComplete(find) ? {} : { before_completion: true }), ...(stageMoved ? { stage_from: from, stage_to: 'documents_requested' } : {}) };
  const staged = stageMoved ? { ...saved, stage: 'documents_requested', stage_basis: derivedStage(saved), stage_set_at: at } : saved;
  return { find: { ...staged, request_history: [...(find.request_history ?? []), entry] }, changed: true, first, stageMoved, from };
}
/** What the request panel says about one applicant. */
export function requestStatus(applicant: FactFindApplicantRow) {
  if (hasRequest(applicant.doc_request)) { const count = (applicant.doc_request.items ?? []).length; return { state: 'requested' as const, label: `${count} document${count === 1 ? '' : 's'} requested${applicant.signed_at ? '' : ' before the fact find was completed'}${applicant.doc_request.requested_at ? ` · ${new Date(applicant.doc_request.requested_at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}` }; }
  if (!applicant.signed_at) return { state: 'unsigned' as const, label: 'Fact find not completed yet — documents can still be requested now' };
  return applicant.doc_mode === 'manual' ? { state: 'review' as const, label: 'Fact find completed — nothing requested yet. The client is not asked for anything until you request it.' } : { state: 'automatic' as const, label: 'On the automatic checklist — open the request to change what is asked for' };
}
/** The display labels of what is currently requested from one applicant, in checklist order: the list a document request email carries. */
export function requestedLabels(applicant: FactFindApplicantRow, purpose?: string | null) {
  const chosen = normalise(applicant, { items: savedItems(applicant), custom: applicant.doc_request?.custom ?? [], years: applicant.doc_request?.years ?? undefined }, purpose);
  return requestOptions(applicant, purpose, chosen.custom, chosen.years).filter(option => chosen.items.includes(option.key)).map(messageLabel);
}
/** Copy-ready text for the broker to send themselves (nothing is sent by Connect). One block per applicant. */
export function requestMessage(find: FactFindRow, selections?: Selections) {
  return requestable(find).map(applicant => {
    const chosen = normalise(applicant, selections?.[applicant.id] ?? { items: savedItems(applicant), custom: applicant.doc_request?.custom ?? [], years: applicant.doc_request?.years ?? undefined }, find.doc_purpose);
    const options = requestOptions(applicant, find.doc_purpose, chosen.custom, chosen.years).filter(option => chosen.items.includes(option.key));
    if (!options.length) return '';
    const bank = options.some(option => option.bank);
    return [`Hi ${applicant.name.trim().split(' ')[0]}, ${applicant.signed_at ? 'thanks for completing your fact find. To' : 'to'} keep things moving, could you please send through:`, ...options.map(option => `• ${messageLabel(option)}`), `You can add them using the same personal link ${applicant.signed_at ? 'you used' : 'we sent you'} for your fact find — your progress is saved.${applicant.signed_at ? '' : ' You can add documents before or after finishing the fact find.'}${bank ? ' For bank statements, please use the red “Send statements via BankStatements” button on that page.' : ''}`].join('\n');
  }).filter(Boolean).join('\n\n');
}
export const requestToast = (find: FactFindRow, result: { first: boolean; stageMoved: boolean }) => `${result.first ? 'Documents requested for' : 'Document request updated for'} ${findName(find)}${result.stageMoved ? ` — moved to ${JOURNEY_LABEL.documents_requested}` : ''}`;
/** Client test preview only: a made-up broker request (ID, core income evidence, everyday statements) so the "after request" checklist can be tried. Never saved. */
export const sampleDemoRequest = (answers: { jobs?: unknown[] } | null | undefined) => ({ items: [PHOTO_ID, 'medicare', ...(earnsWage(answers?.jobs?.[0] as Parameters<typeof earnsWage>[0]) ? ['payslip_recent', 'payslip_previous'] : ['tax_returns']), 'bank_statements'], custom: [] as CustomDoc[] });

/**
 * What a document request email carries and what its preview says: the documents per applicant (from the selection
 * being reviewed, or the saved request), as bullet lines for the message and one summary line for staff.
 */
export function requestEmail(find: FactFindRow, selections?: Selections) {
  const people = requestable(find).map(applicant => {
    const chosen = normalise(applicant, selections?.[applicant.id] ?? { items: savedItems(applicant), custom: applicant.doc_request?.custom ?? [], years: applicant.doc_request?.years ?? undefined }, find.doc_purpose);
    // Only what they still have to do: anything received, checked or waived is left out, and a declined item says why.
    return { applicant, labels: documentUpdates({ ...applicant, doc_mode: 'manual', doc_request: { ...applicant.doc_request, ...chosen } }, find.doc_purpose).lines.map(line => line.label) };
  }).filter(person => person.labels.length);
  const first = (name: string) => name.trim().split(' ')[0] || name;
  const items = people.length > 1 ? people.flatMap(person => person.labels.map(label => `${first(person.applicant.name)}: ${label}`)) : people[0]?.labels ?? [];
  const joint = find.fact_find_applicants.length > 1;
  const note = !people.length ? '' : `Documents in this request — ${people.map(person => `${person.applicant.name}: ${person.labels.join(', ')}`).join(' · ')}.${joint ? ' Each applicant gets their own email, listing only their documents, with their own upload link.' : ''}`;
  return { items, note, people: people.map(person => ({ name: person.applicant.name, labels: person.labels })), documents: people.map(person => ({ applicantId: person.applicant.id, labels: person.labels })) };
}
/** Sample mode's stand-in for what the server knows about the client, sender and every applicant. */
export function sampleComposer(find: FactFindRow) {
  const people = requestable(find); const lead = { first_name: people[0]?.name.split(' ')[0], email: people[0]?.email || find.leads?.email || 'sample.client@example.com' };
  return { clientEmail: lead.email, firstName: lead.first_name ?? '', brokerName: 'Sample Broker', linkAvailable: linkState(people[0]?.fact_find_links).state === 'active',
    recipients: factFindRecipients(lead, people.map(person => ({ ...person, email: person.email ?? null }))).map(person => ({ ...person, linkActive: linkState(people.find(row => row.id === person.applicantId)?.fact_find_links).state === 'active', lastEmailedAt: null })) };
}
/** Joint deals: who has been emailed the request and who it was asked of but never reached. Read from the links each email carried. */
export function requestReach(find: FactFindRow) {
  const sent = (find.email_history ?? []).filter(entry => entry?.kind === 'document_request' && entry.at).sort((a, b) => a.at.localeCompare(b.at));
  return requestable(find).filter(applicant => hasRequest(applicant.doc_request) && (applicant.doc_request.items ?? []).length).map(applicant => {
    const links = new Set((applicant.fact_find_links ?? []).map(link => link.id)); const known = (id?: string | null) => !!id && find.fact_find_applicants.some(person => (person.fact_find_links ?? []).some(link => link.id === id));
    return { name: applicant.name, last: sent.filter(entry => known(entry.link_id) ? links.has(entry.link_id!) : sameAddress(entry.to, applicant.email) || applicant.display_order === 0).at(-1) ?? null };
  });
}
/** The latest document request email sent for this fact find, if any: saving a request alone never counts as sent. */
export function requestEmailed(find: FactFindRow) {
  const sent = (find.email_history ?? []).filter(entry => entry?.kind === 'document_request' && entry.at).sort((a, b) => a.at.localeCompare(b.at));
  return sent.at(-1) ?? null;
}
