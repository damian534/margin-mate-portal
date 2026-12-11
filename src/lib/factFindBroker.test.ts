// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { applicantDocuments, auditTrail, awaitingDocuments, factFindPercent, linkState, type FactFindApplicantRow, type FactFindRow } from './factFindBroker';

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
  it('answers are the first half of progress and documents the second', () => {
    expect(factFindPercent(find([applicant({ current_step: 3 })]))).toBe(25);
    expect(factFindPercent(find([applicant(signed)]))).toBe(50);
  });
});

describe('fact find audit trail', () => {
  it('lists created, link, invitation, consent, signature, upload and review events newest first', () => {
    const trail = auditTrail(find([applicant({ ...signed, doc_waived: { medicare: { at: '2026-12-10T06:00:00Z' } }, fact_find_links: [link(), link({ id: 'l2', created_at: '2026-12-10T04:00:00Z', sent_to: 'damian@margin.com.au' })],
      document_requests: [{ name: 'Passport photo page', fact_find_item: 'passport', status: 'approved', reviewed_at: '2026-12-10T05:00:00Z', document_request_files: [file] }] })]));
    expect(trail.map(e => e.text)).toEqual(['Waived: Medicare card', 'Checked OK: Passport photo page', 'Invitation emailed to damian@margin.com.au', 'Document uploaded: Passport photo page (p.jpg)', 'Signed by Damian Test', 'Consent given by Damian Test', 'Fact find created', 'Personal link issued']);
  });
});
