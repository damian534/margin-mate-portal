// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { documentChecklist, documentProgress, groupedChecklist, itemState, supersededId } from '../../supabase/functions/_shared/factFindDocuments';

const keys = (purpose: string | null, idType: string | null, answers = {}) => documentChecklist(purpose, idType, answers)?.map(i => i.key);
const payg = { jobs: [{ type: 'full_time' }], addresses: [{ living: 'board' }], properties: [] };

const ID = ['passport', 'medicare']; const PAYG = ['payslip_recent', 'payslip_previous', 'income_statement']; const BANK = ['bank_statements', 'bank_savings'];
const self = (extra = {}) => ({ ...payg, jobs: [{ type: 'self_employed', structure: 'sole_trader', bas_registered: 'no', ...extra }] });
describe('fact find document checklist', () => {
  it('has no checklist until the client says what they are looking to do', () => {
    expect(documentChecklist(null, 'licence', payg)).toBeNull();
  });
  it('PAYG: ID with Medicare, two payslips, the 2025 income statement, everyday and savings statements', () => {
    expect(keys('other', 'passport', payg)).toEqual([...ID, ...PAYG, ...BANK]);
    expect(documentChecklist('other', 'passport', payg)!.find(i => i.key === 'income_statement')!.name).toBe('2025 income statement');
  });
  it('asks for licence front and back, then Medicare, when the client chooses a licence', () => {
    expect(keys('building', 'licence', payg)?.slice(0, 3)).toEqual(['licence_front', 'licence_back', 'medicare']);
  });
  it('sole trader: tax returns and Notices of Assessment for 2 years, no payslips', () => {
    expect(keys('other', 'passport', self())).toEqual([...ID, ...BANK, 'tax_returns', 'noa']);
  });
  it('company or trust: individual and company tax returns with Notices of Assessment as two items', () => {
    const list = documentChecklist('other', 'passport', self({ structure: 'company_trust' }))!;
    expect(list.map(i => i.key)).toEqual([...ID, ...BANK, 'tax_returns', 'company_tax_returns']);
    expect(list.slice(-2).map(i => i.name)).toEqual(['Individual tax returns and Notices of Assessment — last 2 years', 'Company / trust tax returns and Notices of Assessment — last 2 years']);
  });
  it('BAS-registered: 6 months of BAS and business bank statements on top of tax returns, both required', () => {
    const list = documentChecklist('refinancing', 'passport', self({ bas_registered: 'yes' }))!;
    expect(list.map(i => i.key)).toEqual([...ID, ...BANK, 'tax_returns', 'noa', 'bas', 'business_bank', 'loan_statements']);
    expect(list.filter(i => i.optional)).toEqual([]);
    expect(list.find(i => i.key === 'bas')!.name).toBe('BAS statements — last 6 months');
  });
  it('mixed PAYG and self-employed: both sets, with ID and bank statements asked once', () => {
    const business = [...ID, ...PAYG, ...BANK, 'tax_returns', 'noa'];
    expect(keys('other', 'passport', self({ also_other: 'yes' }))).toEqual(business);
    expect(keys('other', 'passport', { ...payg, jobs: [{ type: 'full_time', also_other: 'yes', structure: 'sole_trader', bas_registered: 'no' }] })).toEqual(business);
    const all = keys('other', 'licence', self({ also_other: 'yes', structure: 'company_trust', bas_registered: 'yes' }))!;
    expect(new Set(all).size).toBe(all.length);
  });
  it('answers signed before the business questions existed keep BAS as optional and never missing', () => {
    const list = documentChecklist('other', 'passport', { jobs: [{ type: 'self_employed' }] })!; const file = [{ id: 'f' }];
    expect(list.map(i => i.key)).toEqual([...ID, ...BANK, 'tax_returns', 'noa', 'bas']);
    const done = documentProgress(list, [...ID, ...BANK, 'tax_returns', 'noa'].map(item => ({ item, files: file })));
    expect([done.complete, done.total, done.missing]).toEqual([6, 6, []]);
  });
  it('adds a rental ledger and contract of sale for a renter who is buying', () => {
    expect(keys('buying', 'passport', { ...payg, addresses: [{ living: 'rent' }, { living: 'own' }] })).toEqual([...ID, ...PAYG, ...BANK, 'rental_ledger', 'contract_of_sale']);
  });
  it('adds a rates notice only when the statement of position lists a property', () => {
    expect(keys('investing', 'passport', { ...payg, properties: [{ id: '1' }] })).toContain('rates_notice');
    expect(keys('investing', 'passport', payg)).not.toContain('rates_notice');
  });
  it('does not ask a previous renter or a past self-employed job for extra documents', () => {
    expect(keys('other', 'passport', { addresses: [{ living: 'own' }, { living: 'rent' }], jobs: [{ type: 'casual' }, { type: 'self_employed' }] })).toEqual([...ID, ...PAYG, ...BANK]);
  });
});

describe('fact find document completion', () => {
  const items = documentChecklist('refinancing', 'licence', payg)!; // 3 ID + 3 income + 2 bank + loan = 9
  const file = [{ id: 'f' }];
  it('counts an item complete once it has a file, ID included', () => {
    const p = documentProgress(items, [{ item: 'licence_front', files: file }, { item: 'bank_statements', files: [...file, ...file] }]);
    expect([p.complete, p.total]).toEqual([2, 9]);
    expect(p.missing).toEqual(['Driver licence — back', 'Medicare card', 'Most recent payslip', 'Previous payslip', '2025 income statement', 'Savings account statements — last 3 months', 'Existing loan statements']);
  });
  it('needs both sides of the licence and the Medicare card before ID is received', () => {
    expect(documentProgress(items, [{ item: 'licence_front', files: file }]).idReceived).toBe(false);
    expect(documentProgress(items, [{ item: 'licence_front', files: file }, { item: 'licence_back', files: file }]).idReceived).toBe(false);
    expect(documentProgress(items, [{ item: 'licence_front', files: file }, { item: 'licence_back', files: file }, { item: 'medicare', files: file }]).idReceived).toBe(true);
  });
  it('treats a document the broker sent back as missing again', () => {
    expect(documentProgress(items, [{ item: 'payslip_recent', status: 'rejected', files: file }]).complete).toBe(0);
  });
  it('ignores files for items no longer on the checklist and ID before a type is chosen', () => {
    const p = documentProgress(documentChecklist('other', null, payg)!, [{ item: 'loan_statements', files: file }]);
    expect([p.complete, p.total, p.idReceived]).toEqual([0, 7, false]);
  });
});

describe('switching photo ID type', () => {
  const file = [{ id: 'f' }];
  const passportList = documentChecklist('other', 'passport', payg)!;
  it('keeps the old ID files as superseded and counts only the current ID', () => {
    const uploads = [{ item: 'licence_front', files: file }, { item: 'licence_back', files: file }];
    expect(supersededId('passport', uploads)).toEqual({ label: 'Driver licence', files: 2 });
    expect(documentProgress(passportList, [...uploads, { item: 'medicare', files: file }]).idReceived).toBe(false);
    expect(documentProgress(passportList, [...uploads, { item: 'medicare', files: file }, { item: 'passport', files: file }]).idReceived).toBe(true);
  });
  it('has nothing superseded when the client never switched', () => {
    expect(supersededId('licence', [{ item: 'licence_front', files: file }])).toBeNull();
    expect(supersededId(null, [{ item: 'licence_front', files: file }])).toBeNull();
  });
});

describe('fact find document states (Waiting on)', () => {
  const file = [{ id: 'f1' }];
  it('is Needed before the client has been sent a link and Requested after', () => {
    expect(itemState('medicare', [])).toBe('needed');
    expect(itemState('medicare', [], { requested: true })).toBe('requested');
  });
  it('is Received once a file is in, Checked OK once approved and Flagged once sent back', () => {
    expect(itemState('medicare', [{ item: 'medicare', status: 'uploaded', files: file }], { requested: true })).toBe('received');
    expect(itemState('medicare', [{ item: 'medicare', status: 'approved', files: file }])).toBe('checked');
    expect(itemState('medicare', [{ item: 'medicare', status: 'rejected', files: file }])).toBe('flagged');
  });
  it('Waived wins over everything else', () => {
    expect(itemState('medicare', [{ item: 'medicare', status: 'rejected', files: file }], { waived: { medicare: {} } })).toBe('waived');
  });
  it('a waived item is no longer waited on, but never makes ID received', () => {
    const items = documentChecklist('other', 'passport', payg)!;
    const progress = documentProgress(items, [{ item: 'passport', status: 'uploaded', files: file }], { medicare: {}, bank_savings: {} });
    expect(progress.complete).toBe(3);
    expect(progress.missing).not.toContain('Medicare card');
    expect(progress.missing).not.toContain('Savings account statements — last 3 months');
    expect(progress.idReceived).toBe(false);
  });
  it('a flagged item goes back to waiting', () => {
    const items = documentChecklist('other', 'passport', payg)!;
    expect(documentProgress(items, [{ item: 'medicare', status: 'rejected', files: file }]).missing).toContain('Medicare card');
  });
  it('groups the checklist with ID first', () => {
    expect(groupedChecklist(documentChecklist('buying', 'licence', payg)!).map(g => g.title)).toEqual(['Identity', 'Income', 'Bank Statements', 'Additional']);
  });
});

describe('rental income evidence', () => {
  const rented = { properties: [{ rented: 'yes' }, { rented: 'yes' }] };
  it('is asked for once when a property is rented out, next to the other scenario items', () => {
    const list = keys('buying', 'passport', { ...payg, ...rented, addresses: [{ living: 'rent' }] })!;
    expect(list.filter(k => k === 'rental_income')).toHaveLength(1);
    expect(list.slice(-4)).toEqual(['rates_notice', 'rental_income', 'rental_ledger', 'contract_of_sale']);
  });
  it('is not asked for when no property is rented out', () => {
    expect(keys('buying', 'passport', { ...payg, properties: [{ rented: 'no' }, {}] })).not.toContain('rental_income');
  });
  it('appears once for someone with both a wage and a business', () => {
    const mixed = { ...rented, jobs: [{ type: 'full_time', also_other: 'yes', structure: 'sole_trader', bas_registered: 'yes' }] };
    expect(keys('other', 'passport', mixed)!.filter(k => k === 'rental_income')).toHaveLength(1);
  });
});
