// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const api = vi.hoisted(() => ({ prepare: vi.fn(), send: vi.fn(), joint: vi.fn() }));
vi.mock('@/lib/connectEmailApi', () => ({ ConnectEmailError: class extends Error { constructor(message: string, public sent: boolean | null = false) { super(message); } }, prepareConnectEmail: api.prepare, sendConnectEmail: api.send, sendJointRequest: api.joint }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'test' } } }) } } }));
import { ConnectEmailComposer } from '@/components/ConnectEmailComposer';
import { DocumentSendDialog, type DocumentSend } from '@/components/factfind/DocumentSendDialog';

const one = { applicantId: 'a1', name: 'Testone Dummy', firstName: 'Testone', email: 'applicant1@example.com' as string | null, badEmail: null as string | null, linkActive: true, lastEmailedAt: null };
const two = { ...one, applicantId: 'a2', name: 'Testtwo Dummy', firstName: 'Testtwo', email: 'applicant2@example.com', linkActive: false };
const context = { from: 'TEST <notifications@margin.com.au>', replyTo: null, clientEmail: one.email, clientFirstName: 'Testone', brokerName: 'TEST Broker', linkAvailable: true, recipients: [one, two], notOnFactFind: [] as string[] };
const open = (props: Partial<Parameters<typeof ConnectEmailComposer>[0]> = {}) => { const onOpenChange = vi.fn(); render(<ConnectEmailComposer open onOpenChange={onOpenChange} kind="document_request" clientName="Testone Dummy" target={{ factFindId: 'f' }} items={[]} documents={[{ applicantId: 'a1', labels: ['Medicare card'] }, { applicantId: 'a2', labels: ['Most recent payslip'] }]} {...props} />); return onOpenChange; };
const warnings = () => screen.queryAllByTestId('recipient-warning').map(node => node.textContent);
beforeEach(() => { vi.clearAllMocks(); api.prepare.mockResolvedValue(context); }); afterEach(cleanup);

describe('joint request dialog', () => {
  it('names everyone in both views and previews each applicant’s own email', async () => {
    open(); const list = await screen.findByTestId('joint-recipients');
    for (const text of ['Testone Dummy', 'applicant1@example.com', 'Testtwo Dummy', 'applicant2@example.com', 'a personal link is created']) expect(list.textContent).toContain(text);
    expect(screen.getByTestId('email-preview').textContent).toContain('Hi Testone,'); fireEvent.click(screen.getByRole('button', { name: 'Testtwo Dummy' }));
    expect(screen.getByTestId('email-preview').textContent).toContain('Hi Testtwo,'); expect(screen.getByTestId('email-preview').textContent).toContain('Most recent payslip'); expect(screen.getByTestId('email-preview').textContent).not.toContain('Medicare');
    fireEvent.click(screen.getByTestId('review-send')); const confirm = screen.getByTestId('confirm-to').textContent; for (const text of ['Testone Dummy', 'applicant1@example.com', 'Testtwo Dummy', 'applicant2@example.com']) expect(confirm).toContain(text);
    fireEvent.click(screen.getByRole('button', { name: 'Testone Dummy' })); expect(screen.getByTestId('email-preview').textContent).toContain('Hi Testone,'); expect(api.joint).not.toHaveBeenCalled();
  });
  it('warns by name, in both views, about a missing or invalid address and anyone not on the fact find', async () => {
    api.prepare.mockResolvedValue({ ...context, recipients: [one, { ...two, email: null }], notOnFactFind: ['Testthree Dummy'] }); open(); await screen.findByTestId('joint-recipients');
    expect(warnings()).toEqual([expect.stringMatching(/^Testtwo Dummy has no email address saved, so they will not receive this request/), expect.stringMatching(/^Testthree Dummy is on this deal but not on the fact find/)]);
    fireEvent.click(screen.getByTestId('review-send')); expect(warnings()).toHaveLength(2); cleanup();
    api.prepare.mockResolvedValue({ ...context, recipients: [one, { ...two, email: null, badEmail: 'two@' }] }); open(); await screen.findByTestId('joint-recipients'); expect(warnings()[0]).toContain('not valid (two@)');
  });
  it('shows who failed, saves once, and retries only them with the same attempt', async () => {
    api.joint.mockResolvedValueOnce([{ applicantId: 'a1', status: 'sent', logged: true }, { applicantId: 'a2', status: 'failed', error: 'Rejected' }]).mockResolvedValueOnce([{ applicantId: 'a2', status: 'sent', logged: true }]);
    const beforeSend = vi.fn(async () => true); const onSent = vi.fn(); const onOpenChange = open({ beforeSend, onSent }); await screen.findByTestId('joint-recipients'); fireEvent.click(screen.getByTestId('review-send')); fireEvent.click(screen.getByTestId('confirm-send'));
    expect((await screen.findByTestId('send-failure')).textContent).toContain('Not sent to Testtwo Dummy'); expect(screen.getAllByTestId('recipient').map(node => node.getAttribute('data-status'))).toEqual(['sent', 'failed']);
    expect(screen.queryByText('Back to edit')).toBeNull(); expect(onOpenChange).not.toHaveBeenCalled(); expect(screen.getByTestId('confirm-send').textContent).toContain('Retry Testtwo Dummy');
    fireEvent.click(screen.getByTestId('confirm-send')); await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false, true));
    const [first, second] = api.joint.mock.calls.map(call => call[1]); expect(first.messages.map((row: { applicantId: string }) => row.applicantId)).toEqual(['a1', 'a2']); expect(second.messages.map((row: { applicantId: string }) => row.applicantId)).toEqual(['a2']);
    expect(second.attemptId).toBe(first.attemptId); expect(second.notEmailing).toEqual(['a1']); expect(beforeSend).toHaveBeenCalledTimes(1); expect(onSent).toHaveBeenCalledTimes(1);
  });
  it('keeps the one-address dialog for a single applicant', async () => {
    api.prepare.mockResolvedValue({ ...context, recipients: [one] }); open({ items: ['Medicare card'] }); expect(((await screen.findByLabelText('To')) as HTMLInputElement).value).toBe('applicant1@example.com'); expect(screen.queryByTestId('joint-recipients')).toBeNull(); expect(warnings()).toEqual([]);
  });
});

describe('deal document request dialog', () => {
  const copy = (id: string, name: string, email: string | null) => ({ id, name, email, count: 1, docIds: [`doc-${id}`], payload: { lead_id: 'l', applicant_id: id } });
  const request: DocumentSend = { title: 'Send?', sender: 'send-fact-find', copies: [copy('d1', 'Testone Dummy', 'applicant1@example.com'), copy('d2', 'Testtwo Dummy', 'applicant2@example.com'), copy('d3', 'Testthree Dummy', null)] };
  it('previews and sends each separately, warns about no address, and retries only the failure', async () => {
    let fail = true; const posts: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: { body: string }) => { const body = JSON.parse(init.body); posts.push(body); if (!body.preview && body.applicant_id === 'd2' && fail) return new Response(JSON.stringify({ error: 'Failed to send email' }), { status: 500 }); return new Response(JSON.stringify(body.preview ? { to: body.recipient_email, name: body.applicant_id, subject: `S-${body.applicant_id}`, html: '<p>x</p>' } : { success: true })); }));
    const onResult = vi.fn(); const onClose = vi.fn(); render(<DocumentSendDialog send={request} sample={false} onClose={onClose} onResult={onResult} />);
    await screen.findByText(/S-d1/); expect(warnings()).toEqual(['Testthree Dummy has no valid email address saved, so they will not receive this request.']); expect(posts.every(body => body.preview)).toBe(true);
    fireEvent.click(screen.getByTestId('request-documents-go')); await waitFor(() => expect(within(screen.getByTestId('recipient-list')).getByText(/Not sent/)).toBeTruthy()); await waitFor(() => expect(onResult).toHaveBeenCalledTimes(1));
    expect(onResult.mock.calls[0][2].map((row: { id: string }) => row.id)).toEqual(['d1']); expect(onClose).not.toHaveBeenCalled();
    fail = false; await waitFor(() => expect((screen.getByTestId('request-documents-go') as HTMLButtonElement).disabled).toBe(false)); fireEvent.click(screen.getByTestId('request-documents-go')); await waitFor(() => expect(onClose).toHaveBeenCalled());
    const sends = posts.filter(body => !body.preview); expect(sends.map(body => body.applicant_id)).toEqual(['d1', 'd2', 'd2']); expect(new Set(sends.map(body => body.attempt_id)).size).toBe(1); vi.unstubAllGlobals();
  });
});
