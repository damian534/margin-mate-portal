// @vitest-environment happy-dom
// One upload page and one link per person, and lender due dates (Damian, 2 Jan 2027). Made-up data only; nothing is sent.
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
const calls: Record<string, unknown>[] = []; let portal: unknown = null;
vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth: { getUser: async () => ({ data: { user: null } }) }, from: vi.fn(), rpc: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('@/lib/factFindApi', () => ({ factFindCall: async (body: Record<string, unknown>) => { calls.push(body); return portal; } }));
import ClientPortal from '@/pages/ClientPortal';
import { DocumentCollectionPanel } from '@/components/factfind/DocumentCollectionPanel';
import { dealPageItems, factFindPersonFor, personDealDocuments } from '../../supabase/functions/_shared/personDocuments';
import { daysUntilDue, dueState, mirDueToday, mirReminder } from '../../supabase/functions/_shared/mirDue';
import { remindMirDue, type MirFile } from '../../supabase/functions/send-document-reminders/mir';
import { sampleDocuments } from './factFindSamples';
import { sortMir } from './mirRequests';
afterEach(cleanup);

const deal = [{ id: 'd-jordan', name: 'Jordan Dummy', email: 'jordan@example.com', display_order: 0 }, { id: 'd-riley', name: 'Riley Dummy', email: 'riley@example.com', display_order: 1 }, { id: 'd-pat', name: 'Pat Dummy', email: 'pat@example.com', display_order: 2 }];
const jordan = { id: 'f-jordan', name: 'Jordan Dummy', display_order: 0 }; const riley = { id: 'f-riley', name: 'Riley D', display_order: 1, source_applicant_id: 'd-riley' };
const docs = [{ id: 'a', applicant_id: 'd-jordan' }, { id: 'b', applicant_id: 'd-riley' }, { id: 'c', applicant_id: null }, { id: 'p', applicant_id: 'd-pat' }]; const ids = (rows: { id: string }[]) => rows.map(row => row.id);

describe('whose documents a personal page lists', () => {
  it('only their own; one saved against nobody is the main applicant’s, and nobody sees someone who is not on the fact find', () => {
    expect(ids(personDealDocuments(jordan, deal, docs))).toEqual(['a', 'c']); expect(ids(personDealDocuments(riley, deal, docs))).toEqual(['b']);
    expect(personDealDocuments({ id: 'x', name: 'Someone Else', display_order: 1 }, deal, docs)).toEqual([]);
  });
  it('an older link opens the page of the person it names, and never another’s', () => {
    expect(factFindPersonFor([jordan, riley], deal, 'd-riley')?.id).toBe('f-riley'); expect(factFindPersonFor([jordan, riley], deal, 'd-jordan')?.id).toBe('f-jordan');
    expect(factFindPersonFor([jordan, riley], deal, 'd-pat')).toBeNull(); expect(factFindPersonFor([jordan, riley], deal, 'not-on-this-deal')).toBeNull();
  });
  it('a document marked complete without a file counts as in, and a lender’s request is named plainly', () => {
    const made = dealPageItems([{ id: '1', name: 'Statements', status: 'uploaded', file_name: 'Completed via external link', files: [] }, { id: '2', name: 'Payslip', status: 'pending', section: 'Bank MIR', is_mir: true, files: [] }]);
    expect(made.uploads).toHaveLength(1); expect(made.uploads[0].files).toHaveLength(1); expect(made.items[1].section).toBe('For your lender');
  });
  it('the sample pages keep Jordan and Riley apart', () => {
    const names = (who: 'jordan' | 'riley') => JSON.stringify(sampleDocuments(who));
    for (const own of ['Car loan statement', 'Council rates notice', 'Trust deed', 'Updated payslip']) { expect(names('jordan')).toContain(own); expect(names('riley')).not.toContain(own); }
    for (const own of ['Gift letter', 'Visa grant notice', 'HECS']) { expect(names('riley')).toContain(own); expect(names('jordan')).not.toContain(own); }
  });
});
describe('an older upload link', () => {
  const open = (path: string) => { window.history.replaceState(null, '', path); return render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/client-portal/:token" element={<ClientPortal />} /></Routes></MemoryRouter>); };
  it('naming someone on the fact find opens their one page, with both lists and no answers', async () => {
    const page = sampleDocuments('riley'); portal = { ok: true, name: 'Riley Dummy', business: 'TEST Broker', documents: { ...page, items: [{ key: 'passport', group: 'id', name: 'Passport photo page', hint: '', section: 'Identity', multiple: false }] } };
    open('/client-portal/tok?view=documents&applicant=d-riley'); expect(await screen.findByText('Riley Dummy')).toBeVisible();
    expect(calls.at(-1)).toEqual({ action: 'portal_load', portal_token: 'tok', applicant: 'd-riley' });
    for (const name of ['Passport photo page', 'Gift letter', 'Latest HECS balance']) expect(screen.getByRole('heading', { name })).toBeVisible();
    expect(screen.queryByText('View your answers')).toBeNull(); expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
  });
  it('naming nobody keeps opening the main applicant’s, and says whose it is', async () => {
    const before = calls.length; vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ lead_id: 'x', lead_name: 'Jordan Dummy', documents: [] }) }));
    open('/client-portal/tok?view=documents'); expect(await screen.findByTestId('unnamed-link')).toHaveTextContent('This link opens Jordan Dummy’s documents. If that isn’t you, please ask your broker for your own link.'); expect(calls).toHaveLength(before);
  });
});

const NOW = new Date('2027-01-02T23:00:00Z'); // 10 am on Sunday 3 January in Melbourne
describe('lender due dates', () => {
  it('reads in plain words by the Melbourne date, and stops being urgent once everything is in', () => {
    expect(daysUntilDue('2027-01-03', NOW)).toBe(0);
    expect(['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05', '2027-01-06', null].map(due => { const state = dueState(due, NOW); return [state.key, state.label]; })).toEqual([['overdue', 'Overdue by 2 days'], ['overdue', 'Overdue by 1 day'], ['soon', 'Due today'], ['soon', 'Due tomorrow'], ['soon', 'Due in 2 days'], ['later', 'Due in 3 days'], ['none', 'No date']]);
    expect(dueState('2027-01-01', NOW, true).key).toBe('met');
  });
  it('sorts soonest first with no date last', () => {
    const rows = [['none', null, '9'], ['later', '2027-02-01', '1'], ['late', '2027-01-01', '2']].map(([id, dueDate, requestedAt]) => ({ id: id!, dueDate, requestedAt }));
    expect(ids(sortMir(rows, 'due'))).toEqual(['late', 'later', 'none']); expect(ids(sortMir(rows, 'newest'))).toEqual(['none', 'late', 'later']);
  });
  const file = (patch: Partial<MirFile['lead']> = {}, due: string | null = '2027-01-05', requested_at = '2026-12-20T01:00:00Z'): MirFile => ({ request: { id: 'm1', lender: 'Dummy Bank', due_date: due, requested_at }, lead: { id: 'lead', first_name: 'Jordan', last_name: 'Dummy', email: 'jordan@example.com', ...patch }, deal, brokerName: 'TEST Broker',
    docs: [{ name: 'Payslip', status: 'pending', applicant_id: 'd-jordan', mir_batch_id: 'm1' }, { name: 'HECS', status: 'rejected', rejection_reason: 'Old', applicant_id: 'd-riley', mir_batch_id: 'm1' }, { name: 'Done', status: 'uploaded', applicant_id: 'd-riley', mir_batch_id: 'm1' }, { name: 'Other request', status: 'pending', applicant_id: 'd-riley', mir_batch_id: 'm2' }] });
  const run = async (files: MirFile[]) => {
    const sent: { to: string; body: string; url: string; subject: string }[] = []; const claimed = new Set<string>(); const tally = { sent: 0, skipped: 0, errors: 0 };
    const go = () => remindMirDue(files, { now: () => NOW, claim: async row => { const key = JSON.stringify(row); if (claimed.has(key)) return null; claimed.add(key); return key; }, link: async (_, who) => ({ url: `https://x.example/${who}`, drop: async () => undefined }), send: async email => { sent.push(email); return { ok: true, id: '1' }; }, finish: async () => undefined, note: async () => undefined }, tally);
    await go(); await go(); return sent;
  };
  it('two days before, each person still owing something gets one email with only their own documents, and a second run sends nothing', async () => {
    const sent = await run([file()]); expect(sent.map(email => [email.to, email.url])).toEqual([['jordan@example.com', 'https://x.example/d-jordan'], ['riley@example.com', 'https://x.example/d-riley']]);
    expect(sent[0].body).toContain('• Payslip'); expect(sent[0].body).not.toContain('HECS'); expect(sent[1].body).toContain('• HECS — needs re-upload: Old'); expect(sent[1].body).not.toMatch(/Payslip|Done|Other request/);
  });
  it('sends nothing with no date, on other days, on the day it was asked for, when everything is in, or when reminders are off or the file is closed', async () => {
    for (const one of [file({}, null), file({}, '2027-01-04'), file({}, '2027-01-02'), file({}, '2027-01-05', '2027-01-02T20:00:00Z'), file({ doc_reminders_paused: true }), file({ status: 'Lost' }), { ...file(), docs: [] }]) expect(await run([one])).toEqual([]);
    expect(mirDueToday(file({}, '2027-01-03').request, file().docs, file().lead, deal, NOW)?.daysLeft).toBe(0);
  });
  it('uses these exact words', () => {
    const ask = { firstName: 'Jordan', lender: 'Dummy Bank', due: '2027-01-05', documents: ['Payslip'], brokerName: 'TEST Broker' };
    expect(mirReminder({ ...ask, daysLeft: 2 })).toMatchObject({ subject: 'Reminder: documents for Dummy Bank due Tuesday 5 January 2027', body: expect.stringContaining('A quick reminder that Dummy Bank needs the following by Tuesday 5 January 2027 to keep your application moving:') });
    expect(mirReminder({ ...ask, daysLeft: 0 })).toMatchObject({ subject: 'Due today: documents for Dummy Bank', body: expect.stringContaining('Dummy Bank needs the following by today, Tuesday 5 January 2027, to keep your application moving:') });
  });
  it('can be changed on the MIR tab, which re-sorts, without touching client documents', async () => {
    const seen = vi.fn(); render(<QueryClientProvider client={new QueryClient()}><DocumentCollectionPanel view="mir" leadId="sample-lead-ob-11" isPreviewMode primaryApplicantName="Jordan Joint (Sample)" primaryApplicantEmail="sample.ob11@example.com">{given => { seen(given); return null; }}</DocumentCollectionPanel></QueryClientProvider>);
    const order = () => screen.getAllByTestId('mir-request').map(card => [card.dataset.lender, card.dataset.due]); await waitFor(() => expect(order()).toEqual([['Sample Credit Union', 'overdue'], ['Sample Bank', 'soon'], ['Sample Mutual', 'later'], ['Sample Building Society', 'none']]));
    fireEvent.click(screen.getByRole('button', { name: 'Change due date for Sample Mutual' })); fireEvent.change(screen.getByLabelText('Due date for Sample Mutual'), { target: { value: '2020-01-01' } }); fireEvent.click(within(screen.getAllByTestId('mir-request')[2]).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(order()[0]).toEqual(['Sample Mutual', 'overdue'])); expect(seen.mock.calls.at(-1)![0].docs).toHaveLength(3);
  });
});
