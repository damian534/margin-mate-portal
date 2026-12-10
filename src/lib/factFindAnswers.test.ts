// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { applicantStatus, combinedTotals, dealProgress, partnerFields, firstIncompleteStep, historyCoverage, positionTotals, stepProblems, type FactFindAnswers } from '../../supabase/functions/_shared/factFindAnswers';

const today = '2026-12-10';
const complete: FactFindAnswers = {
  first_name: 'Sam', last_name: 'Taylor', dob: '1988-04-02', email: 'sam@example.com', phone: '0400 000 000', marital_status: 'married',
  addresses: [{ id: 'a', address: '1 King Street, Sydney NSW', living: 'rent', from: '2023-12', to: '' }],
  jobs: [{ id: 'j', type: 'full_time', employer: 'Acme', role: 'Analyst', abn: '', years_trading: null, from: '2020-01', to: '', base_income: 120000, other_income: null }],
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
    const selfEmployed = { ...complete, jobs: [{ ...complete.jobs![0], type: 'self_employed', employer: 'Taylor Co', abn: '123', years_trading: null }] };
    expect(stepProblems(3, selfEmployed, today)).toEqual(['Enter the 11-digit ABN for your current employment.', 'Enter the years trading for your current employment.']);
    selfEmployed.jobs[0] = { ...selfEmployed.jobs[0], abn: '51 824 753 556', years_trading: 4 };
    expect(stepProblems(3, selfEmployed, today)).toEqual([]);
  });
  it('requires an age for every dependant', () => {
    expect(stepProblems(4, { dependants: 2, dependant_ages: [3, null] }, today)).toHaveLength(1);
    expect(stepProblems(4, { dependants: 2, dependant_ages: [3, 7] }, today)).toEqual([]);
    expect(stepProblems(4, {}, today)).toHaveLength(1);
  });
  it('totals assets, debts and repayments', () => {
    const totals = positionTotals({ properties: [{ id: 'p', address: 'x', value: 900000, loan: 500000 }], super_balance: 150000, savings: 40000, vehicles: [{ id: 'v', description: 'Car', value: 30000 }], liabilities: [{ id: 'l', type: 'credit_card', lender: 'Bank', balance: 2000, limit: 10000, repayment: 150 }] });
    expect(totals).toEqual({ assets: 1120000, liabilities: 502000, net: 618000, repayments: 150 });
  });
  it('only allows signing once every screen is complete and the declaration is accepted', () => {
    expect(firstIncompleteStep(complete, today)).toBeNull();
    expect(firstIncompleteStep({ ...complete, declaration: false }, today)).toBe(6);
    expect(firstIncompleteStep({ ...complete, signature_name: ' ' }, today)).toBe(6);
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
    expect(dealProgress([signed, { current_step: 0, revision: 0 }])).toMatchObject({ status: 'in_progress', signed: 1, total: 2, label: '1 of 2 applicants signed' });
    expect(dealProgress([signed, { entered_by_applicant_id: 'p', partner_entered_at: 'x', revision: 3 }]).status).toBe('in_progress');
    expect(dealProgress([signed, signed])).toMatchObject({ status: 'signed', label: '2 of 2 applicants signed' });
    expect(dealProgress([{ revision: 0 }, { revision: 0 }]).status).toBe('not_started');
  });
  it('never lets a partner enter assets, the declaration or a signature for someone else', () => {
    expect(partnerFields({ ...complete, savings: 5000, properties: [], joint: 'enter' })).toEqual({ first_name: 'Sam', last_name: 'Taylor', dob: '1988-04-02', email: 'sam@example.com', phone: '0400 000 000', marital_status: 'married', addresses: complete.addresses, jobs: complete.jobs, dependants: 0, dependant_ages: [] });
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
    expect(stepIssues(6, { ...complete, declaration: false, signature_name: '' }, today)).toEqual([{ field: 'declaration', text: 'Please tick the declaration box.' }, { field: 'signature_name', text: 'Please type your full name to sign.' }]);
    expect(stepIssues(6, complete, today)).toEqual([]);
  });
});
