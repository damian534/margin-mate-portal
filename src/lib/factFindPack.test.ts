// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { factFindPack } from '../../supabase/functions/_shared/factFindPack';

describe('signed answer pack', () => {
  const pack = factFindPack({
    first_name: 'Alex', last_name: 'Smith', dob: '1985-04-12',
    jobs: [{ id: 'j', type: 'self_employed', employer: 'Smith Building', role: '', abn: '51824753556', years_trading: 5, from: '2015-01', to: '', base_income: 120000, other_income: null, accountant_firm: 'Ledger & Co', accountant_contact: 'Priya Shah' }],
    properties: [{ id: 'p', address: '12 Smith Street', value: 900000, has_loan: 'yes', loan: 500000, loan_repayment: 3200, loan_lender: 'CBA' }],
    savings: 10000,
  }, { consent: { typed_name: 'Alex Smith', accepted_at: '2026-12-10T23:00:00Z', privacy_version: 'v2', privacy_text: 'I consent.' }, signature: { name: 'Alex Smith', at: '2026-12-10T23:30:00Z', declaration: 'I declare this is true.' } });
  const rows = (title: string) => Object.fromEntries(pack.find(s => s.title === title)!.rows);
  it('lists the linked loan once, under liabilities, with the right net position', () => {
    expect(rows('Liabilities')).toEqual({ Mortgage: 'CBA · Linked to 12 Smith Street · Balance $500,000 · $3,200 a month' });
    expect(rows('Position')).toMatchObject({ 'Total assets': '$910,000', 'Total liabilities': '$500,000', 'Net position': '$410,000' });
  });
  it('includes the accountant, the consent record and the signature', () => {
    expect(rows('Employment and income').Accountant).toBe('Ledger & Co · Priya Shah');
    expect(rows('Consent')['Consent given by']).toBe('Alex Smith');
    expect(rows('Declaration and signature')).toMatchObject({ 'Signed name': 'Alex Smith', Declaration: 'I declare this is true.', Signed: '11 Dec 2026, 10:30 am (Sydney time)' });
  });
  it('leaves out super when none was entered and writes a negative net position as -$', () => {
    const small = factFindPack({ accounts: [{ id: 'a', institution: 'Test', balance: 5000 }], liabilities: [{ id: 'l', type: 'personal_loan', lender: 'Test', balance: 8000, limit: null, repayment: 300 }] }, { consent: null, signature: { name: 'T', at: '2026-12-10T23:30:00Z', declaration: '' } });
    const all = Object.fromEntries(small.flatMap(section => section.rows));
    expect('Super' in all).toBe(false);
    expect(all['Net position']).toBe('-$3,000');
  });
  it('shows the optional employer address and phone only when they were given', () => {
    const job = { id: 'j', type: 'full_time', employer: 'Acme', role: 'Analyst', abn: '', years_trading: null, from: '2020-01', to: '', base_income: 90000, other_income: null };
    const options = { consent: null, signature: { name: 'T', at: '2026-12-10T23:30:00Z', declaration: '' } };
    const employment = (extra: object) => Object.fromEntries(factFindPack({ jobs: [{ ...job, ...extra }] }, options).find(s => s.title === 'Employment and income')!.rows);
    expect(employment({ employer_address: '1 Test Street, Carlton VIC 3053', employer_phone: '03 9000 0000' })).toMatchObject({ 'Employer address': '1 Test Street, Carlton VIC 3053', 'Employer phone': '03 9000 0000' });
    const blank = employment({ employer_address: ' ' });
    expect('Employer address' in blank || 'Employer phone' in blank).toBe(false);
  });
  it('uses Estimated value for an older insurance answer and leaves insurer and premium out of the PDF pack', () => {
    const options = { consent: null, signature: { name: null, at: '2026-12-29T01:00:00Z' } };
    const sections = factFindPack({ insurances: [{ id: 'old', insurer: 'NRMA', insured: 600000, premium: 1800 }], position_declared: { super: 'none', wages: 'none', vehicle: 'none' } }, options);
    const rows = Object.fromEntries(sections.find(s => s.title === 'Superannuation, insurance, wages account and vehicle')!.rows);
    expect(rows['Home & contents insurance']).toBe('Estimated value $600,000');
    const wording = JSON.stringify(sections);
    expect(wording).not.toContain('NRMA');
    expect(wording).not.toContain('1,800');
    expect(wording).not.toContain('Amount insured');
    expect(wording).not.toContain('Yearly premium');
  });
  it('spells out a declared mandatory category and adds no such section to a fact find completed before the rule', () => {
    const options = { consent: null, signature: { name: null, at: '2026-12-29T01:00:00Z' } };
    const sections = factFindPack({ asset_types: ['super'], super_balance: 80000, super_fund: 'Hostplus', accounts: [{ id: 'a', institution: 'ANZ', balance: 2000, wages: true }], position_declared: { insurance: 'none', vehicle: 'none' } }, options);
    expect(Object.fromEntries(sections.find(s => s.title === 'Superannuation, insurance, wages account and vehicle')!.rows)).toEqual({
      Superannuation: 'Hostplus · $80,000', 'Home & contents insurance': 'Client declared they don’t have one', 'Wages account': 'ANZ · $2,000', Vehicle: 'Client declared they don’t have one',
    });
    expect(Object.fromEntries(sections.find(s => s.title === 'Assets')!.rows)).toMatchObject({ Super: 'Hostplus · $80,000', 'Bank account 1': 'ANZ · $2,000 · Wages paid into this account' });
    expect(factFindPack({ savings: 10000 }, options).some(s => s.title.startsWith('Superannuation, insurance'))).toBe(false);
  });
  it('lists each dependant with name, date of birth and age at submission, and keeps the Ages row for answers saved with ages only', () => {
    const options = { consent: null, signature: { name: null, at: '2026-12-29T01:00:00Z' } };
    const rowsOf = (answers: Parameters<typeof factFindPack>[0]) => factFindPack(answers, options).find(s => s.title === 'Dependants')!.rows;
    expect(rowsOf({ dependants: 2, dependant_ages: [7, 3], dependant_list: [{ name: 'Mia Dummy', dob: '2019-04-02' }, { name: 'Leo Dummy', dob: '2023-11-20' }] }))
      .toEqual([['Number of dependants', '2'], ['Dependant 1', 'Mia Dummy · Born 02/04/2019 · Age 7'], ['Dependant 2', 'Leo Dummy · Born 20/11/2023 · Age 3']]);
    expect(rowsOf({ dependants: 2, dependant_ages: [4, 9] })).toEqual([['Number of dependants', '2'], ['Ages', '4, 9']]);
    expect(rowsOf({ dependants: 0, dependant_ages: [] })).toEqual([['Number of dependants', '0']]);
  });
  it('writes a vehicle as make and model, estimated value and amount owing, and the new About answers only when given', () => {
    const options = { consent: null, signature: { name: null, at: '2026-12-29T01:00:00Z' } };
    const sections = factFindPack({ title: 'ms', first_name: 'Dana', middle_name: 'Lee', last_name: 'Example', gender: 'female', residency: 'permanent', postal_same: 'no', postal_address: 'PO Box 12, Parramatta NSW 2150',
      addresses: [{ id: 'a', address: '1 King Street, Sydney NSW', living: 'rent', from: '2023-12', to: '' }], vehicles: [{ id: 'v', description: 'Toyota Hilux', value: 40000, loan: 15000, has_loan: 'yes' }, { id: 'w', description: 'Mazda 3', value: 18000 }] }, options);
    const rows = (title: string) => Object.fromEntries(sections.find(s => s.title === title)!.rows);
    expect(rows('About')).toMatchObject({ Title: 'Ms', 'Full name': 'Dana Example', 'Middle name': 'Lee', Gender: 'Female', 'Residency status': 'Permanent resident' });
    expect(rows('Address history')['Postal address']).toBe('PO Box 12, Parramatta NSW 2150');
    expect(rows('Assets')).toMatchObject({ 'Vehicle 1': 'Toyota Hilux · Estimated value $40,000 · Owing $15,000', 'Vehicle 2': 'Mazda 3 · Estimated value $18,000 · No loan' });
    expect(rows('Liabilities')).toEqual({ 'Car Loan': 'Linked to Toyota Hilux · Balance $15,000' });
    expect(rows('Superannuation, insurance, wages account and vehicle').Vehicle).toBe('Toyota Hilux · Estimated value $40,000 · Owing $15,000; Mazda 3 · Estimated value $18,000');
    // Completed before these were asked: no Title, Gender, Residency or Postal address rows appear.
    const old = JSON.stringify(factFindPack({ first_name: 'Sam', last_name: 'Taylor', addresses: [{ id: 'a', address: '1 King Street', living: 'rent', from: '2023-12', to: '' }] }, options));
    for (const word of ['Title', 'Gender', 'Residency', 'Postal address', 'Middle name']) expect(old).not.toContain(word);
  });
});
