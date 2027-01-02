import { describe, expect, it } from 'vitest';
import { sampleDealDocuments, sampleFactFinds } from './factFindSamples';
import { SHARED, checkedProgress, declinedByPerson, documentOwner, documentPeople } from './documentPeople';
import { documentUpdates } from '../../supabase/functions/_shared/documentUpdates';

const find = () => sampleFactFinds().find(row => row.id === 'sample-11')!;
const deal = sampleDealDocuments('sample-lead-ob-11'); const main = { id: 'contact-card-primary-applicant', name: 'Jordan Joint (Sample)', display_order: 0 };
const people = () => documentPeople(find().fact_find_applicants, [main, ...deal.applicants]);
const declinedDeal = () => deal.documents.filter(doc => doc.status === 'rejected');

describe('whose document is whose', () => {
  it('joins the two records of one person, and never joins different names', () => {
    expect(people().map(person => person.name)).toEqual(['Jordan Joint (Sample)', 'Riley Joint (Sample)']); expect(people().every(person => person.applicant && person.dealId)).toBe(true);
    expect(documentPeople(find().fact_find_applicants, [main, { id: 'x', name: 'Someone Else', display_order: 1 }]).map(person => person.name)).toEqual(['Jordan Joint (Sample)', 'Riley Joint (Sample)', 'Someone Else']);
  });
  it('shared is only a document saved against nobody, whatever it is called', () => {
    expect(documentOwner(people(), null)).toBe(SHARED); expect(documentOwner(people(), 'sample-deal-riley')).toBe('sample-a12'); expect(documentOwner(people(), main.id)).toBe('sample-a11');
  });
  it('a document awaiting a check is never counted as checked', () => { expect(checkedProgress(['checked', 'awaiting_check', 'reupload', 'waived'])).toMatchObject({ label: '1 of 3 checked OK', done: false }); });
});
describe('what one re-request covers', () => {
  const names = (only?: string) => declinedByPerson(people(), 'buying', declinedDeal(), only).map(row => [row.person.key, row.documents.map(doc => doc.name)]);
  it('every declined document in both lists, each under their own person, and nothing else', () => { expect(names()).toEqual([['sample-a11', ['Most recent payslip', 'Car loan statement']], ['sample-a12', ['Passport photo page']]]); });
  it('one person when one is chosen', () => { expect(names('sample-a12')).toEqual([['sample-a12', ['Passport photo page']]]); });
  it('a shared declined document goes to the main applicant only', () => { const rows = declinedByPerson(people(), 'buying', [{ id: 's', name: 'Rates notice', applicant_id: null }], SHARED); expect(rows.map(row => [row.person.key, row.documents.map(doc => doc.name)])).toEqual([['sample-a11', ['Rates notice']]]); });
  it('previewing the email with every declined document leaves the saved record alone', () => {
    const riley = find().fact_find_applicants[1]; expect(documentUpdates(riley, 'buying').held.map(row => row.name)).toEqual(['Passport photo page']);
    const all = documentUpdates(riley, 'buying', true); expect(all.held).toEqual([]); expect(all.lines.find(line => line.kind === 'reupload')!.label).toContain('The photo is blurry'); expect(riley.doc_updates ?? {}).toEqual({});
  });
});
