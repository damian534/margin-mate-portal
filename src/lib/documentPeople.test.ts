import { describe, expect, it } from 'vitest';
import { sampleDealDocuments, sampleFactFinds } from './factFindSamples';
import { checkedProgress, documentOwner, documentPeople, neededDocuments, neededGroups, requestGroups, startsTicked, wasShared, type NeededDocument } from './documentPeople';
import { sectionOf } from './brokerDocuments';
import { applicantStatuses, requestedStatus } from './dealProgress';

const find = () => sampleFactFinds().find(row => row.id === 'sample-11')!;
const deal = sampleDealDocuments('sample-lead-ob-11'); const main = { id: 'contact-card-primary-applicant', name: 'Jordan Joint (Sample)', display_order: 0 };
const people = () => documentPeople(find().fact_find_applicants, [main, ...deal.applicants]);

describe('whose document is whose', () => {
  it('joins the two records of one person, and never joins different names', () => {
    expect(people().map(person => person.name)).toEqual(['Jordan Joint (Sample)', 'Riley Joint (Sample)']); expect(people().every(person => person.applicant && person.dealId)).toBe(true);
    expect(documentPeople(find().fact_find_applicants, [main, { id: 'x', name: 'Someone Else', display_order: 1 }]).map(person => person.name)).toEqual(['Jordan Joint (Sample)', 'Riley Joint (Sample)', 'Someone Else']);
  });
  it('a document saved as Shared belongs to the main applicant, once, and History says it moved', () => {
    expect(documentOwner(people(), null)).toBe('sample-a11'); expect(wasShared(people(), deal.documents).map(row => row.text)).toEqual(['Council rates notice — was shared, now under Jordan Joint (Sample). Nothing else about it changed.']);
    const jordan = deal.documents.filter(doc => documentOwner(people(), doc.applicant_id) === 'sample-a11'); const riley = deal.documents.filter(doc => documentOwner(people(), doc.applicant_id) === 'sample-a12'); expect(jordan.length + riley.length).toBe(deal.documents.length);
    const count = (at: number, docs: typeof deal.documents) => checkedProgress([...applicantStatuses(find().fact_find_applicants[at], 'buying'), ...docs.map(requestedStatus)]);
    expect(count(0, jordan)).toMatchObject({ label: '2 of 8 approved', toCheck: 2 }); expect(count(0, jordan).total + count(1, riley).total).toBe(15);
    expect(documentOwner(people(), 'sample-deal-riley')).toBe('sample-a12'); expect(documentOwner(people(), main.id)).toBe('sample-a11');
  });
  it('a document awaiting a check is never counted as checked', () => { expect(checkedProgress(['checked', 'awaiting_check', 'reupload', 'waived'])).toMatchObject({ label: '1 of 3 approved', done: false }); });
});
describe('what is still needed, and who it is asked of', () => {
  const needed = (docs = deal.documents.filter(doc => doc.status === 'pending' || doc.status === 'rejected'), from = find()) => neededDocuments(documentPeople(from.fact_find_applicants, [main, ...deal.applicants]), 'buying', docs);
  const list = (rows: NeededDocument[]) => rows.map(doc => [doc.owner, doc.name, doc.status]);
  it('lists rejected first, then not uploaded, under each person, and never what is approved or waiting for our check', () => {
    expect(list(needed())).toEqual([['sample-a11', 'Most recent payslip', 'rejected'], ['sample-a11', 'Car loan statement', 'rejected'], ['sample-a11', 'Everyday account statements — last 3 months', 'not_uploaded'], ['sample-a11', 'Trust deed', 'not_uploaded'], ['sample-a12', 'Passport photo page', 'rejected'],
      ['sample-a12', 'Most recent payslip', 'not_uploaded'], ['sample-a12', 'Previous payslip', 'not_uploaded'], ['sample-a12', 'Everyday account statements — last 3 months', 'not_uploaded'], ['sample-a12', 'Visa grant notice', 'not_uploaded'], ['sample-a12', 'Gift letter', 'not_uploaded']]);
  });
  it('every rejected document starts ticked, nothing else does, and one already asked for again does not', () => {
    expect(needed().filter(startsTicked).map(doc => doc.name)).toEqual(['Most recent payslip', 'Car loan statement', 'Passport photo page']);
    const asked = find(); asked.fact_find_applicants[1].doc_updates = { passport: { at: '2027-01-02T00:00:00Z', sent_at: '2027-01-02T00:00:00Z', reupload: true } }; expect(needed(undefined, asked).filter(startsTicked).map(doc => doc.name)).toEqual(['Most recent payslip', 'Car loan statement']);
  });
  it('splits a person’s needed documents into rejected and still to upload, with both groups requestable together', () => {
    const rows = needed().filter(doc => doc.owner === 'sample-a11');
    expect(neededGroups(rows).map(group => [group.key, group.documents.map(doc => doc.name)])).toEqual([
      ['rejected', ['Most recent payslip', 'Car loan statement']],
      ['still_to_upload', ['Everyday account statements — last 3 months', 'Trust deed']],
    ]);
    expect(neededGroups(rows).flatMap(group => group.documents).filter(doc => doc.requestable)).toHaveLength(4);
  });
  it('a rejected document that is sent again and approved leaves the list', () => {
    const jordan = find(); jordan.fact_find_applicants[0].document_requests!.find(row => row.fact_find_item === 'payslip_recent')!.status = 'uploaded'; expect(needed(undefined, jordan).some(doc => doc.name === 'Most recent payslip' && doc.owner === 'sample-a11')).toBe(false); expect(sectionOf('awaiting_check')).toBe('awaiting_check'); expect(sectionOf('not_uploaded')).toBe('still_to_upload'); expect(sectionOf('checked')).toBe('approved'); expect(sectionOf('reupload')).toBe('rejected');
  });
  it('makes one group, and so one email, per person, a document that was shared included', () => {
    const rows = needed([{ ...deal.documents[2], status: 'rejected' }]); const groups = requestGroups(people(), rows.filter(startsTicked)); expect(groups.map(group => [group.person.key, group.documents.map(doc => doc.name)])).toEqual([['sample-a11', ['Most recent payslip', 'Council rates notice']], ['sample-a12', ['Passport photo page']]]);
  });
});
