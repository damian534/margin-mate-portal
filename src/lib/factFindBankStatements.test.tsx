// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { BANKSTATEMENTS_BUTTON, bankStatementsHref, documentChecklist, documentProgress, isBankStatementItem, itemState, type DocItem } from '../../supabase/functions/_shared/factFindDocuments';
import { applicantDocuments, auditTrail, type FactFindApplicantRow } from './factFindBroker';

const saved: { find: unknown } = { find: null };
vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth: { getUser: async () => ({ data: { user: null } }) }, storage: { from: () => ({}) },
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: saved.find, error: null }) }) }) }) } }));
const calls: unknown[] = [];
vi.mock('@/lib/factFindApi', () => ({ factFindCall: async (body: unknown) => { calls.push(body); return { ok: true }; } }));
import { ItemCard } from '@/components/standalone-fact-find/FactFindDocuments';
import { WaitingOn } from '@/components/standalone-fact-find/FactFindWaitingOn';
import { DealDocumentChecklist } from '@/components/standalone-fact-find/DealDocumentChecklist';

const LINK = 'https://scv.bankstatements.com.au/YBAY-DAME';
const everything = { jobs: [{ type: 'full_time', also_other: 'yes', structure: 'sole_trader', bas_registered: 'yes' }], addresses: [{ living: 'rent' }], properties: [{ rented: 'yes' }] };
const list = documentChecklist('refinancing', 'licence', everything)!;
const bank = (key: string) => list.find(i => i.key === key)!;

describe('bank statement items', () => {
  it('are exactly the everyday, savings, business and existing-loan statements', () => {
    expect(list.filter(isBankStatementItem).map(i => i.key)).toEqual(['bank_statements', 'bank_savings', 'business_bank', 'loan_statements']);
  });
  it('leave BAS, the income statement and rental evidence as ordinary uploads', () => {
    for (const key of ['bas', 'income_statement', 'rental_income', 'rental_ledger', 'payslip_recent', 'medicare']) expect(isBankStatementItem(bank(key))).toBe(false);
  });
  it('miss nothing: every other item naming a bank or loan statement would fail here', () => {
    expect(list.filter(i => !isBankStatementItem(i) && /(account|bank|loan) statements?/i.test(i.name)).map(i => i.key)).toEqual([]);
  });
  it('only accept a secure bankstatements.com.au link', () => {
    expect(bankStatementsHref(LINK)).toBe(LINK);
    expect(bankStatementsHref(' https://bankstatements.com.au/x ')).toBe('https://bankstatements.com.au/x');
    for (const bad of [null, '', 'http://scv.bankstatements.com.au/YBAY-DAME', 'https://bankstatements.com.au.evil.com/x', 'https://evilbankstatements.com.au/x', 'javascript:alert(1)']) expect(bankStatementsHref(bad)).toBeNull();
  });
  it('count as received, without a file, once the broker marks them received through BankStatements', () => {
    const uploads = [{ item: 'bank_statements', status: 'uploaded', external: true, files: [] }];
    expect(itemState('bank_statements', uploads, { requested: true })).toBe('received');
    expect(itemState('bank_savings', uploads, { requested: true })).toBe('requested');
    expect(itemState('bank_statements', [{ ...uploads[0], status: 'approved' }])).toBe('checked');
    expect(itemState('bank_statements', [{ ...uploads[0], status: 'rejected' }])).toBe('flagged');
    const before = documentProgress(list, []); const after = documentProgress(list, uploads);
    expect(after.complete).toBe(before.complete + 1); expect(after.total).toBe(before.total); expect(after.idReceived).toBe(false);
  });
});

const card = (item: DocItem, extra: Partial<Parameters<typeof ItemCard>[0]> = {}) => render(<ItemCard item={item} business="Margin Finance" bankLink={isBankStatementItem(item) ? LINK : null} done={false} busy={false} disabled={false} error="" onUpload={() => undefined} onRemove={() => undefined} {...extra} />);
describe('client checklist card', () => {
  it('makes the BankStatements link the main action, opening in a new tab, with upload as the fallback', () => {
    card(bank('bank_statements'));
    const link = screen.getByRole('link', { name: BANKSTATEMENTS_BUTTON });
    expect(BANKSTATEMENTS_BUTTON).toBe('Send statements via BankStatements');
    expect(link).toHaveAttribute('href', LINK); expect(link).toHaveAttribute('target', '_blank'); expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByText(/your statements come straight to Margin Finance/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/password/i);
    expect(screen.queryByRole('button', { name: 'Upload' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'or upload a PDF instead' }));
    expect(screen.getByRole('button', { name: 'Upload' })).toBeInTheDocument();
  });
  it('keeps the upload control showing once a file has been added', () => {
    card(bank('bank_savings'), { upload: { item: 'bank_savings', status: 'uploaded', files: [{ id: 'f', file_name: 's.pdf' }] }, done: true });
    expect(screen.getByRole('link', { name: BANKSTATEMENTS_BUTTON })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add another file' })).toBeInTheDocument();
  });
  it('leaves every other item, and brokerages without a link, as a plain upload', () => {
    card(bank('payslip_recent'));
    expect(screen.queryByRole('link')).toBeNull(); expect(screen.getByRole('button', { name: 'Upload' })).toBeInTheDocument();
    card(bank('business_bank'), { bankLink: null });
    expect(screen.queryByRole('link')).toBeNull();
  });
  it('tells the client when their statements have arrived', () => {
    card(bank('loan_statements'), { upload: { item: 'loan_statements', status: 'uploaded', external: true, files: [] }, done: true });
    expect(screen.getByTestId('bank-received')).toBeInTheDocument(); expect(screen.queryByRole('link')).toBeNull();
  });
});

const applicant = (requests: FactFindApplicantRow['document_requests'] = []): FactFindApplicantRow => ({ id: 'a1', name: 'Damian Test', display_order: 0, current_step: 7, revision: 1, answers: everything as never, signed_at: '2026-12-10T02:00:00Z', signature_name: 'Damian Test', declaration_text: null, signature_ip: null, doc_id_type: 'licence', fact_find_consents: [], fact_find_links: [{ id: 'l', created_at: '2026-12-10T00:00:00Z', expires_at: '2027-01-09T00:00:00Z', revoked_at: null, sent_to: null }], document_requests: requests });
const received = { id: 'r1', name: 'Everyday account statements — last 3 months', fact_find_item: 'bank_statements', status: 'uploaded', file_name: 'Received via BankStatements', uploaded_at: '2026-12-11T01:00:00Z', document_request_files: [] };
describe('requested-documents checklist (Fact Finds page and deal Documents tab share it)', () => {
  it('lists the whole checklist ID first with a state per item, the count and the BankStatements chip on bank items only', () => {
    render(<WaitingOn applicant={applicant([{ fact_find_item: 'medicare', status: 'approved', document_request_files: [{ id: 'f', file_name: 'm.jpg', uploaded_at: '2026-12-10T03:00:00Z' }] }])} purpose="refinancing" review />);
    const groups = within(screen.getByTestId('document-checklist')).getAllByRole('heading', { level: 3 }).map(h => h.textContent);
    expect(groups[0]).toBe('Identity'); expect(groups).toContain('Bank Statements');
    expect(screen.getByTestId('documents-count').textContent).toBe(`Documents 1 of ${list.filter(i => !i.optional).length} in`);
    expect(screen.getByTestId('id-received')).toHaveAttribute('data-received', 'false');
    expect(within(screen.getByTestId('broker-doc-medicare')).getByTestId('doc-state')).toHaveAttribute('data-state', 'checked');
    expect(within(screen.getByTestId('broker-doc-medicare')).getByText('m.jpg')).toBeInTheDocument();
    for (const item of list) expect(within(screen.getByTestId(`broker-doc-${item.key}`)).queryAllByTestId('bank-chip').length).toBe(isBankStatementItem(item) ? 1 : 0);
    expect(within(screen.getByTestId('broker-doc-bank_statements')).getByTestId('bank-chip').textContent).toBe('Via BankStatements link');
  });
  it('lets the broker mark statements received, writing to the same record the other view reads', async () => {
    let reloaded = 0; calls.length = 0;
    render(<WaitingOn applicant={applicant()} purpose="refinancing" review onChanged={() => { reloaded++; }} />);
    const row = screen.getByTestId('broker-doc-bank_statements');
    expect(within(row).getByTestId('doc-state')).toHaveAttribute('data-state', 'requested');
    expect(within(screen.getByTestId('broker-doc-payslip_recent')).queryByRole('button', { name: 'Mark received' })).toBeNull();
    fireEvent.click(within(row).getByRole('button', { name: 'Mark received' }));
    await vi.waitFor(() => expect(reloaded).toBe(1));
    expect(calls).toEqual([{ action: 'doc_review', applicant_id: 'a1', item: 'bank_statements', state: 'received', reason: undefined }]);
  });
  it('shows a received mark as Received with Checked OK and Undo, and in the audit trail', () => {
    const person = applicant([received]);
    expect(applicantDocuments(person, 'refinancing')!.lines.find(l => l.item.key === 'bank_statements')).toMatchObject({ state: 'received', external: true });
    render(<WaitingOn applicant={person} purpose="refinancing" review />);
    const row = screen.getByTestId('broker-doc-bank_statements');
    expect(within(row).getByTestId('doc-state')).toHaveAttribute('data-state', 'received');
    expect(within(row).getByRole('button', { name: 'Checked OK' })).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: /Undo/ })).toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: 'Mark received' })).toBeNull();
    expect(auditTrail({ id: 'f', deal_id: 'd', status: '', progress_pct: 0, doc_purpose: 'refinancing', fact_find_applicants: [person] }).map(e => e.text)).toContain('Marked received via BankStatements: Everyday account statements — last 3 months');
  });
});

describe('deal Documents tab', () => {
  it('says no documents are requested yet when the deal has no fact find', async () => {
    saved.find = null;
    render(<DealDocumentChecklist leadId="d1" isPreviewMode={false} />);
    expect((await screen.findByTestId('deal-documents-empty')).textContent).toMatch(/^No documents requested yet/);
    expect(screen.queryByTestId('document-checklist')).toBeNull();
  });
  it('shows the deal’s fact-find checklist, read from the fact find linked to the deal, with the count and ID indicator', async () => {
    saved.find = { id: 'f1', deal_id: 'd1', status: '', progress_pct: 0, doc_purpose: 'refinancing', fact_find_applicants: [applicant([received])] };
    render(<DealDocumentChecklist leadId="d1" isPreviewMode={false} />);
    const section = await screen.findByTestId('deal-document-checklist');
    await within(section).findByTestId('document-checklist');
    const total = list.filter(i => !i.optional).length;
    expect(within(section).getByTestId('deal-documents-summary').textContent).toBe(`Documents 1 of ${total} · ID not received`);
    expect(within(section).getByTestId('documents-count').textContent).toBe(`Documents 1 of ${total} in`);
    expect(within(section).getByTestId('id-received')).toBeInTheDocument();
    expect(within(within(section).getByTestId('broker-doc-bank_statements')).getByTestId('doc-state')).toHaveAttribute('data-state', 'received');
    expect(within(section).getAllByTestId('bank-chip').length).toBe(4);
  });
});
