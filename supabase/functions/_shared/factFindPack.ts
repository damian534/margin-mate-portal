// The content of an applicant's signed answer pack, as plain sections of label/value rows.
// Dependency-free so the PDF writer and the tests share one definition of what the pack says.
import { BUSINESS_STRUCTURES, GENDERS, JOB_TYPES, LIABILITY_TYPES, LIVING, MARITAL, RESIDENCY, TITLES, assetLoans, bankAccounts, labelOf, liabilityKind, liabilityType, loanAnswer, monthLabel, positionTotals, requiredLines, runsBusiness, vehicleOwing, type FactFindAnswers, dependantLines, sydneyToday } from './factFindAnswers.ts';

export type PackSection = { title: string; rows: [string, string][] };
export type PackMeta = {
  consent?: { typed_name?: string | null; accepted_at?: string | null; privacy_version?: string | null; privacy_text?: string | null } | null;
  signature: { name?: string | null; at?: string | null; declaration?: string | null };
};
const money = (value?: number | null) => { const n = Math.round(value ?? 0); return `${n < 0 ? '-' : ''}$${Math.abs(n).toLocaleString('en-AU')}`; };
const date = (value?: string) => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '') ? value!.split('-').reverse().join('/') : '';
export const sydneyDateTime = (iso?: string | null) => iso ? new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Sydney', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) + ' (Sydney time)' : '';
const join = (parts: (string | false | null | undefined)[]) => parts.map(p => (p || '').toString().trim()).filter(Boolean).join(' · ');

export function factFindPack(a: FactFindAnswers, meta: PackMeta): PackSection[] {
  // Dependants' ages are as at the day the fact find was submitted, so the PDF never changes after the fact.
  const submitted = new Date(meta.signature.at ?? ''); const asAt = Number.isNaN(submitted.getTime()) ? sydneyToday() : sydneyToday(submitted);
  const totals = positionTotals(a); const loans = assetLoans(a);
  const row = (label: string, value?: string | null): [string, string] => [label, value?.toString().trim() || '—'];
  return [
    { title: 'About', rows: [
      // Title, middle name, gender and residency are listed only when answered, so fact finds completed before they were asked read as before.
      ...(labelOf(TITLES, a.title) ? [row('Title', labelOf(TITLES, a.title))] : []),
      row('Full name', `${a.first_name ?? ''} ${a.last_name ?? ''}`), ...(a.middle_name?.trim() ? [row('Middle name', a.middle_name)] : []),
      row('Date of birth', date(a.dob)), row('Email', a.email), row('Mobile', a.phone), row('Marital status', labelOf(MARITAL, a.marital_status)),
      ...(labelOf(GENDERS, a.gender) ? [row('Gender', labelOf(GENDERS, a.gender))] : []), ...(labelOf(RESIDENCY, a.residency) ? [row('Residency status', labelOf(RESIDENCY, a.residency))] : []),
    ] },
    { title: 'Address history', rows: [...(a.addresses ?? []).map((x, i) => row(i === 0 ? 'Current address' : `Previous address ${i}`, join([x.address, labelOf(LIVING, x.living), `${monthLabel(x.from)} – ${i === 0 ? 'now' : monthLabel(x.to)}`]))),
      ...(a.postal_same === 'yes' ? [row('Postal address', 'Same as current address')] : a.postal_same === 'no' ? [row('Postal address', a.postal_address)] : [])] },
    {
      title: 'Employment and income', rows: (a.jobs ?? []).flatMap((job, i): [string, string][] => {
        const self = job.type === 'self_employed'; const name = i === 0 ? 'Current employment' : `Previous employment ${i}`;
        if (job.type === 'not_working') return [row(name, join(['Not working', `${monthLabel(job.from)} – ${i === 0 ? 'now' : monthLabel(job.to)}`]))];
        return [
          row(name, join([labelOf(JOB_TYPES, job.type), job.employer, job.role, `${monthLabel(job.from)} – ${i === 0 ? 'now' : monthLabel(job.to)}`])),
          ...(job.employer_address?.trim() ? [row(self ? 'Business address' : 'Employer address', job.employer_address.trim())] : []),
          ...(job.employer_phone?.trim() ? [row(self ? 'Business phone' : 'Employer phone', job.employer_phone.trim())] : []),
          ...(self ? [row('ABN and trading', join([`ABN ${job.abn}`, `${job.years_trading ?? 0} years trading`]))] : []),
          ...(self && i === 0 ? [row('Accountant', join([job.accountant_firm, job.accountant_contact, job.accountant_details]))] : []),
          ...(i === 0 && runsBusiness(job) ? [row('Business', join([self ? '' : 'Also runs a business', labelOf(BUSINESS_STRUCTURES, job.structure), job.bas_registered === 'yes' ? 'Registered for GST' : job.bas_registered === 'no' ? 'Not registered for GST' : '']))] : []),
          ...(i === 0 && self && job.also_other === 'yes' ? [row('Other work', 'Also earns a wage from an employer')] : []),
          ...(i === 0 ? [row('Yearly income before tax', money(job.base_income)), ...(job.other_income ? [row('Other yearly income', money(job.other_income))] : [])] : []),
        ];
      }),
    },
    { title: 'Dependants', rows: [row('Number of dependants', a.dependants === null || a.dependants === undefined ? '' : String(a.dependants)), ...(a.dependants ? dependantLines(a, asAt)?.map((line, i) => row(`Dependant ${i + 1}`, line)) ?? [row('Ages', (a.dependant_ages ?? []).map(age => age ?? '?').join(', '))] : [])] },
    {
      title: 'Assets', rows: [
        ...(a.properties ?? []).map((p, i) => row(`Property ${i + 1}`, join([p.address, `Value ${money(p.value)}`, loanAnswer(p) === 'yes' ? 'Has a loan' : 'No loan', p.rented === 'yes' && 'Rented out']))),
        // Listed only when the client entered a super balance, like every other asset type.
        ...((a.super_balance ?? null) !== null ? [row('Super', join([a.super_fund, money(a.super_balance)]))] : []),
        ...bankAccounts(a).map((x, i) => row(`Bank account ${i + 1}`, join([x.institution, money(x.balance), x.wages && 'Wages paid into this account']))),
        ...(a.shares ?? []).map((x, i) => row(`Shares / investments ${i + 1}`, join([x.description, money(x.value)]))),
        ...((a.home_contents ?? null) !== null ? [row('Home contents', money(a.home_contents))] : []),
        ...(a.other_assets ?? []).map((x, i) => row(`Other asset ${i + 1}`, join([x.description, money(x.value)]))),
        ...(a.vehicles ?? []).map((v, i) => row(`Vehicle ${i + 1}`, join([v.description, `Estimated value ${money(v.value)}`, vehicleOwing(v) !== null ? `Owing ${money(vehicleOwing(v))}` : 'No loan']))),
      ],
    },
    {
      title: 'Liabilities', rows: [
        ...loans.map(l => row(l.kind, join([l.lender, `Linked to ${l.linkedTo}`, `Balance ${money(l.balance)}`, l.repayment !== null && `${money(l.repayment)} a month`]))),
        ...(a.liabilities ?? []).map(l => row(labelOf(LIABILITY_TYPES, liabilityType(l.type)) || 'Debt', join([l.lender, liabilityKind(liabilityType(l.type)) !== 'payment' && `Balance ${money(l.balance)}`, l.limit !== null && `Limit ${money(l.limit)}`, l.repayment !== null && `${money(l.repayment)} a month`]))),
        ...(!loans.length && !(a.liabilities ?? []).length ? [row('Debts', 'None listed')] : []),
      ],
    },
    // Each applicant's own answer to the four mandatory categories; a declaration is spelt out so it never reads as skipped.
    { title: 'Superannuation, insurance, wages account and vehicle', rows: requiredLines(a, money).map(line => row(line.label, line.text)) },
    { title: 'Position', rows: [row('Total assets', money(totals.assets)), row('Total liabilities', money(totals.liabilities)), row('Net position', money(totals.net)), row('Monthly repayments', money(totals.repayments))] },
    { title: 'Consent', rows: meta.consent ? [row('Consent given by', meta.consent.typed_name), row('Accepted', sydneyDateTime(meta.consent.accepted_at)), row('Wording', meta.consent.privacy_text), row('Version', meta.consent.privacy_version)] : [row('Consent', 'Not recorded')] },
    // Fact finds completed since 18 Dec 2026 are submitted without a signature; earlier ones keep their signature record.
    meta.signature.name
      ? { title: 'Declaration and signature', rows: [row('Signed name', meta.signature.name), row('Signed', sydneyDateTime(meta.signature.at)), row('Declaration', meta.signature.declaration)] }
      : { title: 'Submission', rows: [row('Submitted by the client', sydneyDateTime(meta.signature.at))] },
  ].filter(section => section.rows.length > 0);
}
