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
    expect(rows('Liabilities')).toEqual({ 'Property loan': 'CBA · Linked to 12 Smith Street · Balance $500,000 · $3,200 a month' });
    expect(rows('Position')).toMatchObject({ 'Total assets': '$910,000', 'Total liabilities': '$500,000', 'Net position': '$410,000' });
  });
  it('includes the accountant, the consent record and the signature', () => {
    expect(rows('Employment and income').Accountant).toBe('Ledger & Co · Priya Shah');
    expect(rows('Consent')['Consent given by']).toBe('Alex Smith');
    expect(rows('Declaration and signature')).toMatchObject({ 'Signed name': 'Alex Smith', Declaration: 'I declare this is true.', Signed: '11 Dec 2026, 10:30 am (Sydney time)' });
  });
});
