// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { ageFromDob, dependantLines, applicantStatus, assetLoans, bankAccounts, LIABILITY_GROUPS, liabilityKind, stepIssues, combinedTotals, dealProgress, partnerFields, firstIncompleteStep, historyCoverage, keptDeclarations, positionTotals, requiredAnswer, requiredLines, stepProblems, type FactFindAnswers } from '../../supabase/functions/_shared/factFindAnswers';

const today = '2026-12-10';
/** The four mandatory position categories, each answered with a declaration, so tests about other rules stay about those rules. */
const D = { position_declared: { super: 'none', insurance: 'none', wages: 'none', vehicle: 'none' } } as const;
const complete: FactFindAnswers = {
  ...D,
  first_name: 'Sam', last_name: 'Taylor', dob: '1988-04-02', email: 'sam@example.com', phone: '0400 000 000', marital_status: 'married',
  title: 'mr', gender: 'male', residency: 'citizen', postal_same: 'yes',
  addresses: [{ id: 'a', address: '1 King Street, Sydney NSW', living: 'rent', from: '2023-12', to: '' }],
  jobs: [{ id: 'j', type: 'full_time', employer: 'Acme', role: 'Analyst', abn: '', years_trading: null, from: '2020-01', to: '', base_income: 120000, other_income: null, employer_address: '1 Test Street, Carlton VIC 3053', employer_phone: '03 9000 0000' }],
  dependants: 0, dependant_ages: [], declaration: true, signature_name: 'Sam Taylor',
};

describe('fact find three-year history', () => {
  it('accepts a history that starts exactly 36 months ago', () => {
    expect(historyCoverage([{ from: '2023-12', to: '' }], today).ok).toBe(true);
  });
  it('names the missing months when the history is one month short', () => {
    expect(historyCoverage([{ from: '2024-01', to: '' }], today).gaps).toEqual([{ from: 'Dec 2023', to: 'Dec 2023' }]);
  });
  it('finds a gap between a previous and the current entry', () => {
    const result = historyCoverage([{ from: '2025-06', to: '' }, { from: '2022-01', to: '2025-02' }], today);
    expect(result.gaps).toEqual([{ from: 'Mar 2025', to: 'May 2025' }]);
  });
  it('accepts back-to-back and overlapping entries', () => {
    expect(historyCoverage([{ from: '2025-06', to: '' }, { from: '2022-01', to: '2025-05' }], today).ok).toBe(true);
    expect(historyCoverage([{ from: '2025-06', to: '' }, { from: '2022-01', to: '2025-09' }], today).ok).toBe(true);
  });
  it('blocks the address and employment screens until 3 years are covered', () => {
    const short = { ...complete, addresses: [{ ...complete.addresses![0], from: '2025-01' }], jobs: [{ ...complete.jobs![0], from: '2025-01' }] };
    expect(stepProblems(2, short, today)).toEqual(['We need 3 years of history. Add your address from Dec 2023 to Dec 2024.']);
    expect(stepProblems(3, short, today)).toEqual(['We need 3 years of history. Add your employment from Dec 2023 to Dec 2024.']);
    expect(stepProblems(2, complete, today)).toEqual([]);
  });
});

describe('fact find answers', () => {
  it('requires ABN and years trading for self-employed applicants', () => {
    const selfEmployed = { ...complete, jobs: [{ ...complete.jobs![0], type: 'self_employed', employer: 'Taylor Co', abn: '123', years_trading: null, structure: 'sole_trader', bas_registered: 'no' }] };
    expect(stepProblems(3, selfEmployed, today)).toEqual(['Enter the 11-digit ABN for your current employment.', 'Enter the years trading for your current employment.', 'Enter your accounting firm’s name (type “None” if you don’t use one).']);
    selfEmployed.jobs[0] = { ...selfEmployed.jobs[0], abn: '51 824 753 556', years_trading: 4, accountant_firm: 'Ledger & Co' };
    expect(stepProblems(3, selfEmployed, today)).toEqual([]);
  });
  it('requires an age for every dependant', () => {
    // A page loaded before names and dates of birth were asked can only send ages.
    expect(stepProblems(4, { dependants: 2, dependant_ages: [3, null] }, today, { skipDependants: true })).toHaveLength(1);
    expect(stepProblems(4, { dependants: 2, dependant_ages: [3, 7] }, today, { skipDependants: true })).toEqual([]);
    expect(stepProblems(4, {}, today)).toHaveLength(1);
  });
  it('requires a name and a date of birth for every dependant, and never a typed age', () => {
    const kids = (list: { name: string; dob: string }[]) => stepIssues(4, { dependants: list.length, dependant_list: list }, '2026-12-29');
    expect(kids([{ name: 'Mia Dummy', dob: '2019-04-02' }])).toEqual([]);
    expect(stepIssues(4, { dependants: 0, dependant_ages: [] }, '2026-12-29')).toEqual([]);
    expect(kids([{ name: ' ', dob: '2019-04-02' }])).toEqual([{ field: 'dependant-name-0', text: 'Enter the name of dependant 1.' }]);
    expect(kids([{ name: 'Mia Dummy', dob: '' }])).toEqual([{ field: 'dependant-dob-0', text: 'Enter the date of birth of Mia Dummy.' }]);
    expect(kids([{ name: 'Mia Dummy', dob: '2026-12-30' }])).toEqual([{ field: 'dependant-dob-0', text: 'The date of birth of Mia Dummy can’t be in the future.' }]);
    expect(kids([{ name: 'Mia Dummy', dob: '2019-02-31' }])).toEqual([{ field: 'dependant-dob-0', text: 'Check the date of birth of Mia Dummy.' }]);
    expect(kids([{ name: 'Mia Dummy', dob: '1900-01-01' }])[0].text).toBe('Check the date of birth of Mia Dummy.');
    // An in-progress fact find with ages only is asked for both, and keeps what it had.
    expect(stepIssues(4, { dependants: 2, dependant_ages: [3, 7] }, '2026-12-29').map(i => i.field)).toEqual(['dependant-name-0', 'dependant-dob-0', 'dependant-name-1', 'dependant-dob-1']);
  });
  it('works out a dependant’s age from the date of birth and words each dependant once', () => {
    expect(ageFromDob('2019-04-02', '2026-12-29')).toBe(7);
    expect(ageFromDob('2019-12-30', '2026-12-29')).toBe(6);
    expect(ageFromDob('2019-12-29', '2026-12-29')).toBe(7);
    expect(ageFromDob('2026-12-29', '2026-12-29')).toBe(0);
    expect([ageFromDob('2026-12-30', '2026-12-29'), ageFromDob('', '2026-12-29'), ageFromDob('2019-02-31', '2026-12-29')]).toEqual([null, null, null]);
    expect(dependantLines({ dependants: 2, dependant_ages: [7, 5], dependant_list: [{ name: 'Mia Dummy', dob: '2019-04-02' }, { name: '', dob: '' }] }, '2026-12-29')).toEqual(['Mia Dummy · Born 02/04/2019 · Age 7', 'Age 5']);
    // Ages only (saved before names were asked): no lines, so every view keeps its old "Ages" row.
    expect(dependantLines({ dependants: 2, dependant_ages: [3, 7] }, '2026-12-29')).toBeNull();
    expect(dependantLines({ dependants: 0, dependant_ages: [] }, '2026-12-29')).toBeNull();
  });
  it('totals assets, debts and repayments', () => {
    const totals = positionTotals({ properties: [{ id: 'p', address: 'x', value: 900000, loan: 500000 }], super_balance: 150000, savings: 40000, vehicles: [{ id: 'v', description: 'Car', value: 30000 }], liabilities: [{ id: 'l', type: 'credit_card', lender: 'Bank', balance: 2000, limit: 10000, repayment: 150 }] });
    expect(totals).toEqual({ assets: 1120000, liabilities: 502000, net: 618000, repayments: 150 });
  });
  it('can be submitted once every screen is complete — with no declaration tick and no typed signature', () => {
    expect(firstIncompleteStep(complete, today)).toBeNull();
    expect(firstIncompleteStep({ ...complete, declaration: false, signature_name: '' }, today)).toBeNull();
    // A client still on the earlier version of the page is held to the declaration and typed name it ended with.
    expect(firstIncompleteStep({ ...complete, declaration: false }, today, { signature: true })).toBe(6);
    expect(firstIncompleteStep({ ...complete, signature_name: ' ' }, today, { signature: true })).toBe(6);
    expect(firstIncompleteStep({ ...complete, dob: '' }, today)).toBe(1);
  });
  it('reports not started, in progress and signed', () => {
    expect(applicantStatus({ current_step: 0, revision: 0 })).toBe('not_started');
    expect(applicantStatus({ current_step: 2, revision: 5, consented: true })).toBe('in_progress');
    expect(applicantStatus({ current_step: 6, signed_at: '2026-12-10T00:00:00Z' })).toBe('signed');
  });
});

describe('fact find co-applicants', () => {
  it('asks only the main applicant whether anyone is applying with them', () => {
    expect(firstIncompleteStep(complete, today, { primary: true })).toBe(1);
    expect(firstIncompleteStep({ ...complete, joint: 'none' }, today, { primary: true })).toBeNull();
    expect(firstIncompleteStep(complete, today, { primary: false })).toBeNull();
  });
  it('keeps details entered by a partner awaiting review until that person signs', () => {
    const entered = { current_step: 0, revision: 4, entered_by_applicant_id: 'primary', partner_entered_at: '2026-12-10T00:00:00Z' };
    expect(applicantStatus(entered)).toBe('awaiting_review');
    expect(applicantStatus({ ...entered, consented: true, current_step: 5 })).toBe('awaiting_review');
    expect(applicantStatus({ ...entered, signed_at: '2026-12-11T00:00:00Z' })).toBe('signed');
  });
  it('counts the deal as signed only when every applicant has personally signed', () => {
    const signed = { signed_at: '2026-12-10T00:00:00Z' };
    expect(dealProgress([signed])).toMatchObject({ status: 'signed', label: '' });
    expect(dealProgress([signed, { current_step: 0, revision: 0 }])).toMatchObject({ status: 'in_progress', signed: 1, total: 2, label: '1 of 2 applicants completed' });
    expect(dealProgress([signed, { entered_by_applicant_id: 'p', partner_entered_at: 'x', revision: 3 }]).status).toBe('in_progress');
    expect(dealProgress([signed, signed])).toMatchObject({ status: 'signed', label: '2 of 2 applicants completed' });
    expect(dealProgress([{ revision: 0 }, { revision: 0 }]).status).toBe('not_started');
  });
  it('never lets a partner enter assets, the declaration or a signature for someone else', () => {
    expect(partnerFields({ ...complete, savings: 5000, properties: [], joint: 'enter' })).toEqual({ first_name: 'Sam', last_name: 'Taylor', dob: '1988-04-02', email: 'sam@example.com', phone: '0400 000 000', marital_status: 'married', title: 'mr', gender: 'male', residency: 'citizen', postal_same: 'yes', addresses: complete.addresses, jobs: complete.jobs, dependants: 0, dependant_ages: [] });
  });
  it('adds each applicant’s own items once for the combined position', () => {
    expect(combinedTotals([{ savings: 10000, properties: [{ id: 'p', address: 'x', value: 900000, loan: 400000 }] }, { super_balance: 50000, liabilities: [{ id: 'l', type: 'car_loan', lender: '', balance: 20000, limit: null, repayment: 500 }] }])).toEqual({ assets: 960000, liabilities: 420000, net: 540000, repayments: 500 });
  });
});

describe('telling the client what is missing', () => {
  it('names the consent tick and the full name separately, tick first', async () => {
    const { consentProblems } = await import('../../supabase/functions/_shared/factFindRules');
    expect(consentProblems({})).toEqual([{ field: 'privacy', text: 'Please tick the consent box.' }, { field: 'typed_name', text: 'Please type your full name.' }]);
    expect(consentProblems({ privacy: true, typed_name: ' ' })).toEqual([{ field: 'typed_name', text: 'Please type your full name.' }]);
    expect(consentProblems({ privacy: true, typed_name: 'Sam Taylor' })).toEqual([]);
  });
  it('points each missing answer at the control to highlight', async () => {
    const { stepIssues } = await import('../../supabase/functions/_shared/factFindAnswers');
    expect(stepIssues(1, { ...complete, marital_status: '' }, today)).toEqual([{ field: 'marital_status', text: 'Choose your marital status.' }]);
    expect(stepIssues(2, {}, today)).toEqual([{ field: 'address-current', text: 'Add your current address.' }]);
    expect(stepIssues(6, { ...complete, declaration: false, signature_name: '' }, today)).toEqual([]);
    expect(stepIssues(6, { ...complete, declaration: false, signature_name: '' }, today, { signature: true })).toEqual([{ field: 'declaration', text: 'Please tick the declaration box.' }, { field: 'signature_name', text: 'Please type your full name to sign.' }]);
    expect(stepIssues(6, complete, today)).toEqual([]);
  });
});

describe('loans held against assets', () => {
  const today = '2026-12-11';
  const answers: FactFindAnswers = {
    properties: [{ id: 'p', address: '12 Smith Street, Richmond VIC 3121', value: 900000, has_loan: 'yes', loan: 500000, loan_repayment: 3200, loan_lender: 'CBA' }],
    vehicles: [{ id: 'v', description: '2021 Toyota Hilux', value: 40000, has_loan: 'yes', loan: 15000, loan_repayment: 600, loan_lender: 'Toyota Finance' }],
    savings: 10000,
    liabilities: [{ id: 'l', type: 'credit_card', lender: 'ANZ', balance: 2000, limit: 10000, repayment: 100 }],
  };
  it('shows each asset loan as a liability linked to its asset', () => {
    expect(assetLoans(answers)).toEqual([
      { id: 'property-p', asset: 'property', kind: 'Mortgage', linkedTo: '12 Smith Street, Richmond VIC 3121', lender: 'CBA', balance: 500000, repayment: 3200 },
      { id: 'vehicle-v', asset: 'vehicle', kind: 'Car Loan', linkedTo: '2021 Toyota Hilux', lender: 'Toyota Finance', balance: 15000, repayment: 600 },
    ]);
  });
  it('counts each asset loan exactly once in the net position', () => {
    expect(positionTotals(answers)).toEqual({ assets: 950000, liabilities: 517000, net: 433000, repayments: 3900 });
  });
  it('ignores loan details once the client says there is no loan', () => {
    expect(positionTotals({ vehicles: [{ id: 'v', description: 'Car', value: 30000, has_loan: 'no', loan: 15000, loan_repayment: 600 }] })).toEqual({ assets: 30000, liabilities: 0, net: 30000, repayments: 0 });
  });
  it('asks whether each property has a loan, and never asks a loan question about a vehicle', () => {
    expect(stepIssues(5, { ...D, properties: [{ id: 'p', address: '12 Smith Street', value: 900000, loan: null }], vehicles: [{ id: 'v', description: 'Car', value: 30000, has_loan: 'yes' }] }, today))
      .toEqual([{ field: 'property-has-loan-p', text: 'Tell us whether there’s a loan on property 1.' }]);
    expect(stepIssues(5, { ...D, ...answers, vehicles: [{ id: 'v', description: 'Car', value: 30000, has_loan: 'no' }] }, today)).toEqual([]);
  });
  it('keeps counting a property loan saved before the question existed', () => {
    expect(positionTotals({ properties: [{ id: 'p', address: 'x', value: 900000, loan: 500000 }] }).liabilities).toBe(500000);
    expect(stepIssues(5, { ...D, properties: [{ id: 'p', address: '12 Smith Street', value: 900000, loan: 500000 }] }, today)).toEqual([]);
  });
});

describe('self-employed accountant details', () => {
  const today = '2026-12-11';
  const job = { id: 'current', type: 'self_employed', employer: 'Smith Building', role: '', abn: '12345678901', years_trading: 5, from: '2015-01', to: '', base_income: 120000, other_income: null, employer_address: '1 Test Street, Carlton VIC 3053', employer_phone: '03 9000 0000', structure: 'sole_trader', bas_registered: 'no' };
  it('asks for the accounting firm', () => {
    expect(stepIssues(3, { jobs: [job] }, today)).toEqual([{ field: 'accountant-firm-current', text: 'Enter your accounting firm’s name (type “None” if you don’t use one).' }]);
  });
  it('accepts the firm alone — the contact person and their details are optional', () => {
    expect(stepIssues(3, { jobs: [{ ...job, accountant_firm: 'Ledger & Co' }] }, today)).toEqual([]);
    expect(stepIssues(3, { jobs: [{ ...job, accountant_firm: 'Ledger & Co', accountant_contact: 'Priya Shah', accountant_details: '0400 111 222' }] }, today)).toEqual([]);
  });
  it('does not ask employees for an accountant', () => {
    expect(stepIssues(3, { jobs: [{ ...job, type: 'full_time', role: 'Builder' }] }, today)).toEqual([]);
  });
});

describe('assets and liabilities by type', () => {
  const today = '2026-12-11';
  const answers: FactFindAnswers = {
    properties: [{ id: 'p', address: '12 Smith Street', value: 900000, has_loan: 'yes', loan: 500000, loan_repayment: 3200, loan_lender: 'CBA' }],
    vehicles: [{ id: 'v', description: '2021 Hilux', value: 40000, has_loan: 'yes', loan: 15000, loan_repayment: 600, loan_lender: 'Toyota Finance' }],
    accounts: [{ id: 'a1', institution: 'CBA', balance: 10000 }, { id: 'a2', institution: 'ING', balance: 5000 }],
    shares: [{ id: 's', description: 'CommSec', value: 20000 }], home_contents: 50000, asset_types: ['contents'],
    liabilities: [{ id: 'c', type: 'credit_card', lender: 'ANZ', balance: 2000, limit: 10000, repayment: null }],
  };
  it('adds every asset type and counts the mortgage, car loan and card once each', () => {
    expect(positionTotals(answers)).toEqual({ assets: 1025000, liabilities: 517000, net: 508000, repayments: 3800 });
    expect(assetLoans(answers).map(l => l.kind)).toEqual(['Mortgage', 'Car Loan']);
  });
  it('offers the liability types in the brokerage’s groups and order', () => {
    expect(LIABILITY_GROUPS.map(group => [group[0], group[1].map(type => type[1])])).toEqual([
      ['Government / Tax', ['ATO Centrelink Debt', 'Outstanding Tax']],
      ['Card', ['Charge Card', 'Credit Card', 'Store Card']],
      ['Other', ['Commercial bill', 'Contingent Liability', 'Court Ruled Child Maintenance', 'Court Ruled Other Debt', 'Hire Purchase', 'Lease', 'Line of Credit', 'Loan as Guarantor', 'Other', 'Loan', 'Overdraft', 'Mortgage', 'Buy Now Pay Later']],
      ['Student', ['Student Loan']], ['Maintenance', ['Maintenance']], ['Personal Loan', ['Personal Loan']], ['Car Loan', ['Car Loan']],
    ]);
  });
  it('asks cards for a limit, loans for a balance and maintenance for an amount', () => {
    expect([liabilityKind('store_card'), liabilityKind('personal_loan'), liabilityKind('maintenance')]).toEqual(['card', 'loan', 'payment']);
    const blank = (id: string, type: string) => ({ id, type, lender: '', balance: null, limit: null, repayment: null });
    expect(stepIssues(5, { ...D, liabilities: [blank('1', 'credit_card'), blank('2', 'personal_loan'), blank('3', 'maintenance')] }, today)).toEqual([
      { field: 'debt-limit-1', text: 'Enter the card limit for your Credit Card, or remove it.' },
      { field: 'debt-balance-2', text: 'Enter the balance owing for your Personal Loan, or remove it.' },
      { field: 'debt-repayment-3', text: 'Enter the monthly amount for Maintenance, or remove it.' },
    ]);
    expect(stepIssues(5, { ...D, ...answers }, today)).toEqual([]);
  });
  it('needs a value for each selected asset', () => {
    expect(stepIssues(5, { ...D, accounts: [{ id: 'a', institution: '', balance: null }], asset_types: ['super', 'contents'], shares: [{ id: 's', description: '', value: null }] }, today).map(issue => issue.field))
      .toEqual(['account-balance-a', 'super-fund', 'super-balance', 'share-value-s', 'home-contents']);
  });
  it('reads a savings total saved before accounts existed as one account, and never counts both', () => {
    expect(bankAccounts({ savings: 40000 })).toEqual([{ id: 'savings', institution: '', balance: 40000 }]);
    expect(positionTotals({ savings: 40000, accounts: [{ id: 'a', institution: 'CBA', balance: 10000 }] }).assets).toBe(10000);
  });
});

describe('business set-up questions', () => {
  const today = '2026-12-11';
  const base = { id: 'current', employer: 'Smith Building', role: 'Builder', abn: '12345678901', years_trading: 5, from: '2015-01', to: '', base_income: 120000, other_income: null, employer_address: '1 Test Street, Carlton VIC 3053', employer_phone: '03 9000 0000', accountant_firm: 'Ledger & Co' };
  const asked = [{ field: 'structure-current', text: 'Choose how the business is set up.' }, { field: 'bas-current', text: 'Tell us whether the business is registered for GST.' }];
  it('asks a self-employed applicant how the business is set up and whether it is registered for GST', () => {
    expect(stepIssues(3, { jobs: [{ ...base, type: 'self_employed' }] }, today)).toEqual(asked);
    expect(stepIssues(3, { jobs: [{ ...base, type: 'self_employed', structure: 'company_trust', bas_registered: 'yes' }] }, today)).toEqual([]);
  });
  it('asks an employee the same only when they also run a business', () => {
    expect(stepIssues(3, { jobs: [{ ...base, type: 'full_time' }] }, today)).toEqual([]);
    expect(stepIssues(3, { jobs: [{ ...base, type: 'full_time', also_other: 'yes' }] }, today)).toEqual(asked);
  });
  it('requires the employer address and phone on every job worked, naming what is missing', () => {
    const job = { id: 'current', type: 'full_time', employer: 'Acme', role: 'Analyst', abn: '', years_trading: null, from: '2020-01', to: '', base_income: 90000, other_income: null, also_other: 'no' };
    const given = { employer_address: '1 Test Street, Carlton VIC 3053', employer_phone: '03 9000 0000' };
    expect(stepIssues(3, { jobs: [job] }, '2026-12-11')).toEqual([{ field: 'employer-address-current', text: 'Enter the employer address for your current employment.' }, { field: 'employer-phone-current', text: 'Enter the employer phone number for your current employment.' }]);
    expect(stepProblems(3, { jobs: [{ ...job, ...given, employer_phone: '12' }] }, '2026-12-11')).toEqual(['Enter the employer phone number for your current employment.']);
    expect(stepProblems(3, { jobs: [{ ...job, ...given }] }, '2026-12-11')).toEqual([]);
    const previous = { ...job, id: 'p1', from: '2020-01', to: '2024-01' };
    expect(stepProblems(3, { jobs: [{ ...job, ...given, from: '2024-01' }, previous] }, '2026-12-11')).toEqual(['Enter the employer address for previous employment 1.', 'Enter the employer phone number for previous employment 1.']);
    expect(stepProblems(3, { jobs: [{ ...job, ...given, type: 'self_employed', abn: '12345678901', years_trading: 5, accountant_firm: 'None', structure: 'sole_trader', bas_registered: 'no', employer_address: '' }] }, '2026-12-11')).toEqual(['Enter the business address for your current employment.']);
    expect(stepProblems(3, { jobs: [{ ...job, type: 'not_working' }] }, '2026-12-11')).toEqual([]);
  });
});

describe('personal link token shape', () => {
  it('accepts a full link and one that lost up to four trailing characters, and nothing else', async () => {
    const { LINK_TOKEN } = await import('../../supabase/functions/_shared/factFindAnswers');
    const full = 'ab'.repeat(32);
    expect(LINK_TOKEN.test(full)).toBe(true);
    expect(LINK_TOKEN.test(full.slice(0, 60))).toBe(true);
    expect(LINK_TOKEN.test(full.slice(0, 59))).toBe(false);
    expect(LINK_TOKEN.test(full + 'a')).toBe(false);
    expect(LINK_TOKEN.test(full.slice(0, 63) + 'G')).toBe(false);
    expect(LINK_TOKEN.test('preview')).toBe(false);
  });
});

describe('four mandatory position categories (29 Dec 2026)', () => {
  const money = (value?: number | null) => `$${(value ?? 0).toLocaleString('en-AU')}`;
  const { position_declared: _none, ...unanswered } = complete;
  const items: FactFindAnswers = { asset_types: ['super'], super_balance: 150000, super_fund: 'AustralianSuper', insurances: [{ id: 'i', insurer: 'NRMA', insured: 600000, premium: 1800 }], accounts: [{ id: 'a', institution: 'CBA everyday', balance: 4000, wages: true }], vehicles: [{ id: 'v', description: '2019 Mazda 3', value: 18000, has_loan: 'no' }] };
  it('blocks the position step and the submission until each of the four is answered, naming each missing category', () => {
    expect(stepIssues(5, {}, today)).toEqual([
      { field: 'required-super', text: 'Superannuation: add your super, or tick “I don’t have superannuation”.' },
      { field: 'required-insurance', text: 'Home & contents insurance: add your policy, or tick “I don’t have home & contents insurance”.' },
      { field: 'required-wages', text: 'Wages account: add the account your wages are paid into, or tick “My wages are not paid into an account”.' },
      { field: 'required-vehicle', text: 'Vehicle: add your vehicle, or tick “I don’t have a vehicle”.' },
    ]);
    expect(firstIncompleteStep(unanswered, today)).toBe(5);
    // One left out is enough to block, and only that one is named.
    expect(stepProblems(5, { position_declared: { super: 'none', insurance: 'none', vehicle: 'none' } }, today)).toEqual(['Wages account: add the account your wages are paid into, or tick “My wages are not paid into an account”.']);
  });
  it('names the applicant when there are co-applicants', () => {
    expect(stepProblems(5, { position_declared: { super: 'none', insurance: 'none', wages: 'none' } }, today, { name: 'Rosa' })).toEqual(['Vehicle (Rosa): add your vehicle, or tick “I don’t have a vehicle”.']);
  });
  it('is satisfied by an item in each category, by a declaration in each, or by a mix', () => {
    expect(stepIssues(5, items, today)).toEqual([]);
    expect(stepIssues(5, { position_declared: { super: 'none', insurance: 'none', wages: 'none', vehicle: 'none' } }, today)).toEqual([]);
    expect(stepIssues(5, { ...items, insurances: [], vehicles: [], position_declared: { insurance: 'none', vehicle: 'none' } }, today)).toEqual([]);
    expect(firstIncompleteStep({ ...unanswered, ...items }, today)).toBeNull();
  });
  it('a bank account only counts as the wages account when it is marked as one', () => {
    expect(requiredAnswer('wages', { accounts: [{ id: 'a', institution: 'CBA', balance: 1 }] })).toBeNull();
    expect(requiredAnswer('wages', { accounts: [{ id: 'a', institution: 'CBA', balance: 1, wages: true }] })).toBe('item');
    expect(positionTotals(items).assets).toBe(150000 + 4000 + 18000); // insurance is never an asset; the wages account is counted once
  });
  it('an item supersedes a declaration, and removing the last item asks again', () => {
    const both = { ...items, position_declared: { vehicle: 'none', super: 'none' } } as FactFindAnswers;
    expect(requiredAnswer('vehicle', both)).toBe('item');
    expect(keptDeclarations(both)).toEqual({});
    expect(keptDeclarations({ position_declared: { vehicle: 'none', insurance: 'shared' } })).toEqual({ vehicle: 'none', insurance: 'shared' });
    expect(stepProblems(5, { ...items, vehicles: [], position_declared: keptDeclarations(both) }, today)).toEqual(['Vehicle: add your vehicle, or tick “I don’t have a vehicle”.']);
  });
  it('requires an estimated value on a new policy, keeps older policies valid, and never accepts "shared" for super', () => {
    expect(stepIssues(5, { ...items, insurances: [{ id: 'i', insured: null }] }, today)).toEqual([{ field: 'insurance-insured-i', text: 'Enter the estimated value for home & contents insurance 1, or remove it.' }]);
    expect(stepIssues(5, { ...items, insurances: [{ id: 'old', insurer: 'NRMA', insured: null, premium: 1800 }] }, today)).toEqual([]);
    expect(requiredAnswer('super', { position_declared: { super: 'shared' as never } })).toBeNull();
    expect(requiredAnswer('vehicle', { position_declared: { vehicle: 'shared' } })).toBe('shared');
  });
  it('shows only Estimated value for new and older insurance answers, without insurer or premium', () => {
    const lines = requiredLines(items, money);
    expect(lines.find(line => line.key === 'insurance')?.text).toBe('Estimated value $600,000');
    expect(lines.find(line => line.key === 'insurance')?.text).not.toContain('NRMA');
    expect(lines.find(line => line.key === 'insurance')?.text).not.toContain('1,800');
    expect(requiredLines({ ...items, insurances: [{ id: 'old', insurer: 'NRMA', insured: null, premium: 1800 }] }, money).find(line => line.key === 'insurance')?.text).toBe('Added');
  });
  it('keeps each of the four to its basic fields: fund name and balance, bank and balance, make and model with value and optional amount owing', () => {
    // Superannuation: fund name + balance.
    expect(stepIssues(5, { ...items, super_fund: '' }, today)).toEqual([{ field: 'super-fund', text: 'Enter your super fund’s name (type “Not sure” if you don’t know it).' }]);
    // Wages account: bank or institution + balance.
    expect(stepIssues(5, { ...items, accounts: [{ id: 'a', institution: '', balance: 4000, wages: true }] }, today)).toEqual([{ field: 'account-institution-a', text: 'Enter the bank or institution for your wages account (bank account 1).' }]);
    expect(stepIssues(5, { ...items, accounts: [{ id: 'a', institution: 'CBA', balance: 4000, wages: true }, { id: 'b', institution: '', balance: 10 }] }, today)).toEqual([]);
    // Vehicle: one description + estimated value; amount owing is optional, and blank or zero is no loan and no liability.
    const car = { id: 'v', description: 'Toyota Hilux', value: 40000 };
    expect(stepIssues(5, { ...items, vehicles: [car] }, today)).toEqual([]);
    expect(stepIssues(5, { ...items, vehicles: [{ ...car, description: '' }] }, today)).toEqual([{ field: 'vehicle-description-v', text: 'Enter the make and model and estimated value for vehicle 1, or remove it.' }]);
    expect(positionTotals({ vehicles: [car] })).toMatchObject({ assets: 40000, liabilities: 0 });
    expect(positionTotals({ vehicles: [{ ...car, loan: 0, has_loan: 'yes' }] })).toMatchObject({ assets: 40000, liabilities: 0 });
    expect(assetLoans({ vehicles: [{ ...car, loan: null, has_loan: 'yes' }] })).toEqual([]);
    // An amount owing is one liability, linked to the vehicle and counted once.
    const owing = { vehicles: [{ ...car, loan: 15000, has_loan: 'yes' }] };
    expect(assetLoans(owing)).toEqual([{ id: 'vehicle-v', asset: 'vehicle', kind: 'Car Loan', linkedTo: 'Toyota Hilux', lender: '', balance: 15000, repayment: null }]);
    expect(positionTotals(owing)).toEqual({ assets: 40000, liabilities: 15000, net: 25000, repayments: 0 });
    expect(requiredLines({ ...items, ...owing }, money).find(line => line.key === 'vehicle')?.text).toBe('Toyota Hilux · Estimated value $40,000 · Owing $15,000');
    // A vehicle saved the older way keeps its year in the description and its loan in the totals.
    const old = { vehicles: [{ id: 'o', description: '2021 Toyota Hilux', value: 40000, has_loan: 'yes', loan: 15000, loan_repayment: 600, loan_lender: 'Toyota Finance' }] };
    expect(stepIssues(5, { ...items, ...old }, today)).toEqual([]);
    expect(requiredLines({ ...items, ...old }, money).find(line => line.key === 'vehicle')?.text).toBe('2021 Toyota Hilux · Estimated value $40,000 · Owing $15,000');
    expect(positionTotals(old)).toEqual({ assets: 40000, liabilities: 15000, net: 25000, repayments: 600 });
  });
  it('asks title, gender, residency and postal address, and only of pages that can answer them (29 Dec 2026)', () => {
    const { title: _t, gender: _g, residency: _r, postal_same: _p, ...before } = complete;
    expect(stepIssues(1, before, today).map(issue => issue.field)).toEqual(['title', 'gender', 'residency']);
    expect(stepIssues(2, before, today)).toEqual([{ field: 'postal_same', text: 'Tell us whether your postal address is the same as your current address.' }]);
    expect(stepIssues(2, { ...complete, postal_same: 'no' }, today)).toEqual([{ field: 'postal_address', text: 'Enter your postal address.' }]);
    expect(stepIssues(2, { ...complete, postal_same: 'no', postal_address: 'PO Box 12, Parramatta NSW 2150' }, today)).toEqual([]);
    expect(stepIssues(1, { ...complete, middle_name: '' }, today)).toEqual([]); // a middle name is optional
    // A page loaded before these were asked cannot answer them, so the server does not hold it to them.
    expect(firstIncompleteStep({ ...before, asset_types: ['super'], super_balance: 1, position_declared: { insurance: 'none', wages: 'none', vehicle: 'none' } }, today, { skipBasic: true })).toBeNull();
    expect(firstIncompleteStep(before, today, { skipRequired: true })).toBeNull();
  });
  it('one applicant’s answers never satisfy another’s: each is checked on their own answers only', () => {
    const main = items; const partner: FactFindAnswers = {};
    expect(stepIssues(5, main, today)).toEqual([]);
    expect(stepIssues(5, partner, today, { name: 'Rosa' }).map(issue => issue.field)).toEqual(['required-super', 'required-insurance', 'required-wages', 'required-vehicle']);
  });
  it('shows staff a declaration as an explicit answer, and leaves a fact find completed before the rule exactly as it was', () => {
    expect(requiredLines({ ...items, insurances: [], vehicles: [], position_declared: { insurance: 'none', vehicle: 'shared' } }, money)).toEqual([
      { key: 'super', label: 'Superannuation', declared: false, text: 'AustralianSuper · $150,000' },
      { key: 'insurance', label: 'Home & contents insurance', declared: true, text: 'Client declared they don’t have one' },
      { key: 'wages', label: 'Wages account', declared: false, text: 'CBA everyday · $4,000' },
      { key: 'vehicle', label: 'Vehicle', declared: true, text: 'Client declared it is shared with their co-applicant, who listed it' },
    ]);
    expect(requiredLines({ position_declared: { wages: 'none' } }, money)[0].text).toBe('Client declared their wages are not paid into an account');
    // Completed before 29 Dec 2026: none of the four answered. Nothing is listed as missing and the status is unchanged.
    const old: FactFindAnswers = { ...unanswered, properties: [{ id: 'p', address: '12 Smith Street', value: 900000, loan: 500000 }] };
    expect(requiredLines(old, money)).toEqual([]);
    expect(applicantStatus({ signed_at: '2026-12-20T00:00:00Z', current_step: 6 })).toBe('signed');
    expect(dealProgress([{ signed_at: '2026-12-20T00:00:00Z' }]).status).toBe('signed');
    // A page loaded before the rule existed (it cannot ask the four) is still accepted by the server.
    expect(firstIncompleteStep(old, today, { skipRequired: true })).toBeNull();
  });
});
