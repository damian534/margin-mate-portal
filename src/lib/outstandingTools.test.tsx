// @vitest-environment happy-dom
// Not needed / Restore, Resend link, Send what's outstanding, Copy link and the outstanding summary (Damian, 2 Jan 2027).
// Made-up sample people only; nothing is saved or sent.
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), invoke: vi.fn(), from: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { ...mocks, functions: { invoke: mocks.invoke }, auth: { getUser: async () => ({ data: { user: null } }) } } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
import { DocumentCollectionPanel } from '@/components/factfind/DocumentCollectionPanel';
import { DealDocumentChecklist } from '@/components/standalone-fact-find/DealDocumentChecklist';
import { FactFindDocuments } from '@/components/standalone-fact-find/FactFindDocuments';
import { applyDocWaiver, clientDocState } from './brokerDocuments';
import { applicantDocuments, auditTrail } from './factFindBroker';
import { dealDocuments } from './dealProgress';
import { outstandingDocuments } from '../../supabase/functions/_shared/factFindChase';
import { documentUpdates } from '../../supabase/functions/_shared/documentUpdates';
import { SECURE_LINK, outstandingBody } from '../../supabase/functions/_shared/connectEmail';
import { handleConnectEmail, type Deps, type EmailContext } from '../../supabase/functions/send-connect-email/handler';
import { sampleFactFinds } from './factFindSamples';

const copied: string[] = []; const joint = () => sampleFactFinds().find(find => find.id === 'sample-11')!;
beforeEach(() => { copied.length = 0; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { copied.push(text); } } }); });
afterEach(() => { expect(mocks.rpc).not.toHaveBeenCalled(); expect(mocks.invoke).not.toHaveBeenCalled(); cleanup(); vi.clearAllMocks(); });
const show = () => render(<QueryClientProvider client={new QueryClient()}><DocumentCollectionPanel leadId="sample-lead-ob-11" isPreviewMode primaryApplicantName="Jordan Joint (Sample)" primaryApplicantEmail="sample.ob11@example.com">{deal => <DealDocumentChecklist leadId="sample-lead-ob-11" isPreviewMode deal={deal} />}</DocumentCollectionPanel></QueryClientProvider>);
type Person = { name: string; rejected: { document: string; what_to_fix: string }[]; still_to_upload: { document: string }[]; counts: Record<string, number>; lender_requests: unknown[] };
const data = () => JSON.parse(screen.getByTestId('outstanding-data').textContent!) as { outstanding_total: number; people: Person[] };
const section = (name: string) => within(screen.getAllByTestId('deal-documents-applicant').find(el => el.dataset.person === name)!); const RILEY = 'Riley Joint (Sample)'; const JORDAN = 'Jordan Joint (Sample)';
const card = (name: string, doc: string) => within(section(name).getByRole('heading', { name: doc }).closest('li')!);

describe('not needed', () => {
  const key = 'payslip_recent'; const item = (find = joint()) => applicantDocuments(find.fact_find_applicants[1], find.doc_purpose)!.lines.find(line => line.item.key === key)!.item;
  it('leaves the client’s list, reminders, emails and the total, and comes back when restored', () => {
    const before = joint(); const after = applyDocWaiver(before, 'sample-a12', item(), false, 'Self-employed, no payslips', 'Sample Broker'); const back = applyDocWaiver(after, 'sample-a12', item(), true, '', 'Sample Broker');
    const state = (find: typeof before) => { const person = find.fact_find_applicants[1]; return { total: dealDocuments(find).total, chased: JSON.stringify(outstandingDocuments(find as never)).includes('Most recent payslip'), emailed: documentUpdates(person, find.doc_purpose, true).lines.some(line => line.key === key) }; };
    const jordan = (find: typeof before) => outstandingDocuments({ ...find, fact_find_applicants: [find.fact_find_applicants[1]] } as never).flatMap(person => person.names).includes('Most recent payslip');
    expect(jordan(before)).toBe(true); expect(jordan(after)).toBe(false); expect(jordan(back)).toBe(true);
    expect(state(after)).toMatchObject({ total: state(before).total - 1, emailed: false }); expect(state(back)).toEqual(state(before));
    expect(auditTrail(back).map(event => event.text)).toEqual(expect.arrayContaining([expect.stringContaining('Marked as not needed: Most recent payslip — Riley Joint (Sample) · Reason: Self-employed, no payslips — by Sample Broker'), expect.stringContaining('Needed again: Most recent payslip')]));
  });
  it('photo ID goes as one, and an approved part keeps counting', () => {
    const find = joint(); const photo = applicantDocuments(find.fact_find_applicants[1], find.doc_purpose)!.lines.find(line => line.item.key === 'passport')!.item;
    const after = applyDocWaiver(find, 'sample-a12', photo, false, 'x', 'y').fact_find_applicants[1]; expect(Object.keys(after.doc_waived!).sort()).toEqual(['licence_back', 'licence_front', 'passport', 'photo_id']);
  });
  it('simply is not on the client’s page: no mention, and nothing that reads as a problem', () => {
    const find = applyDocWaiver(joint(), 'sample-a12', item(), false, 'Private staff reason', 'Sample Broker'); const person = find.fact_find_applicants[1];
    const page = render(<FactFindDocuments demo answers={person.answers as never} signed={{ name: null, at: '2027-01-01T00:00:00Z' }} business="TEST" initial={clientDocState(find, person) as never} team={[]} onDemoChange={() => undefined} onRestartDemo={() => undefined} />);
    expect(screen.queryByText('Most recent payslip')).toBeNull(); expect(screen.getByText('Previous payslip')).toBeVisible(); expect(page.container.textContent).not.toMatch(/Private staff reason|Not needed|waived/i);
  });
  it('needs a reason, then updates the lists, the summary and the history together, on either kind of document', async () => {
    show(); await screen.findAllByTestId('person-actions'); const before = data(); const count = () => Number(screen.getByTestId('outstanding-overview').dataset.count);
    expect(before.outstanding_total).toBe(count());
    for (const doc of ['Most recent payslip', 'Gift letter']) {
      const total = count(); fireEvent.click(card(RILEY, doc).getByRole('button', { name: `More for ${doc}` })); fireEvent.click(await screen.findByRole('button', { name: 'Not needed' }));
      const dialog = await screen.findByTestId('not-needed-dialog'); fireEvent.click(within(dialog).getByRole('button', { name: 'Mark as not needed' })); expect(within(dialog).getByRole('alert')).toBeVisible(); expect(count()).toBe(total);
      fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: `TEST reason ${doc}` } }); fireEvent.click(within(dialog).getByRole('button', { name: 'Mark as not needed' }));
      await waitFor(() => expect(count()).toBe(total - 1)); expect(JSON.stringify(data().people[1])).not.toContain(doc); expect(card(RILEY, doc).getByTestId('waiver-reason').textContent).toContain(`TEST reason ${doc}`);
      expect(screen.getByTestId('deal-documents-history').textContent).toContain(`Marked as not needed: ${doc} — ${RILEY} · Reason: TEST reason ${doc}`);
      fireEvent.click(card(RILEY, doc).getByRole('button', { name: 'Restore requirement' })); await waitFor(() => expect(count()).toBe(total)); expect(JSON.stringify(data().people[1])).toContain(doc);
    }
    expect(data()).toEqual(before); expect(card(JORDAN, 'Medicare card').queryByRole('button', { name: 'More for Medicare card' })).toBeTruthy();
    fireEvent.click(card(JORDAN, 'Medicare card').getByRole('button', { name: 'More for Medicare card' })); await screen.findByTestId('document-more'); expect(screen.queryByRole('button', { name: 'Not needed' })).toBeNull();
  }, 20_000);
});

describe('what is outstanding, as data and words', () => {
  it('matches the screen for each person, keeps lender requests apart, and carries no file, link or contact detail', async () => {
    show(); await screen.findAllByTestId('person-actions');
    for (const person of data().people) {
      for (const group of ['rejected', 'still_to_upload']) { const shown = screen.getAllByTestId('outstanding-group').find(el => el.dataset.person === person.name && el.dataset.group === group)!; expect(Number(shown.dataset.count)).toBe(person.counts[group]); }
      for (const [key, name] of [['awaiting_check', 'Awaiting check'], ['approved', 'Approved']]) expect(Number(section(person.name).getByRole('region', { name }).dataset.count)).toBe(person.counts[key]);
      expect(person.lender_requests.length).toBeGreaterThan(0);
    }
    expect(data().people[1].rejected[0].what_to_fix).toContain('blurry'); expect(screen.getByTestId('outstanding-data').textContent).not.toMatch(/@|https?:|\.pdf/);
    fireEvent.click(screen.getByTestId('copy-summary')); await waitFor(() => expect(copied).toHaveLength(1));
    for (const person of data().people) for (const doc of [...person.rejected, ...person.still_to_upload]) expect(copied[0]).toContain(`• ${doc.document}`);
    expect(copied[0]).toContain('to fix: The photo is blurry');
  });
  it('copy link gives that person’s own page and sends nothing', async () => {
    show(); await screen.findAllByTestId('person-actions'); fireEvent.click(screen.getByRole('button', { name: `Copy ${RILEY}’s link` })); await waitFor(() => expect(copied[0]).toContain('/fact-find/preview-partner#documents'));
  });
});

describe('resend link and send what’s outstanding', () => {
  it.each([['outstanding', `Send ${RILEY} what’s outstanding`, 'What we still need from you'], ['link', `Resend ${RILEY}’s link`, 'Your secure upload link']])('%s previews one email to that person with everything they owe; cancel changes nothing', async (_kind, button, subject) => {
    show(); await screen.findAllByTestId('person-actions'); const before = screen.getByTestId('outstanding-data').textContent;
    fireEvent.click(screen.getByRole('button', { name: button })); const dialog = await screen.findByTestId('re-request-dialog'); const preview = await within(dialog).findByTestId('re-request-preview');
    expect(preview.textContent).toContain('riley.sample@example.com'); expect(preview.textContent).toContain(subject); const riley = data().people[1];
    for (const doc of [...riley.rejected, ...riley.still_to_upload]) expect(preview.textContent).toContain(doc.document);
    expect(preview.textContent).toContain('what to fix: The photo is blurry'); expect(preview.textContent).not.toMatch(/Trust deed|Medicare|Latest HECS/); expect(preview.textContent!.split('Upload your documents securely')).toHaveLength(2);
    expect(within(dialog).getByTestId('re-request-send').textContent).toContain('Send 1 email');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' })); await waitFor(() => expect(screen.queryByTestId('re-request-dialog')).toBeNull());
    expect(screen.getByTestId('outstanding-data').textContent).toBe(before); expect(screen.getByTestId('deal-documents-history').textContent).not.toContain(subject);
  });
  it('words both with one link, and leaves out an empty group', () => {
    for (const purpose of ['link', 'outstanding'] as const) { const body = outstandingBody({ purpose, firstName: 'Riley Dummy', fix: [], waiting: ['Gift letter'], brokerName: 'TEST' }); expect(body.split(SECURE_LINK)).toHaveLength(2); expect(body).not.toContain('better copy'); expect(body).toContain('• Gift letter'); }
  });
  it('the server writes it, refuses a list that has changed, and sends one recorded email only when confirmed', async () => {
    const FIND = '11111111-1111-4111-8111-111111111111'; const WHO = '22222222-2222-4222-8222-222222222222'; const ATTEMPT = '33333333-3333-4333-8333-333333333333'; const DOC = '44444444-4444-4444-8444-444444444444';
    const person = { signed_at: '2027-01-01T00:00:00Z', doc_mode: 'manual', doc_request: { items: ['medicare', 'payslip_recent'] }, doc_updates: { medicare: { at: '2027-01-01T00:00:00Z' } }, document_requests: [{ fact_find_item: 'medicare', status: 'rejected', rejection_reason: 'Expired', document_request_files: [{ id: 'f' }] }] };
    const context = { leadId: FIND, factFindId: FIND, clientEmail: null, clientFirstName: null, link: null, recipients: [{ applicantId: WHO, name: 'Riley Dummy', firstName: 'Riley', primary: false, email: 'riley@example.com', badEmail: null, link: { factFindId: FIND, applicantId: WHO, expiresAt: null }, lastEmailedAt: null, updates: documentUpdates(person), updatesAskingDeclined: documentUpdates(person, null, true), dealDocuments: [{ id: DOC, name: 'Gift letter', status: 'pending' }] }] } as EmailContext;
    const send = vi.fn(async (_email: { to: string; subject: string; html: string }) => ({ ok: true as const, id: 'TEST' })); const record = vi.fn(async (_entry: unknown) => true); const mintLink = vi.fn(async () => ({ id: 'l', url: 'https://example.com/fact-find/TEST', created: true }));
    const deps = { caller: async () => ({ id: 'u', email: 'broker@example.com', name: 'TEST Broker', roles: ['broker'] }), context: async () => context, mintLink, dropLink: async () => undefined, send, markSent: async () => undefined, record } as Deps;
    const base = { fact_find_id: FIND, applicant_id: WHO, items: ['medicare', 'payslip_recent'], deal_documents: [DOC], purpose: 'outstanding' };
    const preview = await handleConnectEmail({ ...base, action: 'update_preview' }, deps); const body = preview.body.body as string;
    expect(body).toContain('• Medicare card — what to fix: Expired'); expect(body).toContain('• Most recent payslip'); expect(body).toContain('• Gift letter'); expect(send).not.toHaveBeenCalled(); expect(mintLink).not.toHaveBeenCalled();
    expect((await handleConnectEmail({ ...base, items: ['medicare'], action: 'update_preview' }, deps)).status).toBe(409);
    const sent = await handleConnectEmail({ ...base, action: 'update_send', to: 'riley@example.com', body, attempt_id: ATTEMPT }, deps);
    expect(sent.status).toBe(200); expect(send).toHaveBeenCalledTimes(1); expect(send.mock.calls[0][0]).toMatchObject({ to: 'riley@example.com', subject: 'What we still need from you — Margin Connect' }); expect(send.mock.calls[0][0].html.match(/href=/g)).toHaveLength(1);
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ actor: 'u', to: 'riley@example.com', recipientName: 'Riley Dummy' }));
  });
});
