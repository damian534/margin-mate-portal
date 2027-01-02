// @vitest-environment happy-dom
import type { FactFindRow } from './factFindBroker';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render as baseRender, screen, within } from '@testing-library/react';
import { BANKSTATEMENTS_BUTTON, isBankStatementRequest, requestOnChecklist, requestUntouched, bankStatementsHref, documentChecklist, documentProgress, isBankStatementItem, itemState, type DocItem } from '../../supabase/functions/_shared/factFindDocuments';
import { applicantDocuments, auditTrail, type FactFindApplicantRow } from './factFindBroker';

const saved: { find: unknown } = { find: null };
vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth: { getUser: async () => ({ data: { user: null } }) }, storage: { from: () => ({}) },
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: saved.find, error: null }) }) }) }) } }));
const calls: unknown[] = [];
vi.mock('@/lib/factFindApi', () => ({ factFindCall: async (body: unknown) => { calls.push(body); return { ok: true }; } }));
import { ItemCard } from '@/components/standalone-fact-find/FactFindDocuments';
import { BrokerDocuments } from '@/components/standalone-fact-find/BrokerDocuments';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
const render = (ui: Parameters<typeof baseRender>[0], options?: Parameters<typeof baseRender>[1]) => baseRender(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>, options);
import { DealDocumentChecklist } from '@/components/standalone-fact-find/DealDocumentChecklist';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ClientPortal from '@/pages/ClientPortal';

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
    render(<BrokerDocuments applicant={applicant([{ fact_find_item: 'medicare', status: 'approved', document_request_files: [{ id: 'f', file_name: 'm.jpg', uploaded_at: '2026-12-10T03:00:00Z' }] }])} find={{ doc_purpose: 'refinancing' } as FactFindRow} />);
    const groups = within(screen.getByTestId('document-checklist')).getAllByRole('heading', { level: 4 }).map(h => h.textContent);
    expect(groups[0]).toBe('Identity'); expect(groups).toContain('Bank Statements');
    expect(screen.getByTestId('documents-count').textContent).toBe(`Documents ${Math.round(100 / list.filter(i => !i.optional).length)}% uploaded · 1 of ${list.filter(i => !i.optional).length} uploaded, 1 checked`);
    expect(screen.getByTestId('id-received')).toHaveAttribute('data-received', 'false');
    expect(within(screen.getByTestId('broker-doc-medicare')).getByTestId('doc-state')).toHaveAttribute('data-state', 'checked');
    expect(within(screen.getByTestId('broker-doc-medicare')).getByText('m.jpg')).toBeInTheDocument();
    for (const item of list) expect(within(screen.getByTestId(`broker-doc-${item.key}`)).queryAllByTestId('bank-chip').length).toBe(isBankStatementItem(item) ? 1 : 0);
    expect(within(screen.getByTestId('broker-doc-bank_statements')).getByTestId('bank-chip').textContent).toBe('Via BankStatements link');
  });
  it('lets the broker mark statements received, writing to the same record the other view reads', async () => {
    let reloaded = 0; calls.length = 0;
    render(<BrokerDocuments applicant={applicant()} find={{ doc_purpose: 'refinancing' } as FactFindRow} onChanged={() => { reloaded++; }} />);
    const row = screen.getByTestId('broker-doc-bank_statements');
    expect(within(row).getByTestId('doc-state')).toHaveAttribute('data-state', 'requested');
    expect(within(screen.getByTestId('broker-doc-payslip_recent')).queryByRole('button', { name: 'Mark received' })).toBeNull();
    fireEvent.click(within(row).getByRole('button', { name: /^More for/ })); fireEvent.click(within(screen.getByTestId('document-more')).getByRole('button', { name: 'Mark received' }));
    await vi.waitFor(() => expect(reloaded).toBe(1));
    expect(calls).toEqual([{ action: 'doc_review', applicant_id: 'a1', item: 'bank_statements', state: 'received', reason: undefined }]);
  });
  it('shows a received mark as Received with Checked OK and Undo, and in the audit trail', () => {
    const person = applicant([received]);
    expect(applicantDocuments(person, 'refinancing')!.lines.find(l => l.item.key === 'bank_statements')).toMatchObject({ state: 'received', external: true });
    render(<BrokerDocuments applicant={person} find={{ doc_purpose: 'refinancing' } as FactFindRow} />);
    const row = screen.getByTestId('broker-doc-bank_statements');
    expect(within(row).getByTestId('doc-state')).toHaveAttribute('data-state', 'received');
    expect(within(row).getByRole('button', { name: 'Approve' })).toBeInTheDocument();
    fireEvent.click(within(row).getByRole('button', { name: /^More for/ })); expect(within(screen.getByTestId('document-more')).getByRole('button', { name: /Undo/ })).toBeInTheDocument();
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
    expect(within(section).getByTestId('deal-documents-summary').textContent).toContain(`1 of ${total} uploaded, 0 checked`);
    expect(within(section).getByTestId('person-progress').textContent).toBe(`0 of ${total} approved · 1 awaiting check`);
    expect(within(section).getByTestId('id-received')).toBeInTheDocument();
    expect(within(within(section).getByTestId('broker-doc-bank_statements')).getByTestId('doc-state')).toHaveAttribute('data-state', 'received');
    expect(within(section).getAllByTestId('bank-chip').length).toBe(4);
  });
});

describe('deal documents next to the fact-find checklist', () => {
  it('treats a deal document in the Bank Statements section, or worded as a bank statement, as a bank-statement item', () => {
    expect(isBankStatementRequest({ section: 'Bank Statements', name: '3 months — everyday spending account' })).toBe(true);
    expect(isBankStatementRequest({ section: null, name: 'Savings account statements' })).toBe(true);
    expect(isBankStatementRequest({ section: null, name: 'Offset', description: 'Use https://bankstatements.com.au' })).toBe(true);
    expect(isBankStatementRequest({ section: 'Income', name: '2025 income statement' })).toBe(false);
    expect(isBankStatementRequest({ section: 'Tax Returns', name: 'BAS statements' })).toBe(false);
    expect(isBankStatementRequest({ section: null, name: 'Most recent payslip' })).toBe(false);
  });
  it('matches a deal document to the checklist item asking for the same thing, only when that item is on the checklist', () => {
    const keys = list.map(i => i.key);
    expect(requestOnChecklist('3 months — everyday spending account (must be dated within 30 days)', keys)).toBe('bank_statements');
    expect(requestOnChecklist('3 months — savings account (must be dated within 30 days)', keys)).toBe('bank_savings');
    expect(requestOnChecklist("Driver's licence (front)", keys)).toBe('licence_front');
    expect(requestOnChecklist('Previous payslip', keys)).toBe('payslip_previous');
    expect(requestOnChecklist('Most recent payslip', keys)).toBe('payslip_recent');
    expect(requestOnChecklist('Most recent ATO NOA (Notice of Assessment)', keys)).toBe('noa');
    expect(requestOnChecklist('Most recent ATO NOA (Notice of Assessment)', ['tax_returns'])).toBe('tax_returns');
    expect(requestOnChecklist('Passport (current) or Birth Certificate', keys)).toBeNull();
    expect(requestOnChecklist('Signed credit guide', keys)).toBeNull();
    expect(requestOnChecklist('Rental income — lease agreements + last 2 years tax returns', keys)).toBe('rental_income');
    expect(requestOnChecklist('Rental income — lease agreements + last 2 years tax returns', ['tax_returns'])).toBeNull();
    expect(requestOnChecklist('Most recent payslip', [])).toBeNull();
  });
  it('only ever hides a duplicate nobody has acted on', () => {
    expect(requestUntouched({ status: 'pending', requested_at: null, files: [] })).toBe(true);
    expect(requestUntouched({ status: 'pending', requested_at: '2026-12-01T00:00:00Z' })).toBe(false);
    expect(requestUntouched({ status: 'uploaded', files: [{}] })).toBe(false);
    expect(requestUntouched({ status: 'pending', files: [{}] })).toBe(false);
    expect(requestUntouched({ status: 'pending', is_mir: true })).toBe(false);
  });
  it('tells a deal whose applicant has not finished that staff can request documents now, and reports no checklist items', async () => {
    const seen: Record<number, string[]>[] = [];
    saved.find = { id: 'f1', deal_id: 'd1', status: '', progress_pct: 0, doc_purpose: null, fact_find_applicants: [{ ...applicant(), signed_at: null }] };
    render(<DealDocumentChecklist leadId="d1" isPreviewMode={false} onChecklist={keys => seen.push(keys)} />);
    const section = await screen.findByTestId('deal-document-checklist');
    expect(await within(section).findByText('No documents requested yet. Staff can manually select and request documents now, before this applicant completes their fact find.')).toBeInTheDocument();
    expect(within(section).queryByTestId('deal-documents-empty')).toBeNull();
    expect(seen.at(-1)).toEqual({});
  });
  it('reports the signed applicant’s checklist items so the deal list can drop duplicates', async () => {
    const seen: Record<number, string[]>[] = [];
    saved.find = { id: 'f1', deal_id: 'd1', status: '', progress_pct: 0, doc_purpose: 'refinancing', fact_find_applicants: [applicant()] };
    render(<DealDocumentChecklist leadId="d1" isPreviewMode={false} onChecklist={keys => seen.push(keys)} />);
    await screen.findByTestId('document-checklist');
    expect(seen.at(-1)).toEqual({ 0: list.map(i => i.key) });
  });
});

describe('client upload page (deal document requests)', () => {
  const portal = async (documents: unknown[], bank_link: string | null = LINK) => {
    vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ lead_id: 'd1', lead_name: 'Damian Test', documents, bank_link }) }));
    render(<MemoryRouter initialEntries={['/portal/t']}><Routes><Route path="/portal/:token" element={<ClientPortal />} /></Routes></MemoryRouter>);
    await screen.findByText('Welcome, Damian Test');
  };
  const doc = (extra: object) => ({ id: 'x', name: 'Most recent payslip', description: null, status: 'pending', file_name: null, rejection_reason: null, section: 'Income', files: [], ...extra });
  it('makes the BankStatements link the main action on bank statement requests, with upload as the fallback', async () => {
    await portal([doc({ id: 'b', name: '3 months — everyday spending account', section: 'Bank Statements', description: 'Use https://bankstatements.com.au' }), doc({})]);
    const links = screen.getAllByRole('link', { name: BANKSTATEMENTS_BUTTON });
    expect(links.length).toBe(1);
    expect(links[0]).toHaveAttribute('href', LINK); expect(links[0]).toHaveAttribute('target', '_blank'); expect(links[0]).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getAllByRole('button', { name: 'Upload' }).length).toBe(1);
    expect(document.body.textContent).not.toMatch(/password/i);
    fireEvent.click(screen.getByRole('button', { name: 'or upload a PDF instead' }));
    expect(screen.getAllByRole('button', { name: 'Upload' }).length).toBe(2);
  });
  it('falls back to a plain upload when the brokerage has no valid link', async () => {
    await portal([doc({ id: 'b', name: 'Savings statements', section: 'Bank Statements' })], 'http://example.com/x');
    expect(screen.queryByRole('link', { name: BANKSTATEMENTS_BUTTON })).toBeNull();
    expect(screen.getByRole('button', { name: 'Upload' })).toBeInTheDocument();
  });
});

import { FactFindApplicantPanel } from '@/components/standalone-fact-find/FactFindApplicantPanel';
const savingsFile = { id: 'r2', name: 'Savings account statements — last 3 months', fact_find_item: 'bank_savings', status: 'uploaded', file_name: 's.pdf', uploaded_at: '2026-12-11T01:00:00Z', document_request_files: [{ id: 'f2', file_name: 's.pdf', file_path: 'd/r2/s.pdf', uploaded_at: '2026-12-11T01:00:00Z' }] };
describe('flagging a checklist item', () => {
  it('asks for the reason in the app’s own dialog and sends nothing until the broker confirms', async () => {
    const ask = vi.spyOn(window, 'prompt'); let reloaded = 0; calls.length = 0;
    render(<BrokerDocuments applicant={applicant([savingsFile])} find={{ doc_purpose: 'refinancing' } as FactFindRow} onChanged={() => { reloaded++; }} />);
    fireEvent.click(within(screen.getByTestId('broker-doc-bank_savings')).getByRole('button', { name: 'Reject' }));
    expect(ask).not.toHaveBeenCalled(); expect(calls).toEqual([]);
    const dialog = await screen.findByTestId('decline-dialog');
    fireEvent.change(within(dialog).getByLabelText('Reason the client will see'), { target: { value: ' Please re-send — pages missing ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject document' }));
    await vi.waitFor(() => expect(reloaded).toBe(1));
    expect(calls).toEqual([{ action: 'doc_review', applicant_id: 'a1', item: 'bank_savings', state: 'flagged', reason: 'Please re-send — pages missing' }]);
  });
  it('needs a reason, and cancelling sends nothing', async () => {
    calls.length = 0;
    render(<BrokerDocuments applicant={applicant([savingsFile])} find={{ doc_purpose: 'refinancing' } as FactFindRow} />);
    const flag = () => fireEvent.click(within(screen.getByTestId('broker-doc-bank_savings')).getByRole('button', { name: 'Reject' }));
    flag(); fireEvent.click(within(await screen.findByTestId('decline-dialog')).getByRole('button', { name: 'Cancel' }));
    await vi.waitFor(() => expect(screen.queryByTestId('decline-dialog')).toBeNull()); expect(calls).toEqual([]);
    flag(); fireEvent.click(within(await screen.findByTestId('decline-dialog')).getByRole('button', { name: 'Reject document' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Enter a short reason'); expect(calls).toEqual([]);
  });
  it('shows a flagged item as Flagged, waited on and out of the count, with the note and an audit entry', () => {
    const before = applicantDocuments(applicant([savingsFile]), 'refinancing')!;
    const person = applicant([{ ...savingsFile, status: 'rejected', rejection_reason: 'Pages missing', reviewed_at: '2026-12-11T02:00:00Z' }]);
    const after = applicantDocuments(person, 'refinancing')!;
    expect(after.complete).toBe(before.complete - 1); expect(after.waiting.map(l => l.item.key)).toContain('bank_savings');
    render(<BrokerDocuments applicant={person} find={{ doc_purpose: 'refinancing' } as FactFindRow} />);
    const row = screen.getByTestId('broker-doc-bank_savings');
    expect(within(row).getByTestId('doc-state')).toHaveAttribute('data-state', 'flagged');
    expect(within(row).getByText('Reason: Pages missing')).toBeInTheDocument();
    fireEvent.click(within(row).getByRole('button', { name: /^More for/ })); expect(within(screen.getByTestId('document-more')).getByRole('button', { name: /Undo/ })).toBeInTheDocument();
    expect(auditTrail({ id: 'f', deal_id: 'd', status: '', progress_pct: 0, doc_purpose: 'refinancing', fact_find_applicants: [person] }).map(e => e.text)).toContain('Flagged: Savings account statements — last 3 months — Pages missing');
  });
  it('gives the client the BankStatements button and the upload back on a flagged bank item', () => {
    card(bank('bank_savings'), { upload: { item: 'bank_savings', status: 'rejected', rejection_reason: 'Pages missing', files: [{ id: 'f', file_name: 's.pdf' }] } });
    const item = screen.getByTestId('doc-item-bank_savings');
    expect(item).toHaveAttribute('data-attention', 'true'); expect(within(item).getByText('Needs a better copy')).toBeInTheDocument();
    expect(within(item).getByTestId('doc-flagged').textContent).toBe('What to fix: Pages missing');
    expect(within(item).getByRole('link', { name: BANKSTATEMENTS_BUTTON })).toHaveAttribute('href', LINK);
    expect(within(item).getByRole('button', { name: 'Add another file' })).toBeInTheDocument();
  });
  it('does the same when the flagged statements had been marked received without a file', () => {
    card(bank('loan_statements'), { upload: { item: 'loan_statements', status: 'rejected', external: true, files: [] } });
    expect(screen.queryByTestId('bank-received')).toBeNull();
    expect(screen.getByRole('link', { name: BANKSTATEMENTS_BUTTON })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'or upload a PDF instead' }));
    expect(screen.getByRole('button', { name: 'Upload' })).toBeInTheDocument();
  });
  it('counts a flagged item as Received again once the client’s new upload returns it to uploaded', () => {
    expect(itemState('bank_savings', [{ item: 'bank_savings', status: 'rejected', files: [{ id: 'f' }] }])).toBe('flagged');
    expect(itemState('bank_savings', [{ item: 'bank_savings', status: 'uploaded', files: [{ id: 'f' }, { id: 'g' }] }])).toBe('received');
  });
});

describe('broker conveniences', () => {
  it('offers Open client view as a real link in a new tab beside Copy personal link', () => {
    render(<FactFindApplicantPanel applicant={applicant()} compact />);
    expect(screen.getByRole('button', { name: 'Copy personal link' })).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Open client view' });
    expect(link).toHaveAttribute('href', '/fact-find/open/a1'); expect(link).toHaveAttribute('target', '_blank');
  });
  it('says the requested documents are loading until the checklist arrives', async () => {
    saved.find = null;
    render(<DealDocumentChecklist leadId="d9" isPreviewMode={false} />);
    expect(screen.getByTestId('deal-documents-loading').textContent).toContain('Loading requested documents…');
    await screen.findByTestId('deal-documents-empty');
    expect(screen.queryByTestId('deal-documents-loading')).toBeNull();
  });
});

import { requestsToSend } from '../../supabase/functions/_shared/factFindDocuments';
describe('Request Documents next to the fact-find checklist', () => {
  type Doc = { id: string; name: string; status: string; requested_at: string | null; files: unknown[] };
  const keys = list.map(i => i.key); const onChecklist = (d: Doc) => !!requestOnChecklist(d.name, keys);
  const docs: Doc[] = [
    { id: 'dup-new', name: 'Most recent payslip', status: 'pending', requested_at: null, files: [] },
    { id: 'dup-asked', name: '3 months — savings account', status: 'pending', requested_at: '2026-12-11T06:22:25Z', files: [] },
    { id: 'dup-flagged', name: 'Medicare card (current)', status: 'rejected', requested_at: '2026-12-01T00:00:00Z', files: [{}] },
    { id: 'dup-file', name: 'Previous payslip', status: 'uploaded', requested_at: '2026-12-01T00:00:00Z', files: [{}] },
    { id: 'own-new', name: 'Signed credit guide', status: 'pending', requested_at: null, files: [] },
    { id: 'own-asked', name: 'Gift letter', status: 'pending', requested_at: '2026-12-01T00:00:00Z', files: [] },
    { id: 'own-done', name: 'Birth certificate', status: 'approved', requested_at: '2026-12-01T00:00:00Z', files: [{}] },
  ];
  it('never sends a deal document that duplicates a checklist item and holds nothing, whether or not it was asked for before', () => {
    const send = requestsToSend(docs, onChecklist);
    expect(send.all.map(d => d.id)).toEqual(['dup-flagged', 'own-new', 'own-asked']);
    expect(send.fresh.map(d => d.id)).toEqual(['own-new']);
    expect(send.again.map(d => d.id)).toEqual(['dup-flagged', 'own-asked']);
    expect(send.fresh.length + send.again.length).toBe(send.all.length);
  });
  it('so the client upload page, which lists only requested documents, shows each ask once after a fresh request', () => {
    const fresh: Doc[] = docs.map(d => ({ ...d, requested_at: null, status: 'pending', files: [] }));
    const sent = new Set(requestsToSend(fresh, onChecklist).all.map(d => d.id));
    const portal = fresh.filter(d => sent.has(d.id));
    expect(portal.map(d => d.name)).toEqual(['Signed credit guide', 'Gift letter', 'Birth certificate']);
    expect(portal.some(onChecklist)).toBe(false);
  });
  it('sends everything outstanding when the deal has no fact-find checklist', () => {
    expect(requestsToSend(docs, () => false).all.map(d => d.id)).toEqual(['dup-new', 'dup-asked', 'dup-flagged', 'own-new', 'own-asked']);
  });
});

import { checklistDuplicates, loadChecklistDuplicates } from '../../supabase/functions/_shared/dealChecklist';
describe('duplicates of a checklist item on the client upload page, in reminders and on the boards', () => {
  const signed = { display_order: 0, signed_at: '2026-12-10T00:00:00Z', doc_id_type: 'licence', answers: { jobs: [{ type: 'payg' }] } };
  const finds = [{ deal_id: 'deal', doc_purpose: 'buying', fact_find_applicants: [signed] }, { deal_id: 'unsigned', doc_purpose: 'buying', fact_find_applicants: [{ ...signed, signed_at: null }] }];
  const people = [{ id: 'main', lead_id: 'deal', display_order: 0 }, { id: 'partner', lead_id: 'deal', display_order: 1 }, { id: 'u', lead_id: 'unsigned', display_order: 0 }];
  const isDuplicate = checklistDuplicates(finds, people);
  const asked = { lead_id: 'deal', applicant_id: 'main', name: 'Medicare card (current)', status: 'pending', requested_at: '2026-12-11T06:22:25Z', file_name: null, files: [] };
  it('leaves out a duplicate that holds nothing, even one requested before the fix, assigned or unassigned', () => {
    expect(isDuplicate(asked)).toBe(true);
    expect(isDuplicate({ ...asked, applicant_id: null })).toBe(true);
    expect(isDuplicate({ ...asked, requested_at: null })).toBe(true);
  });
  it('keeps a duplicate with a file or a broker action: uploaded, provided another way, flagged, approved or an MIR', () => {
    expect(isDuplicate({ ...asked, files: [{}] })).toBe(false);
    expect(isDuplicate({ ...asked, status: 'uploaded', file_name: 'Provided another way' })).toBe(false);
    expect(isDuplicate({ ...asked, status: 'rejected' })).toBe(false);
    expect(isDuplicate({ ...asked, status: 'approved' })).toBe(false);
    expect(isDuplicate({ ...asked, is_mir: true })).toBe(false);
  });
  it('keeps documents the checklist does not ask that person for', () => {
    expect(isDuplicate({ ...asked, name: 'Gift letter' })).toBe(false);
    expect(isDuplicate({ ...asked, applicant_id: 'partner' })).toBe(false);
    expect(isDuplicate({ ...asked, lead_id: 'unsigned', applicant_id: 'u' })).toBe(false);
    expect(isDuplicate({ ...asked, lead_id: 'no-fact-find' })).toBe(false);
    expect(isDuplicate({ ...asked, fact_find_item: 'medicare' })).toBe(false);
  });
  it('reads the deal fact finds and applicants, and drops nothing if that read fails', async () => {
    const table = (rows: unknown[]) => { const q: any = { select: () => q, in: () => Promise.resolve({ data: rows, error: null }) }; return q; };
    const ok = await loadChecklistDuplicates({ from: (name: string) => table(name === 'fact_finds' ? finds : people) }, ['deal']);
    expect(ok(asked)).toBe(true);
    const failing = { from: () => ({ select: () => ({ in: () => Promise.resolve({ data: null, error: new Error('down') }) }) }) };
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await loadChecklistDuplicates(failing, ['deal']))(asked)).toBe(false);
    spy.mockRestore();
  });
});
