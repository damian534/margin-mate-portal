// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { documentChecklist, documentProgress, supersededId } from '../../supabase/functions/_shared/factFindDocuments';

const keys = (purpose: string | null, idType: string | null, answers = {}) => documentChecklist(purpose, idType, answers)?.map(i => i.key);
const payg = { jobs: [{ type: 'full_time' }], addresses: [{ living: 'board' }], properties: [] };

describe('fact find document checklist', () => {
  it('has no checklist until the client says what they are looking to do', () => {
    expect(documentChecklist(null, 'licence', payg)).toBeNull();
  });
  it('asks employees for ID, 2 payslips and 3 months of bank statements', () => {
    expect(keys('other', 'passport', payg)).toEqual(['passport', 'payslip_recent', 'payslip_previous', 'bank_statements']);
  });
  it('asks for licence front and back when the client chooses a licence', () => {
    expect(keys('building', 'licence', payg)?.slice(0, 2)).toEqual(['licence_front', 'licence_back']);
  });
  it('asks self-employed clients for tax returns, Notices of Assessment and BAS instead of payslips', () => {
    expect(keys('refinancing', 'licence', { ...payg, jobs: [{ type: 'self_employed' }] })).toEqual(['licence_front', 'licence_back', 'bank_statements', 'loan_statements', 'tax_returns', 'noa', 'bas']);
  });
  it('never counts BAS as missing, because it only applies to some businesses', () => {
    const list = documentChecklist('other', 'passport', { jobs: [{ type: 'self_employed' }] })!; const file = [{ id: 'f' }];
    const done = documentProgress(list, ['passport', 'bank_statements', 'tax_returns', 'noa'].map(item => ({ item, files: file })));
    expect([done.complete, done.total, done.missing]).toEqual([4, 4, []]);
  });
  it('adds a rental ledger and contract of sale for a renter who is buying', () => {
    expect(keys('buying', 'passport', { ...payg, addresses: [{ living: 'rent' }, { living: 'own' }] })).toEqual(['passport', 'payslip_recent', 'payslip_previous', 'bank_statements', 'rental_ledger', 'contract_of_sale']);
  });
  it('adds a rates notice only when the statement of position lists a property', () => {
    expect(keys('investing', 'passport', { ...payg, properties: [{ id: '1' }] })).toContain('rates_notice');
    expect(keys('investing', 'passport', payg)).not.toContain('rates_notice');
  });
  it('does not ask a previous renter or a past self-employed job for extra documents', () => {
    expect(keys('other', 'passport', { addresses: [{ living: 'own' }, { living: 'rent' }], jobs: [{ type: 'casual' }, { type: 'self_employed' }] })).toEqual(['passport', 'payslip_recent', 'payslip_previous', 'bank_statements']);
  });
});

describe('fact find document completion', () => {
  const items = documentChecklist('refinancing', 'licence', payg)!; // 2 ID + 2 payslips + bank + loan = 6
  const file = [{ id: 'f' }];
  it('counts an item complete once it has a file, ID included', () => {
    const p = documentProgress(items, [{ item: 'licence_front', files: file }, { item: 'bank_statements', files: [...file, ...file] }]);
    expect([p.complete, p.total]).toEqual([2, 6]);
    expect(p.missing).toEqual(['Driver licence — back', 'Most recent payslip', 'Previous payslip', 'Existing loan statements']);
  });
  it('needs both sides of the licence before ID is received', () => {
    expect(documentProgress(items, [{ item: 'licence_front', files: file }]).idReceived).toBe(false);
    expect(documentProgress(items, [{ item: 'licence_front', files: file }, { item: 'licence_back', files: file }]).idReceived).toBe(true);
  });
  it('treats a document the broker sent back as missing again', () => {
    expect(documentProgress(items, [{ item: 'payslip_recent', status: 'rejected', files: file }]).complete).toBe(0);
  });
  it('ignores files for items no longer on the checklist and ID before a type is chosen', () => {
    const p = documentProgress(documentChecklist('other', null, payg)!, [{ item: 'loan_statements', files: file }]);
    expect([p.complete, p.total, p.idReceived]).toEqual([0, 4, false]);
  });
});

describe('switching photo ID type', () => {
  const file = [{ id: 'f' }];
  const passportList = documentChecklist('other', 'passport', payg)!;
  it('keeps the old ID files as superseded and counts only the current ID', () => {
    const uploads = [{ item: 'licence_front', files: file }, { item: 'licence_back', files: file }];
    expect(supersededId('passport', uploads)).toEqual({ label: 'Driver licence', files: 2 });
    expect(documentProgress(passportList, uploads).idReceived).toBe(false);
    expect(documentProgress(passportList, [...uploads, { item: 'passport', files: file }]).idReceived).toBe(true);
  });
  it('has nothing superseded when the client never switched', () => {
    expect(supersededId('licence', [{ item: 'licence_front', files: file }])).toBeNull();
    expect(supersededId(null, [{ item: 'licence_front', files: file }])).toBeNull();
  });
});
