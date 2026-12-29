// Shared, dependency-free rules for the standalone client Fact Find.
// Imported by both the browser app and the fact-find function so the client
// and server always agree on what a complete answer is.

/** A personal-link token as it arrives in the URL. Links are minted with 64 hex characters; a link is only ever
 * honoured when its SHA-256 matches a stored, unrevoked, unexpired row, so this is a shape check, not the security.
 * It accepts down to 60 so a link that lost its last characters when it was pasted can be repaired by adding a row
 * for the link exactly as sent, without reissuing it. */
export const LINK_TOKEN = /^[a-f0-9]{60,64}$/;

export type FactFindAddress = { id: string; address: string; living: string; from: string; to: string };
export type FactFindJob = { id: string; type: string; employer: string; role: string; abn: string; years_trading: number | null; from: string; to: string; base_income: number | null; other_income: number | null;
  /** Self-employed only: the firm is asked; the contact person and their details are optional. */
  accountant_firm?: string; accountant_contact?: string; accountant_details?: string;
  /** Required on every job they worked: where the employer (or the person's own business) is and its phone number. */
  employer_address?: string; employer_phone?: string;
  /** Current job only. `also_other`: 'yes' when they have the other kind of income too (a wage beside their business, or a business beside their wage). */
  also_other?: string; structure?: string; bas_registered?: string };
/** A loan held against an asset lives on the asset itself (`loan` is the balance), so it can never also be a separate debt. */
type AssetLoan = { has_loan?: string; loan_repayment?: number | null; loan_lender?: string };
/** `rented`: 'yes' when the property is rented out (rental income is declared), which adds rental income evidence to the documents. */
export type FactFindProperty = { id: string; address: string; value: number | null; loan: number | null; rented?: string } & AssetLoan;
/** True when any property is declared as rented out. */
export const hasRentalIncome = (a: { properties?: { rented?: string }[] } | null | undefined) => (a?.properties ?? []).some(p => p.rented === 'yes');
/** `description` is the make and model in one line; `loan` is the amount owing (blank or zero = no loan). The repayment and lender in AssetLoan are readable only for vehicles saved before 29 Dec 2026. */
export type FactFindVehicle = { id: string; description: string; value: number | null; loan?: number | null } & AssetLoan;
/** `wages`: true on the account their wages or income are paid into. It is an ordinary bank account, so it is counted once. */
export type FactFindAccount = { id: string; institution: string; balance: number | null; wages?: boolean };
/** A home & contents insurance estimate, stored in the existing `insured` field. It is not an asset, so it never enters the totals.
 * `insurer` and `premium` are readable only for answers saved before 29 Dec 2026; they are no longer asked or displayed. */
export type FactFindInsurance = { id: string; insured: number | null; insurer?: string; premium?: number | null };
export type FactFindValued = { id: string; description: string; value: number | null };
export type FactFindLiability = { id: string; type: string; lender: string; balance: number | null; limit: number | null; repayment: number | null };
export type FactFindDependant = { name: string; dob: string };
export type FactFindAnswers = {
  privacy?: boolean; credit?: boolean; typed_name?: string;
  first_name?: string; last_name?: string; dob?: string; email?: string; phone?: string; marital_status?: string;
  /** Asked since 29 Dec 2026, because MyCRM needs them: title, middle name (optional), gender and residency status. */
  title?: string; middle_name?: string; gender?: string; residency?: string;
  /** 'yes' when post goes to the current address; otherwise `postal_address` holds where it goes. */
  postal_same?: string; postal_address?: string;
  addresses?: FactFindAddress[];
  jobs?: FactFindJob[];
  dependants?: number | null; dependant_ages?: (number | null)[];
  /** Name and date of birth of each dependant, in the same order as `dependant_ages` (which the page fills from the date of birth, so nobody types an age). Asked since 29 Dec 2026; older answers hold ages only. */
  dependant_list?: FactFindDependant[];
  properties?: FactFindProperty[]; super_balance?: number | null; vehicles?: FactFindVehicle[];
  /** Total savings as one figure — how it was asked before bank accounts could be listed one by one. Read through `bankAccounts`. */
  savings?: number | null;
  accounts?: FactFindAccount[]; shares?: FactFindValued[]; home_contents?: number | null; other_assets?: FactFindValued[];
  /** Asset bubbles the client tapped that hold a single figure ('super', 'contents'); list types are selected by having an entry. */
  asset_types?: string[];
  /** Name of the super fund beside `super_balance`; asked of everyone who lists super since 29 Dec 2026. */
  super_fund?: string;
  insurances?: FactFindInsurance[];
  /** What this applicant explicitly declared for a mandatory category they added nothing to: 'none' (they don't have one) or 'shared' (a co-applicant already listed it). */
  position_declared?: Partial<Record<RequiredKey, 'none' | 'shared'>>;
  liabilities?: FactFindLiability[];
  declaration?: boolean; signature_name?: string;
  /** Main applicant only: 'none' | 'link' | 'enter' — whether anyone is applying with them. */
  joint?: string;
  /** The screen the client was last on, so the link resumes exactly there. */
  screen?: string;
};

export const LAST_STEP = 6;
export const STEP_TITLES = ['Privacy', 'About you', 'Address history', 'Employment & income', 'Dependants', 'Assets & liabilities', 'Review & submit'];
export const HISTORY_MONTHS = 36;
/** The declaration clients ticked while the fact find still ended with a signature (before 18 Dec 2026). New fact finds are submitted without one. */
export const DECLARATION = 'I declare that the information I have provided in this fact find is true and correct to the best of my knowledge, and I understand my broker will rely on it.';

export const MARITAL = [['single', 'Single'], ['married', 'Married'], ['de_facto', 'De facto'], ['separated', 'Separated'], ['divorced', 'Divorced'], ['widowed', 'Widowed']] as const;
export const TITLES = [['mr', 'Mr'], ['mrs', 'Mrs'], ['ms', 'Ms'], ['miss', 'Miss'], ['dr', 'Dr'], ['other', 'Other']] as const;
export const GENDERS = [['male', 'Male'], ['female', 'Female'], ['other', 'Other'], ['unsaid', 'Prefer not to say']] as const;
export const RESIDENCY = [['citizen', 'Australian citizen'], ['permanent', 'Permanent resident'], ['nz', 'New Zealand citizen'], ['visa', 'Temporary visa'], ['other', 'Other']] as const;
export const LIVING = [['own', 'Own'], ['rent', 'Rent'], ['board', 'Board']] as const;
export const JOB_TYPES = [['full_time', 'Full-time'], ['part_time', 'Part-time'], ['casual', 'Casual'], ['contract', 'Contract'], ['self_employed', 'Self-employed'], ['not_working', 'Not working']] as const;
export const BUSINESS_STRUCTURES = [['sole_trader', 'Sole trader'], ['company_trust', 'Company or trust']] as const;
const PAYG_TYPES = ['full_time', 'part_time', 'casual', 'contract'];
/** True when this job means the person runs a business: self-employed, or an employee who also has their own business. */
export const runsBusiness = (job?: { type?: string; also_other?: string }) => job?.type === 'self_employed' || (PAYG_TYPES.includes(job?.type ?? '') && job?.also_other === 'yes');
/** True when this job means the person is paid a wage: an employee, or a business owner who also has an employer. */
export const earnsWage = (job?: { type?: string; also_other?: string }) => job?.type === 'self_employed' ? job.also_other === 'yes' : true;
export const ASSET_TYPES = [['property', 'Property'], ['vehicle', 'Vehicle'], ['savings', 'Savings / bank accounts'], ['super', 'Superannuation'], ['shares', 'Shares / investments'], ['contents', 'Home contents'], ['other', 'Other asset']] as const;
/** The liability types clients choose from, in the groups and order the brokerage uses. */
export const LIABILITY_GROUPS = [
  ['Government / Tax', [['ato_centrelink_debt', 'ATO Centrelink Debt'], ['outstanding_tax', 'Outstanding Tax']]],
  ['Card', [['charge_card', 'Charge Card'], ['credit_card', 'Credit Card'], ['store_card', 'Store Card']]],
  ['Other', [['commercial_bill', 'Commercial bill'], ['contingent_liability', 'Contingent Liability'], ['child_maintenance', 'Court Ruled Child Maintenance'], ['court_other_debt', 'Court Ruled Other Debt'], ['hire_purchase', 'Hire Purchase'], ['lease', 'Lease'], ['line_of_credit', 'Line of Credit'], ['loan_as_guarantor', 'Loan as Guarantor'], ['other', 'Other'], ['loan', 'Loan'], ['overdraft', 'Overdraft'], ['mortgage', 'Mortgage'], ['bnpl', 'Buy Now Pay Later']]],
  ['Student', [['student_loan', 'Student Loan']]],
  ['Maintenance', [['maintenance', 'Maintenance']]],
  ['Personal Loan', [['personal_loan', 'Personal Loan']]],
  ['Car Loan', [['car_loan', 'Car Loan']]],
] as const;
/** Every liability label by key; 'hecs' is how student loans were saved before the list changed. */
export const LIABILITY_TYPES: readonly (readonly [string, string])[] = [...LIABILITY_GROUPS.flatMap(group => group[1] as readonly (readonly [string, string])[]), ['hecs', 'Student Loan']];
const CARD_TYPES = ['charge_card', 'credit_card', 'store_card']; const PAYMENT_TYPES = ['maintenance', 'child_maintenance'];
/** What a liability of this type captures: cards a limit and balance, ongoing payments an amount, everything else a balance and repayment. */
export const liabilityKind = (type?: string): 'card' | 'payment' | 'loan' => CARD_TYPES.includes(type ?? '') ? 'card' : PAYMENT_TYPES.includes(type ?? '') ? 'payment' : 'loan';
/** A saved liability's type, with anything unrecognised treated as Other so it is never lost. */
export const liabilityType = (type?: string) => type === 'hecs' ? 'student_loan' : LIABILITY_TYPES.some(t => t[0] === type) ? type! : 'other';
/** The four categories every applicant must answer on the statement of position: add one, or declare they don't have one. */
export const REQUIRED_POSITION = [
  { key: 'super', label: 'Superannuation', none: 'I don’t have superannuation', add: 'Add my superannuation', prompt: 'add your super', shareable: false },
  { key: 'insurance', label: 'Home & contents insurance', none: 'I don’t have home & contents insurance', add: 'Add my home & contents insurance', prompt: 'add your policy', shareable: true },
  { key: 'wages', label: 'Wages account', none: 'My wages are not paid into an account', add: 'Add my wages account', prompt: 'add the account your wages are paid into', shareable: true },
  { key: 'vehicle', label: 'Vehicle', none: 'I don’t have a vehicle', add: 'Add my vehicle', prompt: 'add your vehicle', shareable: true },
] as const;
export type RequiredKey = typeof REQUIRED_POSITION[number]['key'];
type RequiredSource = Pick<FactFindAnswers, 'asset_types' | 'super_balance' | 'insurances' | 'accounts' | 'savings' | 'vehicles'>;
/** True when this applicant has added something of their own in the category. */
export function requiredHas(key: RequiredKey, a: RequiredSource): boolean {
  if (key === 'super') return (a.asset_types ?? []).includes('super') || (a.super_balance ?? null) !== null;
  if (key === 'insurance') return (a.insurances ?? []).length > 0;
  if (key === 'wages') return bankAccounts(a).some(x => x.wages === true);
  return (a.vehicles ?? []).length > 0;
}
/** How the category is answered: an item of their own always wins over a declaration; null = not answered yet. */
export function requiredAnswer(key: RequiredKey, a: FactFindAnswers): 'item' | 'none' | 'shared' | null {
  if (requiredHas(key, a)) return 'item';
  const declared = a.position_declared?.[key];
  return declared === 'none' || (declared === 'shared' && key !== 'super') ? declared : null;
}
/** The declarations still standing once anything added in a category has superseded its declaration. */
export function keptDeclarations(a: FactFindAnswers): NonNullable<FactFindAnswers['position_declared']> {
  return Object.fromEntries(REQUIRED_POSITION.flatMap(({ key }) => { const answer = requiredAnswer(key, a); return answer === 'none' || answer === 'shared' ? [[key, answer]] : []; }));
}
/** The answered mandatory categories as staff read them. A category nobody has answered is left out, so fact finds completed before the rule look as they always did. */
export type RequiredLine = { key: RequiredKey; label: string; text: string; declared: boolean };
export function requiredLines(a: FactFindAnswers, money: (value?: number | null) => string): RequiredLine[] {
  const join = (parts: (string | false | null | undefined)[]) => parts.map(part => (part || '').toString().trim()).filter(Boolean).join(' · ');
  return REQUIRED_POSITION.flatMap(({ key, label }): RequiredLine[] => {
    const answer = requiredAnswer(key, a); if (!answer) return [];
    if (answer === 'none') return [{ key, label, declared: true, text: key === 'wages' ? 'Client declared their wages are not paid into an account' : 'Client declared they don’t have one' }];
    if (answer === 'shared') return [{ key, label, declared: true, text: 'Client declared it is shared with their co-applicant, who listed it' }];
    const text = key === 'super' ? join([a.super_fund, (a.super_balance ?? null) !== null && money(a.super_balance)])
      : key === 'insurance' ? (a.insurances ?? []).map(x => (x.insured ?? null) !== null ? `Estimated value ${money(x.insured)}` : 'Added').join('; ')
      : key === 'wages' ? bankAccounts(a).filter(x => x.wages).map(x => join([x.institution || 'Bank account', x.balance !== null && money(x.balance)])).join('; ')
      : (a.vehicles ?? []).map(v => join([v.description?.trim() || 'Vehicle', (v.value ?? null) !== null && `Estimated value ${money(v.value)}`, vehicleOwing(v) !== null && `Owing ${money(vehicleOwing(v))}`])).join('; ');
    return [{ key, label, declared: false, text: text || 'Added' }];
  });
}
/** Bank accounts one by one; a single savings total saved earlier reads as one account. */
export function bankAccounts(a: Pick<FactFindAnswers, 'accounts' | 'savings'>): FactFindAccount[] {
  return a.accounts ?? ((a.savings ?? null) !== null ? [{ id: 'savings', institution: '', balance: a.savings ?? null }] : []);
}
export const JOINT = [['none', 'No, just me'], ['link', 'Send them their own link'], ['enter', 'I’ll enter their details for them']] as const;
export const PARTNER_FLAG = 'Entered by partner — must personally review and submit';
/** The only answers one applicant may enter on behalf of another. Assets, the declaration and the signature are never included. */
export const PARTNER_FIELDS = ['first_name', 'last_name', 'dob', 'email', 'phone', 'marital_status', 'title', 'middle_name', 'gender', 'residency', 'postal_same', 'postal_address', 'addresses', 'jobs', 'dependants', 'dependant_ages', 'dependant_list'] as const;
export function partnerFields(a: FactFindAnswers): FactFindAnswers {
  const out: Record<string, unknown> = {};
  for (const key of PARTNER_FIELDS) if (a[key] !== undefined) out[key] = a[key];
  return out as FactFindAnswers;
}
export const labelOf = (options: readonly (readonly [string, string])[], value?: string) => options.find(o => o[0] === value)?.[1] ?? '';

/** Today's date in Sydney as YYYY-MM-DD, so browser and server agree on "now". */
export function sydneyToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** Whole years since a date of birth; null when the date is missing, not a real date or in the future. */
export function ageFromDob(dob?: string, today = sydneyToday()): number | null {
  if (!dob || !/^\d{4}-\d{2}-\d{2}$/.test(dob) || dob > today) return null;
  const real = new Date(`${dob}T00:00:00Z`);
  if (Number.isNaN(real.getTime()) || real.toISOString().slice(0, 10) !== dob) return null;
  return Number(today.slice(0, 4)) - Number(dob.slice(0, 4)) - (today.slice(5) < dob.slice(5) ? 1 : 0);
}
/** One line per dependant (name · born · age, the age worked out from the date of birth) for the review, the staff view and the PDF. Null when no dependant has a name or date of birth, so answers saved with ages only read exactly as they always did. */
export function dependantLines(a: Pick<FactFindAnswers, 'dependants' | 'dependant_ages' | 'dependant_list'>, today = sydneyToday()): string[] | null {
  const list = a.dependant_list ?? []; const ages = a.dependant_ages ?? [];
  if (!a.dependants || !list.some(d => d?.name?.trim() || d?.dob)) return null;
  return Array.from({ length: a.dependants }, (_, i) => {
    const d = list[i]; const derived = ageFromDob(d?.dob, today); const age = derived ?? ages[i] ?? null;
    return [d?.name?.trim(), derived !== null && `Born ${d!.dob.split('-').reverse().join('/')}`, age !== null && `Age ${age}`].filter(Boolean).join(' · ') || '—';
  });
}
const NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function monthIndex(value?: string) { const m = MONTH.exec(value ?? ''); return m ? Number(m[1]) * 12 + Number(m[2]) - 1 : null; }
export function monthLabel(value?: string) { const i = monthIndex(value); return i === null ? '' : `${NAMES[i % 12]} ${Math.floor(i / 12)}`; }
const indexLabel = (i: number) => `${NAMES[i % 12]} ${Math.floor(i / 12)}`;

/**
 * Checks a history (first entry is the current one, running to today) covers
 * every month of the last `required` months. Overlaps are counted once.
 */
export function historyCoverage(periods: { from: string; to: string }[], today: string, required = HISTORY_MONTHS) {
  const now = monthIndex(today.slice(0, 7)) ?? 0; const start = now - required;
  const covered = new Set<number>();
  periods.forEach((period, i) => {
    const from = monthIndex(period.from); const to = i === 0 ? now : monthIndex(period.to);
    if (from === null || to === null) return;
    for (let m = Math.max(from, start); m <= Math.min(to, now); m++) covered.add(m);
  });
  const gaps: { from: string; to: string }[] = []; let open: number | null = null;
  for (let m = start; m <= now + 1; m++) {
    const missing = m <= now && !covered.has(m);
    if (missing && open === null) open = m;
    if (!missing && open !== null) { gaps.push({ from: indexLabel(open), to: indexLabel(m - 1) }); open = null; }
  }
  return { ok: gaps.length === 0, gaps, months: Math.min(required, covered.size) };
}

const sum = (values: (number | null | undefined)[]) => values.reduce<number>((total, v) => total + (v ?? 0), 0);
export const YES_NO = [['yes', 'Yes'], ['no', 'No']] as const;
/** 'yes' | 'no' | '' (not answered). Answers saved before the question existed count as yes when a balance was entered. */
export function loanAnswer(asset: { has_loan?: string; loan?: number | null }): string {
  if (asset.has_loan === 'yes' || asset.has_loan === 'no') return asset.has_loan;
  return (asset.loan ?? 0) > 0 ? 'yes' : '';
}
/** What is owing on a vehicle: only an amount above zero is a loan, so a blank or zero answer never becomes a liability. */
export const vehicleOwing = (v: { has_loan?: string; loan?: number | null }): number | null => loanAnswer(v) === 'yes' && (v.loan ?? 0) > 0 ? v.loan! : null;
export type LinkedLoan = { id: string; asset: 'property' | 'vehicle'; kind: string; linkedTo: string; lender: string; balance: number | null; repayment: number | null };
/** The loans entered against properties and vehicles, as liabilities linked to their asset. Each exists once, on its asset. */
export function assetLoans(a: FactFindAnswers): LinkedLoan[] {
  const row = (asset: 'property' | 'vehicle', kind: string, fallback: string, x: { id: string; has_loan?: string; loan?: number | null; loan_repayment?: number | null; loan_lender?: string }, name: string): LinkedLoan[] =>
    loanAnswer(x) === 'yes' ? [{ id: `${asset}-${x.id}`, asset, kind, linkedTo: name.trim() || fallback, lender: (x.loan_lender ?? '').trim(), balance: x.loan ?? null, repayment: x.loan_repayment ?? null }] : [];
  return [
    ...(a.properties ?? []).flatMap((p, i) => row('property', 'Mortgage', `Property ${i + 1}`, p, p.address ?? '')),
    ...(a.vehicles ?? []).flatMap((v, i) => vehicleOwing(v) !== null ? row('vehicle', 'Car Loan', `Vehicle ${i + 1}`, v, v.description ?? '') : []),
  ];
}
export function positionTotals(a: FactFindAnswers) {
  const linked = assetLoans(a);
  const assets = sum((a.properties ?? []).map(p => p.value)) + (a.super_balance ?? 0) + sum(bankAccounts(a).map(x => x.balance)) + sum((a.vehicles ?? []).map(v => v.value))
    + sum((a.shares ?? []).map(x => x.value)) + (a.home_contents ?? 0) + sum((a.other_assets ?? []).map(x => x.value));
  const liabilities = sum(linked.map(l => l.balance)) + sum((a.liabilities ?? []).map(l => l.balance));
  return { assets, liabilities, net: assets - liabilities, repayments: sum(linked.map(l => l.repayment)) + sum((a.liabilities ?? []).map(l => l.repayment)) };
}

const filled = (value?: string, min = 1) => (value?.trim().length ?? 0) >= min;
/** One missing or wrong answer: `field` is the on-screen control to highlight and scroll to. */
export type FactFindIssue = { field: string; text: string };
function periodIssues(label: string, prefix: string, periods: { id: string; from: string; to: string }[], today: string) {
  const out: FactFindIssue[] = []; const now = monthIndex(today.slice(0, 7)) ?? 0;
  periods.forEach((p, i) => {
    const name = i === 0 ? `your current ${label}` : `previous ${label} ${i}`;
    const from = monthIndex(p.from); const to = monthIndex(p.to);
    if (from === null) out.push({ field: `${prefix}-from-${p.id}`, text: `Add the start month for ${name}.` });
    else if (from > now) out.push({ field: `${prefix}-from-${p.id}`, text: `The start month for ${name} can't be in the future.` });
    if (i > 0) {
      if (to === null) out.push({ field: `${prefix}-to-${p.id}`, text: `Add the end month for ${name}.` });
      else if (from !== null && to < from) out.push({ field: `${prefix}-to-${p.id}`, text: `The end month for ${name} is before its start.` });
    }
  });
  if (!out.length) {
    const coverage = historyCoverage(periods, today);
    coverage.gaps.forEach(gap => out.push({ field: 'coverage', text: `We need 3 years of history. Add your ${label} from ${gap.from} to ${gap.to}.` }));
  }
  return out;
}

/** Plain-English list of what is still missing on a screen (empty = complete). */
export const jointProblems = (a: FactFindAnswers) => JOINT.some(option => option[0] === a.joint) ? [] : ['Tell us whether anyone is applying with you.'];

/** `signature`: also require the declaration tick and typed name the earlier version ended with. */
/** `name`: the applicant's first name, added to the mandatory-category messages when there are co-applicants. `skipRequired`: a page loaded before the four mandatory categories existed. */
/** `skipBasic`: a page loaded before the 29 Dec 2026 additions (title, gender, residency, postal address, super fund name, wages bank), which it cannot answer. */
/** `skipDependants`: a page loaded before dependants were asked for a name and date of birth; it can only send ages. */
type Who = { primary?: boolean; signature?: boolean; name?: string; skipRequired?: boolean; skipBasic?: boolean; skipDependants?: boolean };
/** What is still missing on a saved step, each with the control it belongs to (empty = complete). */
export function stepIssues(step: number, a: FactFindAnswers, today = sydneyToday(), who: Who = {}): FactFindIssue[] {
  const out: FactFindIssue[] = []; const add = (field: string, text: string) => { out.push({ field, text }); };
  const basic = !who.skipRequired && !who.skipBasic;
  if (step === 1) {
    if (basic && !labelOf(TITLES, a.title)) add('title', 'Choose your title.');
    if (!filled(a.first_name) || !filled(a.last_name)) add(filled(a.first_name) ? 'last_name' : 'first_name', 'Enter your first and last name.');
    const dob = /^\d{4}-\d{2}-\d{2}$/.test(a.dob ?? '') ? a.dob! : '';
    const age = dob ? Number(today.slice(0, 4)) - Number(dob.slice(0, 4)) - (today.slice(5) < dob.slice(5) ? 1 : 0) : -1;
    if (!dob || Number.isNaN(Date.parse(dob))) add('dob', 'Enter your date of birth.');
    else if (age < 18 || age > 110) add('dob', 'Check your date of birth — you must be 18 or over.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email ?? '')) add('email', 'Enter a valid email address.');
    if ((a.phone ?? '').replace(/\D/g, '').length < 8) add('phone', 'Enter your mobile number.');
    if (!labelOf(MARITAL, a.marital_status)) add('marital_status', 'Choose your marital status.');
    if (basic && !labelOf(GENDERS, a.gender)) add('gender', 'Choose your gender (or “Prefer not to say”).');
    if (basic && !labelOf(RESIDENCY, a.residency)) add('residency', 'Choose your residency status.');
    if (who.primary) jointProblems(a).forEach(text => add('joint', text));
  }
  if (step === 2) {
    const list = a.addresses ?? [];
    if (!list.length) return [{ field: 'address-current', text: 'Add your current address.' }];
    list.forEach((item, i) => {
      const name = i === 0 ? 'your current address' : `previous address ${i}`;
      if (!filled(item.address, 5)) add(`address-${item.id}`, `Enter the full address for ${name}.`);
      if (!labelOf(LIVING, item.living)) add(`living-${item.id}`, `Choose own, rent or board for ${name}.`);
    });
    if (basic && a.postal_same !== 'yes' && a.postal_same !== 'no') add('postal_same', 'Tell us whether your postal address is the same as your current address.');
    else if (basic && a.postal_same === 'no' && !filled(a.postal_address, 5)) add('postal_address', 'Enter your postal address.');
    out.push(...periodIssues('address', 'address', list, today));
  }
  if (step === 3) {
    const list = a.jobs ?? [];
    if (!list.length) return [{ field: 'job-type-current', text: 'Add your current employment.' }];
    list.forEach((job, i) => {
      const name = i === 0 ? 'your current employment' : `previous employment ${i}`;
      if (!labelOf(JOB_TYPES, job.type)) { add(`job-type-${job.id}`, `Choose the employment type for ${name}.`); return; }
      if (job.type === 'not_working') return;
      if (!filled(job.employer)) add(`employer-${job.id}`, `Enter the ${job.type === 'self_employed' ? 'business name' : 'employer'} for ${name}.`);
      const firm = job.type === 'self_employed' ? 'business' : 'employer';
      if (!filled(job.employer_address, 5)) add(`employer-address-${job.id}`, `Enter the ${firm} address for ${name}.`);
      if ((job.employer_phone ?? '').replace(/\D/g, '').length < 8) add(`employer-phone-${job.id}`, `Enter the ${firm} phone number for ${name}.`);
      if (job.type === 'self_employed') {
        if ((job.abn ?? '').replace(/\D/g, '').length !== 11) add(`abn-${job.id}`, `Enter the 11-digit ABN for ${name}.`);
        if (job.years_trading === null) add(`years-${job.id}`, `Enter the years trading for ${name}.`);
        if (i === 0 && !filled(job.accountant_firm)) add(`accountant-firm-${job.id}`, 'Enter your accounting firm’s name (type “None” if you don’t use one).');
      } else if (!filled(job.role)) add(`role-${job.id}`, `Enter your role for ${name}.`);
      if (i === 0 && runsBusiness(job)) {
        if (!labelOf(BUSINESS_STRUCTURES, job.structure)) add(`structure-${job.id}`, 'Choose how the business is set up.');
        if (job.bas_registered !== 'yes' && job.bas_registered !== 'no') add(`bas-${job.id}`, 'Tell us whether the business is registered for GST.');
      }
      if (i === 0 && job.base_income === null) add('base-income', 'Enter your yearly income before tax.');
    });
    out.push(...periodIssues('employment', 'job', list, today));
  }
  if (step === 4) {
    const ages = a.dependant_ages ?? [];
    if (a.dependants === null || a.dependants === undefined) add('dependants', 'Tell us how many dependants you have (0 if none).');
    else if (basic && !who.skipDependants) {
      for (let i = 0; i < a.dependants; i++) {
        const d = a.dependant_list?.[i]; const named = filled(d?.name); const who_ = named ? d!.name.trim() : `dependant ${i + 1}`; const age = ageFromDob(d?.dob, today);
        if (!named) add(`dependant-name-${i}`, `Enter the name of dependant ${i + 1}.`);
        if (!d?.dob) add(`dependant-dob-${i}`, `Enter the date of birth of ${who_}.`);
        else if (/^\d{4}-\d{2}-\d{2}$/.test(d.dob) && d.dob > today) add(`dependant-dob-${i}`, `The date of birth of ${who_} can’t be in the future.`);
        else if (age === null || age > 99) add(`dependant-dob-${i}`, `Check the date of birth of ${who_}.`);
      }
    }
    else if (ages.length !== a.dependants) add('dependants', 'Enter the age of each dependant.');
    else if (ages.some(age => age === null)) add(`dependant-age-${ages.findIndex(age => age === null)}`, 'Enter the age of each dependant.');
  }
  if (step === 5) {
    (a.properties ?? []).forEach((p, i) => { if (!filled(p.address, 5) || p.value === null) add(filled(p.address, 5) ? `property-value-${p.id}` : `property-address-${p.id}`, `Enter the address and value for property ${i + 1}, or remove it.`); });
    (a.vehicles ?? []).forEach((v, i) => { if (!filled(v.description) || v.value === null) add(filled(v.description) ? `vehicle-value-${v.id}` : `vehicle-description-${v.id}`, `Enter the make and model and estimated value for vehicle ${i + 1}, or remove it.`); });
    const loanIssues = (kind: 'property', x: { id: string; has_loan?: string; loan?: number | null }, n: number) => {
      const answer = loanAnswer(x);
      if (!answer) add(`${kind}-has-loan-${x.id}`, `Tell us whether there’s a loan on ${kind} ${n}.`);
      else if (answer === 'yes' && (x.loan ?? null) === null) add(`${kind}-loan-${x.id}`, `Enter the estimated loan balance for ${kind} ${n}.`);
    };
    (a.properties ?? []).forEach((p, i) => loanIssues('property', p, i + 1));
    // A vehicle only has an optional amount owing: blank or zero means no loan, so there is nothing to ask.
    const picked = a.asset_types ?? [];
    bankAccounts(a).forEach((x, i) => {
      if (basic && x.wages === true && !filled(x.institution)) add(`account-institution-${x.id}`, `Enter the bank or institution for your wages account (bank account ${i + 1}).`);
      if (x.balance === null) add(`account-balance-${x.id}`, `Enter the balance for bank account ${i + 1}, or remove it.`);
    });
    if (basic && (picked.includes('super') || (a.super_balance ?? null) !== null) && !filled(a.super_fund)) add('super-fund', 'Enter your super fund’s name (type “Not sure” if you don’t know it).');
    if (picked.includes('super') && (a.super_balance ?? null) === null) add('super-balance', 'Enter your super balance, or untick Superannuation.');
    (a.shares ?? []).forEach((x, i) => { if (x.value === null) add(`share-value-${x.id}`, `Enter the value of shares / investments ${i + 1}, or remove it.`); });
    if (picked.includes('contents') && (a.home_contents ?? null) === null) add('home-contents', 'Enter the value of your home contents, or untick Home contents.');
    (a.other_assets ?? []).forEach((x, i) => { if (!filled(x.description) || x.value === null) add(filled(x.description) ? `other-value-${x.id}` : `other-description-${x.id}`, `Enter what other asset ${i + 1} is and its value, or remove it.`); });
    (a.insurances ?? []).forEach((x, i) => {
      // Older saved policies may have an insurer or premium but no value; keep them readable and do not invalidate them.
      const legacy = x.insurer !== undefined || x.premium !== undefined;
      if ((x.insured ?? null) === null && !legacy) add(`insurance-insured-${x.id}`, `Enter the estimated value for home & contents insurance ${i + 1}, or remove it.`);
    });
    // Every applicant answers these four for themselves: something added, or an explicit declaration.
    if (!who.skipRequired) REQUIRED_POSITION.forEach(item => { if (!requiredAnswer(item.key, a)) add(`required-${item.key}`, `${item.label}${who.name ? ` (${who.name})` : ''}: ${item.prompt}, or tick “${item.none}”.`); });
    (a.liabilities ?? []).forEach(l => {
      const kind = liabilityKind(liabilityType(l.type)); const name = labelOf(LIABILITY_TYPES, liabilityType(l.type));
      if (kind === 'card' && l.limit === null) add(`debt-limit-${l.id}`, `Enter the card limit for your ${name}, or remove it.`);
      else if (kind === 'payment' && l.repayment === null) add(`debt-repayment-${l.id}`, `Enter the monthly amount for ${name}, or remove it.`);
      else if (kind === 'loan' && l.balance === null) add(`debt-balance-${l.id}`, `Enter the balance owing for your ${name}, or remove it.`);
    });
  }
  // The last step is a review. Only a fact find that is still signed (a client on the earlier version) needs these.
  if (step === 6 && who.signature) {
    if (a.declaration !== true) add('declaration', 'Please tick the declaration box.');
    if (!filled(a.signature_name, 2)) add('signature_name', 'Please type your full name to sign.');
  }
  return out;
}
export const stepProblems = (step: number, a: FactFindAnswers, today = sydneyToday(), who: Who = {}): string[] => stepIssues(step, a, today, who).map(issue => issue.text);

/** First screen that still has something missing, or null when ready to submit. */
export function firstIncompleteStep(a: FactFindAnswers, today = sydneyToday(), who: Who = {}) {
  for (let step = 1; step <= LAST_STEP; step++) if (stepProblems(step, a, today, who).length) return step;
  return null;
}

export type FactFindStatus = 'not_started' | 'in_progress' | 'awaiting_review' | 'signed';
type StatusInput = { signed_at?: string | null; current_step?: number; revision?: number; consented?: boolean; entered_by_applicant_id?: string | null; partner_entered_at?: string | null };
export function applicantStatus(applicant: StatusInput): FactFindStatus {
  if (applicant.signed_at) return 'signed';
  // Details a partner entered never count as the person's own until they personally review and submit them.
  if (applicant.entered_by_applicant_id && applicant.partner_entered_at) return 'awaiting_review';
  return applicant.consented || (applicant.current_step ?? 0) > 0 || (applicant.revision ?? 0) > 0 ? 'in_progress' : 'not_started';
}
export const STATUS_LABEL: Record<string, string> = { not_started: 'Not started', in_progress: 'In progress', awaiting_review: 'Entered by partner — awaiting review', signed: 'Completed', submitted: 'Completed' };

/** A deal's fact find is completed only when every applicant has personally submitted theirs. The stored word is still 'signed'. */
export function dealProgress(applicants: StatusInput[]) {
  const statuses = applicants.map(applicantStatus); const signed = statuses.filter(status => status === 'signed').length;
  const status: FactFindStatus = applicants.length > 0 && signed === applicants.length ? 'signed' : statuses.some(value => value !== 'not_started') ? 'in_progress' : 'not_started';
  return { signed, total: applicants.length, status, label: applicants.length > 1 ? `${signed} of ${applicants.length} applicants completed` : '' };
}

/** Combined statement of position: each applicant lists only what the others have not, so nothing is counted twice. */
export function combinedTotals(all: FactFindAnswers[]) {
  return all.map(positionTotals).reduce((sum, t) => ({ assets: sum.assets + t.assets, liabilities: sum.liabilities + t.liabilities, net: sum.net + t.net, repayments: sum.repayments + t.repayments }), { assets: 0, liabilities: 0, net: 0, repayments: 0 });
}
