// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { applicantDocuments, dealFactFindState, auditTrail, awaitingDocuments, linkState, type FactFindApplicantRow, type FactFindRow } from './factFindBroker';
import { factFindPercent } from './dealProgress';

const NOW = new Date('2026-12-11T00:00:00Z').getTime();
const link = (patch = {}) => ({ id: 'l1', created_at: '2026-12-10T00:00:00Z', expires_at: '2027-01-09T00:00:00Z', revoked_at: null, sent_to: null, ...patch });
const applicant = (patch: Partial<FactFindApplicantRow> = {}): FactFindApplicantRow => ({ id: 'a1', name: 'Damian Test', display_order: 0, current_step: 3, revision: 1, answers: { jobs: [{ type: 'full_time' }] } as never, signed_at: null, signature_name: null, declaration_text: null, signature_ip: null, fact_find_consents: [{ typed_name: 'Damian Test', accepted_at: '2026-12-10T01:00:00Z', ip: null, privacy_version: 'v2', privacy_text: '', user_agent: '' }], ...patch });
const find = (people: FactFindApplicantRow[], purpose: string | null = 'other'): FactFindRow => ({ id: 'f1', deal_id: 'd1', status: '', progress_pct: 0, created_at: '2026-12-10T00:00:00Z', doc_purpose: purpose, fact_find_applicants: people });
const signed = { signed_at: '2026-12-10T02:00:00Z', signature_name: 'Damian Test', doc_id_type: 'passport' };
const file = { id: 'x', file_name: 'p.jpg', uploaded_at: '2026-12-10T03:00:00Z' };

describe('fact find link state', () => {
  it('has no link until one is issued', () => expect(linkState([], NOW).state).toBe('none'));
  it('is active until its expiry date', () => expect(linkState([link()], NOW)).toMatchObject({ state: 'active', reissued: false, expires: '2027-01-09T00:00:00Z' }));
  it('is expired once the 30 days have passed', () => expect(linkState([link({ expires_at: '2026-12-01T00:00:00Z' })], NOW).state).toBe('expired'));
  it('shows a replaced link as reissued and active', () => expect(linkState([link({ revoked_at: '2026-12-10T05:00:00Z' }), link({ id: 'l2' })], NOW)).toMatchObject({ state: 'active', reissued: true }));
  it('is cancelled when every link was revoked', () => expect(linkState([link({ revoked_at: '2026-12-10T05:00:00Z' })], NOW).state).toBe('cancelled'));
});

describe('fact find broker document view', () => {
  it('has no checklist before signing', () => expect(applicantDocuments(applicant(), 'other')).toBeNull());
  it('lists what is still waited on by name with its state', () => {
    const view = applicantDocuments(applicant({ ...signed, fact_find_links: [link()], document_requests: [{ fact_find_item: 'passport', status: 'uploaded', document_request_files: [file] }] }), 'other')!;
    expect(view.lines.find(l => l.item.key === 'passport')!.state).toBe('received');
    expect(view.waiting.map(l => l.item.key)).toEqual(['medicare', 'payslip_recent', 'payslip_previous', 'income_statement', 'bank_statements', 'bank_savings']);
    expect(view.waiting.every(l => l.state === 'requested')).toBe(true);
    expect(`${view.complete} of ${view.total}`).toBe('1 of 7');
  });
  it('counts a signed fact find with outstanding items as awaiting documents', () => {
    expect(awaitingDocuments(find([applicant(signed)]))).toBe(true);
    expect(awaitingDocuments(find([applicant()]))).toBe(false);
  });
  it('measures the fact find on its own: documents never hold a completed one back', () => {
    expect(factFindPercent(find([applicant({ current_step: 3 })]))).toBe(50);
    expect(factFindPercent(find([applicant(signed)]))).toBe(100);
  });
});

describe('fact find audit trail', () => {
  it('lists created, link, invitation, consent, signature, upload and review events newest first', () => {
    const trail = auditTrail(find([applicant({ ...signed, doc_waived: { medicare: { at: '2026-12-10T06:00:00Z' } }, fact_find_links: [link(), link({ id: 'l2', created_at: '2026-12-10T04:00:00Z', sent_to: 'damian@margin.com.au' })],
      document_requests: [{ name: 'Passport photo page', fact_find_item: 'passport', status: 'approved', reviewed_at: '2026-12-10T05:00:00Z', document_request_files: [file] }] })]));
    expect(trail.map(e => e.text)).toEqual(['Waived: Medicare card', 'Checked OK: Passport photo page', 'Invitation emailed to damian@margin.com.au', 'Document uploaded: Passport photo page (p.jpg)', 'Signed by Damian Test', 'Consent given by Damian Test', 'Fact find created', 'Personal link issued']);
  });
});

describe('deal fact-find state', () => {
  it('is pending and not started before anyone opens their link', () => expect(dealFactFindState(find([applicant({ fact_find_consents: [], current_step: 0, revision: 0 })]))).toMatchObject({ key: 'not_started', pending: true, label: 'Pending fact find' }));
  it('is pending while answers are in progress', () => expect(dealFactFindState(find([applicant()]))).toMatchObject({ key: 'in_progress', pending: true }));
  it('stays pending after signing until the documents are in', () => expect(dealFactFindState(find([applicant(signed)]))).toMatchObject({ key: 'documents_requested', pending: true, detail: 'Documents requested' }));
  it('stays pending until every applicant has signed', () => expect(dealFactFindState(find([applicant(signed), applicant({ id: 'a2', display_order: 1 })])).pending).toBe(true));
  it('is complete once signed and every checklist item is in or waived', () => {
    const person = applicant(signed); const items = applicantDocuments(person, 'other')!.lines.filter(line => !line.item.optional);
    const done = applicant({ ...signed, doc_waived: Object.fromEntries(items.map(line => [line.item.key, { at: '2026-12-10T04:00:00Z' }])) });
    expect(dealFactFindState(find([done]))).toMatchObject({ key: 'complete', pending: false, label: 'Fact find complete' });
  });
});
