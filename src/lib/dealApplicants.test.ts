// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { dealApplicantNames, joinNames, linksDiffer, type DealContact } from './dealApplicants';
import { documentPeople } from './documentPeople';
import { factFindRecipients } from '../../supabase/functions/_shared/documentRecipients';
import { personDealDocuments } from '../../supabase/functions/_shared/personDocuments';
import type { FactFindApplicantRow } from './factFindBroker';

const applicant = (id: string, name: string, order: number, patch: Partial<FactFindApplicantRow> = {}) => ({ id, name, display_order: order, ...patch }) as FactFindApplicantRow;
const deal = { first_name: 'Jordan', last_name: 'Dummy', email: 'jordan@example.com' };
const book = new Map<string, DealContact>([['c-riley', { id: 'c-riley', first_name: 'Ri', last_name: 'Dummy', email: 'RILEY@example.com' }], ['c-sam', { id: 'c-sam', first_name: 'Sam', last_name: 'Dummy', email: null }]]);

describe('who shows on a deal', () => {
  it('names the main applicant and the fact find co-applicant, even before the contact is linked', () => {
    const find = { fact_find_applicants: [applicant('b', 'Riley Dummy', 1, { email: 'riley@example.com' }), applicant('a', 'Jordan Dummy', 0)] };
    expect(dealApplicantNames(deal, new Map(), find)).toEqual(['Jordan Dummy', 'Riley Dummy']);
    // The same person as a contact is not listed twice; someone linked by hand still shows.
    expect(dealApplicantNames({ ...deal, co_applicant_contact_id: 'c-riley', co_applicant_contact_id_2: 'c-sam' }, book, find)).toEqual(['Jordan Dummy', 'Riley Dummy', 'Sam Dummy']);
    expect(dealApplicantNames({ ...deal, co_applicant_contact_id: 'c-riley' }, book, null)).toEqual(['Jordan Dummy', 'Ri Dummy']);
  });
  it('keeps a couple who share one email as two people', () => expect(dealApplicantNames(deal, new Map(), { fact_find_applicants: [applicant('a', 'Jordan Dummy', 0), applicant('b', 'Riley Dummy', 1, { email: 'jordan@example.com' })] })).toEqual(['Jordan Dummy', 'Riley Dummy']));
  it('words the line and spots a card that is out of date', () => {
    expect(joinNames(['A', 'B'])).toBe('A and B'); expect(joinNames(['A', 'B', 'C'])).toBe('A, B and C');
    expect(linksDiffer({}, [null, null, null])).toBe(false); expect(linksDiffer({}, ['c-riley', null, null])).toBe(true);
  });
});
describe('one document list each', () => {
  const people = [applicant('a', 'Jordan Dummy', 0), applicant('b', 'Riley Dummy', 1, { source_applicant_id: 'd2' })]; const rows = [{ id: 'd1', name: 'Jordan Dummy', display_order: 0 }, { id: 'd2', name: 'Ri Dummy', display_order: 1 }];
  it('joins a person to their deal record by the saved link when the names differ, so no second list appears', () => expect(documentPeople(people, rows).map(person => [person.name, person.dealId])).toEqual([['Jordan Dummy', 'd1'], ['Riley Dummy', 'd2']]));
  it('gives each personal link only that person’s documents and each email its own address', () => {
    const docs = [{ id: '1', applicant_id: 'd1' }, { id: '2', applicant_id: 'd2' }, { id: '3', applicant_id: null }];
    expect(personDealDocuments(people[1], rows, docs).map(doc => doc.id)).toEqual(['2']); expect(personDealDocuments(people[0], rows, docs).map(doc => doc.id)).toEqual(['1', '3']);
    expect(factFindRecipients(deal, [people[0], { ...people[1], email: 'riley@example.com' }], rows).map(row => row.email)).toEqual(['jordan@example.com', 'riley@example.com']);
  });
});
