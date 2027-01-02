// Shared, dependency-free rules for the document stage that follows a signed
// client Fact Find. Imported by both the browser app and the fact-find function
// so the client, the server and the broker views agree on the checklist.

import { earnsWage, hasRentalIncome, runsBusiness } from './factFindAnswers.ts';

export const PURPOSES = [['buying', 'Buying'], ['refinancing', 'Refinancing'], ['building', 'Building'], ['investing', 'Investing'], ['other', 'Other']] as const;
export const ID_TYPES = [['licence', 'Driver licence'], ['passport', 'Passport']] as const;
export const MAX_FILES_PER_ITEM = 10;
export const purposeLabel = (value?: string | null) => PURPOSES.find(p => p[0] === value)?.[1] ?? '';

export type DocItem = { key: string; group: 'id' | 'docs'; name: string; hint: string; section: string; multiple: boolean; placeholder?: boolean; /** Asked for only if it applies; never counted as missing. */ optional?: boolean };
export type DocUpload = { item: string | null; status?: string | null; rejection_reason?: string | null; /** The broker marked it received through the BankStatements link: no file is held. */ external?: boolean; files: { id: string; file_name?: string; uploaded_at?: string; test?: boolean }[] };
export type DocState = { purpose: string | null; id_type: string | null; /** The fact find items, when the server works them out (an older upload link never receives the answers). */ items?: DocItem[] | null; /** This person's documents from the deal's own list; their files are in `uploads` under the same keys. */ deal_items?: DocItem[] | null; /** 'manual' when documents are asked for only after a broker's request. */ mode?: string | null; /** What the broker has requested, once they have. */ request?: { items?: string[] | null; custom?: CustomDoc[] | null; years?: Record<string, string> | null; removed?: string[] | null } | null; /** The brokerage's own BankStatements link, when it has one. */ bank_link?: string | null; uploads: DocUpload[]; /** Items the broker has said are not needed. */ waived?: string[] };
type Job = { type?: string; also_other?: string; structure?: string; bas_registered?: string };
type Answers = { addresses?: { living?: string }[]; jobs?: Job[]; properties?: { rented?: string }[] };
/**
 * Bank statements are requested through the brokerage's BankStatements link rather than uploaded. Every item in this
 * section gets that treatment (everyday, savings, business account and existing loan statements); BAS, the income
 * statement and rental statements are not bank statements and stay as uploads.
 */
export const BANK_STATEMENTS_SECTION = 'Bank Statements';
export const isBankStatementItem = (item: { section?: string | null }) => item.section === BANK_STATEMENTS_SECTION;
/**
 * The same test for a deal document request (the Documents tab's own list and the client upload page), which has no
 * checklist item: its saved section decides, and a request saved without a section is judged by its wording.
 */
export function isBankStatementRequest(doc: { section?: string | null; name?: string | null; description?: string | null }) {
  const section = doc.section?.trim();
  if (section) return section === BANK_STATEMENTS_SECTION;
  return /bankstatements|\b(bank|account|savings|everyday|loan)\b.*\bstatements?\b|\bstatements?\b.*\b(bank|account|loan)\b/i.test(`${doc.name ?? ''} ${doc.description ?? ''}`);
}
export const BANKSTATEMENTS_BUTTON = 'Send statements via BankStatements';
export const BANKSTATEMENTS_CHIP = 'Via BankStatements link';
/** Browser event: a document status changed, so every open fact-find view of the deal reloads at once. */
export const FACT_FIND_CHANGED = 'fact-find-changed';
/** Saved on the request when the broker marks statements received through BankStatements (there is no file). */
export const BANKSTATEMENTS_RECEIVED = 'Received via BankStatements';
/** The brokerage's saved link, only if it is a secure bankstatements.com.au address; otherwise clients just upload. */
export function bankStatementsHref(saved: string | null | undefined): string | null {
  try {
    const url = new URL((saved ?? '').trim());
    return url.protocol === 'https:' && /(^|\.)bankstatements\.com\.au$/i.test(url.hostname) && !url.username && !url.password ? url.toString() : null;
  } catch { return null; }
}
/** The financial year of the income statement asked for when nobody has chosen another. */
export const INCOME_STATEMENT_YEAR = 2025;

// ── Year or period on a document ──────────────────────────────────────────────────────────────────────────────
// A document that belongs to a year (income statement, tax returns, NOA, BAS) is a name plus an editable year or
// period — "2026", "FY2026 Q1". The client sees "<year> <name>". The year chosen for a request is saved on that
// request, so editing a template later never changes a request already made.
export const YEAR_MAX = 20;
/** The checklist items that can carry a year, with the year each starts from (empty = none). */
export const YEAR_DEFAULTS: Record<string, string> = { income_statement: String(INCOME_STATEMENT_YEAR), tax_returns: '', noa: '', company_tax_returns: '', bas: '' };
export const YEAR_KEYS = Object.keys(YEAR_DEFAULTS);
export const isYearKey = (key: string) => Object.prototype.hasOwnProperty.call(YEAR_DEFAULTS, key);
export const cleanYear = (value: unknown) => (typeof value === 'string' ? value : '').replace(/\s+/g, ' ').trim().slice(0, YEAR_MAX);
const upperFirst = (text: string) => text ? text[0].toUpperCase() + text.slice(1) : text;
/** Exactly what the client reads: the year or period in front of the name, or just the name when there is none. */
export const docLabel = (name: string, year?: string | null) => { const y = cleanYear(year); const n = name.trim(); return y ? `${y} ${n}` : upperFirst(n); };
/** The year a checklist item shows: the one saved on the request, or the item's starting year. */
export const yearFor = (key: string, years?: Record<string, string> | null) => cleanYear(years && typeof years[key] === 'string' ? years[key] : YEAR_DEFAULTS[key] ?? '');
const LEADING_YEAR = /^((?:FY\s?)?(?:19|20)\d{2}(?:\s?[/–-]\s?\d{2,4})?(?:\s+Q[1-4])?)\s+(\S.*)$/i;
/**
 * A saved template item as a name plus its year. Items saved before years were editable keep the year inside their
 * name ("2025 income statement"), so it is read from there: nothing changes until someone edits it.
 */
export function yearParts(item: { name?: string | null; label?: string | null; year?: string | null }): { label: string; year: string } {
  // Saved with its own year field: returned exactly as typed, so an editor can show it while someone is typing.
  if (typeof item.year === 'string' && typeof item.label === 'string') return { label: item.label, year: item.year.slice(0, YEAR_MAX) };
  const name = (item.name ?? '').trim(); const found = LEADING_YEAR.exec(name);
  return found ? { label: found[2].trim(), year: cleanYear(found[1]) } : { label: name, year: '' };
}
/** A template item ready to save: `name` is always the full, tidy wording the client sees, so every reader stays correct. */
export function withYear<T extends { name?: string | null }>(item: T, label: string, year: string): T & { name: string; label: string; year: string } {
  const clean = cleanYear(year); const text = label.replace(/\s+/g, ' ').trim();
  return { ...item, name: clean ? `${clean} ${text}`.trim() : text, label, year: year.slice(0, YEAR_MAX) };
}

const item = (key: string, group: DocItem['group'], name: string, hint: string, section: string, multiple = false): DocItem => ({ key, group, name, hint, section, multiple });

/** Every document the brokerage's templates can ask for, worded for this applicant (ID type and business structure). */
function templates(idType: string | null | undefined, answers: Answers | null | undefined, years?: Record<string, string> | null) {
  const company = answers?.jobs?.[0]?.structure === 'company_trust';
  const named = (key: string, name: string) => docLabel(name, yearFor(key, years)); const incomeYear = yearFor('income_statement', years);
  return {
    photo: idType === 'licence'
      ? [item('licence_front', 'id', 'Driver licence — front', 'A clear photo of the front of your current licence.', 'Identity'), item('licence_back', 'id', 'Driver licence — back', 'A clear photo of the back of the same licence.', 'Identity')]
      : idType === 'passport'
        ? [item('passport', 'id', 'Passport photo page', 'A clear photo of the page with your photo and details.', 'Identity')]
        : [{ ...item(PHOTO_ID, 'id', 'Photo ID', 'Driver licence (front and back) or passport photo page.', 'Identity'), placeholder: true }],
    medicare: item('medicare', 'id', 'Medicare card', 'A clear photo of your current Medicare card.', 'Identity'),
    payslip_recent: item('payslip_recent', 'docs', 'Most recent payslip', 'Your latest payslip showing year-to-date income.', 'Income'),
    payslip_previous: item('payslip_previous', 'docs', 'Previous payslip', 'The payslip from the pay period before your latest one.', 'Income'),
    income_statement: item('income_statement', 'docs', named('income_statement', 'income statement'), /^\d{4}$/.test(incomeYear) ? `Your income statement (PAYG summary) for the financial year ending June ${incomeYear}, from myGov or your employer.` : incomeYear ? `Your income statement (PAYG summary) for ${incomeYear}, from myGov or your employer.` : 'Your most recent income statement (PAYG summary), from myGov or your employer.', 'Income'),
    bank_statements: item('bank_statements', 'docs', 'Everyday account statements — last 3 months', 'The account your income is paid into, covering the last 3 months.', 'Bank Statements', true),
    bank_savings: item('bank_savings', 'docs', 'Savings account statements — last 3 months', 'Your savings account(s), covering the last 3 months.', 'Bank Statements', true),
    tax_returns: company
      ? item('tax_returns', 'docs', named('tax_returns', 'individual tax returns and Notices of Assessment — last 2 years'), 'Your personal tax returns and the ATO Notice of Assessment for each of the last two financial years.', 'Tax Returns', true)
      : item('tax_returns', 'docs', named('tax_returns', 'tax returns — last 2 years'), 'Your tax returns for the last two financial years.', 'Tax Returns', true),
    company_tax_returns: item('company_tax_returns', 'docs', named('company_tax_returns', 'company / trust tax returns and Notices of Assessment — last 2 years'), 'The company or trust tax returns, with any ATO Notices of Assessment, for the last two financial years.', 'Tax Returns', true),
    noa: item('noa', 'docs', named('noa', 'ATO Notices of Assessment'), 'The Notice of Assessment the ATO sent for each of those two years.', 'Tax Returns', true),
    bas: item('bas', 'docs', named('bas', 'BAS statements — last 6 months'), 'The business activity statements lodged over the last 6 months.', 'Tax Returns', true),
    business_bank: item('business_bank', 'docs', 'Business bank statements — last 6 months', 'The business account(s), covering the last 6 months.', 'Bank Statements', true),
    loan_statements: item('loan_statements', 'docs', 'Existing loan statements', 'Recent statements for each loan you want to refinance.', 'Bank Statements', true),
    rates_notice: item('rates_notice', 'docs', 'Council rates notice', 'The latest rates notice for each property you own.', 'Additional', true),
    rental_income: item('rental_income', 'docs', 'Rental income evidence', 'A current lease agreement or a recent rental statement from your agent for each property you rent out.', 'Additional', true),
    rental_ledger: item('rental_ledger', 'docs', 'Rental ledger', 'A ledger from your agent or landlord showing your rent payments.', 'Additional', true),
    contract_of_sale: item('contract_of_sale', 'docs', 'Contract of sale', 'The signed contract for the property you are buying, if you have it.', 'Additional', true),
    company,
  };
}

/**
 * The tailored checklist, following the brokerage's document templates: ID (photo ID plus Medicare),
 * the employee set and/or the business set from the current job, bank statements once, then the
 * items for the purpose and the signed answers. Returns null until the client has chosen a purpose.
 */
export function documentChecklist(purpose: string | null | undefined, idType: string | null | undefined, answers: Answers | null | undefined): DocItem[] | null {
  if (!PURPOSES.some(p => p[0] === purpose)) return null;
  const a = answers ?? {}; const t = templates(idType, a);
  const list: DocItem[] = [...t.photo, t.medicare];
  // Only the current job decides the income documents. Someone with both a wage and a business gets both sets.
  const job = a.jobs?.[0]; const business = runsBusiness(job); const wage = earnsWage(job);
  // Business owners without a wage have no payslips: they are asked for tax returns and Notices of Assessment instead.
  if (wage) list.push(t.payslip_recent, t.payslip_previous, t.income_statement);
  // Asked once per person, whatever mix of income they have.
  list.push(t.bank_statements, t.bank_savings);
  if (business) {
    if (t.company) list.push(t.tax_returns, t.company_tax_returns);
    else list.push(t.tax_returns, t.noa);
    if (job?.bas_registered === 'yes') list.push(t.bas, t.business_bank);
    // Answers signed before the GST question existed: BAS is asked for only if it applies and never counts as missing.
    else if (job?.bas_registered !== 'no') list.push({ ...item('bas', 'docs', 'BAS statements (if applicable)', 'Only if you’re registered for GST: your BAS statements for the last 6 months. Skip this if it doesn’t apply.', 'Tax Returns', true), optional: true });
  }
  if (purpose === 'refinancing') list.push(t.loan_statements);
  if ((a.properties ?? []).length > 0) list.push(t.rates_notice);
  // Asked once per person whatever their income mix, and only when they say a property is rented out.
  if (hasRentalIncome(a)) list.push(t.rental_income);
  if (a.addresses?.[0]?.living === 'rent') list.push(t.rental_ledger);
  if (purpose === 'buying') list.push(t.contract_of_sale);
  return list;
}

// ── Broker-chosen document request ────────────────────────────────────────────────────────────────────────────────────
// A fact find signed under the manual flow asks the client for nothing beyond their ID until a broker confirms a
// request; the request then decides the checklist. Anything the client has already sent always stays on it.
/** One key for the photo ID, whichever type the client picks (licence front and back, or passport). */
export const PHOTO_ID = 'photo_id';
/** Every template a broker can tick. The database function that saves a request accepts exactly these keys. */
export const REQUEST_KEYS = [PHOTO_ID, 'medicare', 'payslip_recent', 'payslip_previous', 'income_statement', 'bank_statements', 'bank_savings', 'tax_returns', 'noa', 'company_tax_returns', 'bas', 'business_bank', 'loan_statements', 'rates_notice', 'rental_income', 'rental_ledger', 'contract_of_sale'] as const;
export const MAX_CUSTOM_ITEMS = 10; export const CUSTOM_NAME_MAX = 120;
/** The sections an extra document can be added under, in checklist order. The database function accepts exactly these. */
export const REQUEST_SECTIONS = ['Identity', 'Income', BANK_STATEMENTS_SECTION, 'Tax Returns', 'Additional'] as const;
export const CUSTOM_NOTE_MAX = 200;
export const isCustomKey = (key: string) => /^custom_[a-z0-9]{6,20}$/.test(key);
export type CustomDoc = { key: string; name: string; /** The section it was added under. Items saved before sections existed have none and read as Additional. */ section?: string | null; /** What the client reads under the name. */ note?: string | null };
export const customSection = (doc: Pick<CustomDoc, 'section'>) => (REQUEST_SECTIONS as readonly string[]).includes(doc.section ?? '') ? doc.section! : 'Additional';
export type DocRequest = { items?: string[] | null; custom?: CustomDoc[] | null; /** The year or period chosen for year-bearing items, by item key. */ years?: Record<string, string> | null; /** Request keys a broker took off the list, so nothing brings them back by itself. */ removed?: string[] | null; requested_at?: string | null; updated_at?: string | null };
export const isManualMode = (mode: string | null | undefined) => mode === 'manual';
export const hasRequest = (request: DocRequest | null | undefined): request is DocRequest => !!request && Array.isArray(request.items);
/** The key a checklist item is requested under: the photo ID items share one. */
export const requestKey = (entry: { key: string; group: string }) => entry.group === 'id' && entry.key !== 'medicare' ? PHOTO_ID : entry.key;
const customItems = (request: DocRequest | null | undefined): DocItem[] => (request?.custom ?? []).filter(c => c && isCustomKey(c.key) && typeof c.name === 'string' && c.name.trim())
  // Always in the 'docs' group, even under Identity: it is never the client's photo ID and never decides whether their ID is in.
  .map(c => item(c.key, 'docs', c.name.trim(), c.note?.trim() || 'Requested by your broker.', customSection(c), true));
/** Puts each extra item after the last item of its own section, so every list and email keeps the sections in order. */
function withCustom(items: DocItem[], extra: DocItem[]) {
  const list = [...items];
  for (const entry of extra) { const last = list.map(i => i.section).lastIndexOf(entry.section); list.splice(last < 0 ? list.length : last + 1, 0, entry); }
  return list;
}
/** Everything a broker can request from this applicant, in checklist order, with any items they added themselves at the end of their section. */
export function documentCatalogue(idType: string | null | undefined, answers: Answers | null | undefined, request?: DocRequest | null): DocItem[] {
  const t = templates(idType, answers, request?.years);
  return withCustom([...t.photo, t.medicare, t.payslip_recent, t.payslip_previous, t.income_statement, t.bank_statements, t.bank_savings, t.tax_returns, ...(t.company ? [] : [t.noa]), t.company_tax_returns, t.bas, t.business_bank, t.loan_statements, t.rates_notice, t.rental_income, t.rental_ledger, t.contract_of_sale], customItems(request));
}
export type ChecklistSource = { purpose?: string | null; idType?: string | null; answers?: Answers | null; /** 'manual' once signed under the broker-request flow; anything else keeps the automatic checklist. */ mode?: string | null; request?: DocRequest | null; uploads?: DocUpload[] };
/**
 * The checklist one applicant sees and every broker view counts. Automatic records keep the tailored checklist.
 * Manual records show nothing until a broker confirms a request, then exactly what was requested; an item
 * that already holds a file (or a received mark) is never dropped, whatever the request says.
 */
export function checklistFor(source: ChecklistSource): DocItem[] | null {
  const kept = new Set((source.uploads ?? []).filter(upload => held(upload)).map(upload => upload.item));
  if (!isManualMode(source.mode)) {
    const removed = new Set(source.request?.removed ?? []);
    return documentChecklist(source.purpose, source.idType, source.answers)?.filter(entry => !removed.has(requestKey(entry)) || kept.has(entry.key)) ?? null;
  }
  const all = documentCatalogue(source.idType, source.answers, source.request);
  // Nothing is asked for — not even ID — until the broker sends a request after reviewing the fact find.
  if (!hasRequest(source.request)) return all.filter(entry => kept.has(entry.key));
  const asked = new Set(source.request.items);
  return all.filter(entry => asked.has(requestKey(entry)) || kept.has(entry.key));
}
/** True while a manual record has had nothing requested yet: the client is told documents follow the review. */
export const awaitingRequest = (source: { mode?: string | null; request?: DocRequest | null }) => isManualMode(source.mode) && !hasRequest(source.request);

const held = (upload?: DocUpload) => !!upload && (upload.files.length > 0 || !!upload.external);
/** An item is complete once it has a file (or was marked received through BankStatements) that the broker has not sent back. */
export function itemComplete(key: string, uploads: DocUpload[]) {
  const upload = uploads.find(u => u.item === key);
  return held(upload) && upload!.status !== 'rejected';
}

/** What the broker sees for each checklist item, from the real upload and review records. */
export const DOC_STATES = [['needed', 'Needed'], ['requested', 'Requested'], ['received', 'Received'], ['checked', 'Checked OK'], ['flagged', 'Flagged'], ['waived', 'Waived']] as const;
export type DocStateKey = typeof DOC_STATES[number][0];
export type DocWaived = Record<string, unknown> | null | undefined;
export const docStateLabel = (state: string) => DOC_STATES.find(s => s[0] === state)?.[1] ?? state;
const isWaived = (key: string, waived: DocWaived) => !!waived && Object.prototype.hasOwnProperty.call(waived, key);
/**
 * Waived wins; otherwise files decide (Checked OK once approved, Flagged once sent back, Received until reviewed);
 * with no files it is Requested once the client has been sent their link, and Needed before that.
 */
export function itemState(key: string, uploads: DocUpload[], options: { waived?: DocWaived; requested?: boolean } = {}): DocStateKey {
  if (isWaived(key, options.waived)) return 'waived';
  const upload = uploads.find(u => u.item === key);
  if (upload?.status === 'rejected') return 'flagged';
  if (held(upload)) return upload!.status === 'approved' ? 'checked' : 'received';
  return options.requested ? 'requested' : 'needed';
}
/** States that still need something from the client. */
export const stateWaiting = (state: DocStateKey) => state === 'needed' || state === 'requested' || state === 'flagged';
/** Checklist items in display order: ID first, then each section in the order it first appears. */
export function groupedChecklist(items: DocItem[]) {
  const groups: { title: string; items: DocItem[] }[] = [];
  for (const entry of [...items.filter(i => i.group === 'id'), ...items.filter(i => i.group !== 'id')]) {
    const title = entry.group === 'id' ? 'Identity' : entry.section;
    const group = groups.find(g => g.title === title) ?? groups[groups.push({ title, items: [] }) - 1];
    group.items.push(entry);
  }
  return groups;
}

/**
 * Overall completion: collected items out of all checklist items, photo ID included. A waived item is no longer
 * waited on, so it counts as collected; ID received is only ever true when every ID item has a real file.
 */
export function documentProgress(items: DocItem[], uploads: DocUpload[], waived?: DocWaived) {
  const required = items.filter(i => !i.optional);
  const missing = required.filter(i => !isWaived(i.key, waived) && !itemComplete(i.key, uploads));
  const idItems = items.filter(i => i.group === 'id');
  return { total: required.length, complete: required.length - missing.length, missing: missing.map(i => i.name), idReceived: idItems.length > 0 && idItems.every(i => itemComplete(i.key, uploads)) };
}

/** Checklist keys for each photo ID type. Only the chosen type's items count toward ID received. */
export const ID_ITEMS: Record<string, { key: string; name: string }[]> = {
  licence: [{ key: 'licence_front', name: 'Driver licence — front' }, { key: 'licence_back', name: 'Driver licence — back' }],
  passport: [{ key: 'passport', name: 'Passport photo page' }],
};
export const SUPERSEDED_SUFFIX = ' (superseded)';
/** ID files uploaded under a type the client has since switched away from: kept on file, but never counted. */
export function supersededId(idType: string | null | undefined, uploads: DocUpload[]): { label: string; files: number } | null {
  const other = Object.keys(ID_ITEMS).find(type => type !== idType && ID_ITEMS[type].some(i => uploads.some(u => u.item === i.key && u.files.length > 0)));
  if (!idType || !other) return null;
  const files = ID_ITEMS[other].reduce((n, i) => n + (uploads.find(u => u.item === i.key)?.files.length ?? 0), 0);
  return { label: ID_TYPES.find(t => t[0] === other)?.[1] ?? other, files };
}

/** Wording of a deal document request, matched to the checklist item that asks for the same thing. First match wins. */
const SAME_AS: [RegExp, string][] = [
  [/licen[cs]e.*\bfront\b/i, 'licence_front'], [/licen[cs]e.*\bback\b/i, 'licence_back'], [/passport/i, 'passport'], [/medicare/i, 'medicare'],
  [/previous pay\s?slip/i, 'payslip_previous'], [/pay\s?slip/i, 'payslip_recent'], [/income statement|payg summary/i, 'income_statement'],
  [/business.*(bank|account)/i, 'business_bank'], [/savings/i, 'bank_savings'], [/everyday|spending|transaction/i, 'bank_statements'], [/loan statement/i, 'loan_statements'],
  [/rental ledger/i, 'rental_ledger'], [/lease agreement|rental (income|statement)/i, 'rental_income'],
  [/\bbas\b|business activity/i, 'bas'], [/(company|trust).*tax return/i, 'company_tax_returns'], [/notice of assessment|\bnoa\b/i, 'noa'], [/tax return/i, 'tax_returns'],
  [/rates notice/i, 'rates_notice'], [/contract of sale/i, 'contract_of_sale'],
];
/**
 * The checklist item a deal document request duplicates, if that item is on this applicant's checklist. Where the
 * checklist asks for tax returns and Notices of Assessment as one item, a separate NOA request duplicates that item.
 */
export function requestOnChecklist(name: string | null | undefined, keys: string[]): string | null {
  const key = SAME_AS.find(rule => rule[0].test(name ?? ''))?.[1];
  if (!key) return null;
  if (keys.includes(key)) return key;
  return key === 'noa' && keys.includes('tax_returns') ? 'tax_returns' : null;
}
/** Each signed applicant's checklist item keys, by applicant order: the one list every view uses to spot duplicate deal documents. */
export type ChecklistKeys = Record<number, string[]>;
export function dealChecklistKeys(purpose: string | null | undefined, applicants: { display_order: number; signed_at?: string | null; doc_id_type?: string | null; doc_mode?: string | null; doc_request?: DocRequest | null; answers?: unknown }[]): ChecklistKeys {
  const keys: ChecklistKeys = {};
  for (const person of applicants) {
    const items = person.signed_at || hasRequest(person.doc_request) ? checklistFor({ purpose, idType: person.doc_id_type, answers: person.answers as Answers, mode: person.doc_mode, request: person.doc_request }) : null;
    // A removed item still counts here, so an older deal document asking for the same thing does not take its place.
    if (items) keys[person.display_order] = [...new Set([...items.filter(i => !i.placeholder).map(i => i.key), ...(person.doc_request?.removed ?? []).flatMap(key => key === PHOTO_ID ? ['licence_front', 'licence_back', 'passport'] : [key])])];
  }
  return keys;
}
/**
 * The checklist item a deal document duplicates for its own applicant (matched by applicant order); a document
 * assigned to nobody is checked against every applicant's checklist.
 */
export function requestChecklistItem(doc: { name?: string | null; applicant_id?: string | null }, orderOf: (applicantId: string) => number | undefined, keys: ChecklistKeys | null | undefined): string | null {
  if (!keys) return null;
  const order = doc.applicant_id ? orderOf(doc.applicant_id) : undefined;
  const pools = doc.applicant_id ? (order === undefined ? [] : [keys[order] ?? []]) : Object.values(keys);
  for (const pool of pools) { const key = requestOnChecklist(doc.name, pool); if (key) return key; }
  return null;
}
/** A deal document nobody has acted on: not sent to the client, no file, no review. Only these are hidden as duplicates. */
type RequestLike = { status?: string | null; requested_at?: string | null; is_mir?: boolean | null; file_name?: string | null; files?: unknown[] | null };
/** A deal document with nothing from the client and no broker review: no file, not sent back, not an MIR. */
export const requestUnanswered = (doc: RequestLike) => (doc.status ?? 'pending') === 'pending' && !doc.is_mir && !doc.file_name && !(doc.files?.length);
export const requestUntouched = (doc: RequestLike) => requestUnanswered(doc) && !doc.requested_at;
/**
 * What Request Documents sends, and so what its count shows: every outstanding deal document except those that
 * duplicate a fact-find checklist item and hold nothing yet — the client is asked for those through the checklist.
 * `fresh` have never been requested; `again` were requested before and are still outstanding.
 */
/**
 * A deal document the client is asked for through the fact-find checklist instead: it duplicates a checklist item and
 * holds nothing (no file, no broker review, not an MIR), whether or not it was once requested. It is never sent, never
 * listed on the client upload page, never chased by reminders and never counted on the boards.
 */
export const askedThroughChecklist = (doc: RequestLike & { fact_find_item?: string | null }, onChecklist: boolean) => onChecklist && !doc.fact_find_item && requestUnanswered(doc);
export function requestsToSend<T extends RequestLike>(docs: T[], onChecklist: (doc: T) => boolean) {
  const all = docs.filter(doc => (doc.status === 'pending' || doc.status === 'rejected') && !askedThroughChecklist(doc, onChecklist(doc)));
  return { all, fresh: all.filter(doc => !doc.requested_at && doc.status === 'pending'), again: all.filter(doc => !!doc.requested_at || doc.status === 'rejected') };
}
