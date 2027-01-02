// @vitest-environment happy-dom
// The lender pack (Damian, 2 Jan 2027): approved documents only, named and in order, checked before download. Made-up people only.
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import JSZip from 'jszip';
const mocks = vi.hoisted(() => ({ from: vi.fn(), invoke: vi.fn(), rpc: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: mocks.from, rpc: mocks.rpc, functions: { invoke: mocks.invoke }, auth: { getUser: async () => ({ data: { user: null } }) } } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
import { DocumentCollectionPanel } from '@/components/factfind/DocumentCollectionPanel';
import { DealDocumentChecklist } from '@/components/standalone-fact-find/DealDocumentChecklist';
import { checklistText, lenderPack, packName, packNote, type PackDocument } from './lenderPack';
import { makeLenderPack, stillApproved } from './lenderPackZip';
import type { DocumentPerson } from './documentPeople';

const people: DocumentPerson[] = [{ key: 'j', name: 'Jordan Joint (Sample)', primary: true }, { key: 'r', name: 'Riley Joint (Sample)', primary: false }];
const file = (id: string, at = '2026-12-20T01:00:00Z', name = `${id}.pdf`, size: number | null = null) => ({ id, name, path: `sample/${id}`, size, uploadedAt: at });
const doc = (id: string, patch: Partial<PackDocument> = {}): PackDocument => ({ id, requestId: id, owner: 'j', name: id, group: 'Other', status: 'checked', files: [file(id)], ...patch });
const names = (docs: PackDocument[], options = {}) => lenderPack(people, docs, options).entries.map(entry => entry.fileName);
const card = { mir: { lender: 'Sample Bank', requestedAt: '2026-12-21T01:00:00Z', due: '2027-01-05' } };
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('what goes in', () => {
  it('takes approved documents only, grouped by person and ordered ID, income, bank statements, property, other, then lender requests', () => {
    expect(names([doc('Gift letter'), doc('Letter', card), doc('Rates notice', { group: 'Property' }), doc('Savings', { group: 'Bank Statements' }), doc('Payslip', { group: 'Income' }), doc('Passport', { group: 'Identity', owner: 'r' }), doc('Licence', { group: 'Identity' }),
      doc('Rejected', { status: 'reupload' }), doc('Waiting', { status: 'awaiting_check' }), doc('To come', { status: 'not_uploaded', files: [] }), doc('Waived', { status: 'waived' })]))
      .toEqual(['01_Jordan_Licence.pdf', '02_Jordan_Payslip.pdf', '03_Jordan_Savings.pdf', '04_Jordan_Rates_notice.pdf', '05_Jordan_Gift_letter.pdf', '06_Jordan_MIR_Sample_Bank_Letter.pdf', '07_Riley_Passport.pdf']);
  });
  it('includes every approved file in order, and leaves out the copies rejected before the approved one', () => {
    const files = [file('b', '2026-12-22T01:02:00Z', 'b.JPG'), file('a', '2026-12-22T01:00:00Z', 'a.pdf'), file('old', '2026-12-18T01:00:00Z')];
    const pack = lenderPack(people, [doc('Payslip', { files, replacedBefore: '2026-12-19T01:00:00Z' })]);
    expect(pack.entries.map(entry => [entry.file.id, entry.fileName])).toEqual([['a', '01_Jordan_Payslip_1of2.pdf'], ['b', '02_Jordan_Payslip_2of2.JPG']]); expect(pack.older).toEqual([{ person: people[0].name, document: 'Payslip', count: 1 }]); expect(pack.entries[0].check).toBe(false);
    // No rejection on record but sent days apart: staff are shown them and can leave one out.
    expect(lenderPack(people, [doc('Payslip', { files })]).entries.every(entry => entry.check)).toBe(true); expect(names([doc('Payslip', { files })], { without: ['old'] })).toHaveLength(2);
  });
  it('puts a file sent for both a document and the lender in once, for that person only, and lets the contents decide', () => {
    const same = (id: string) => [file(id, undefined, 'slip.pdf', 900)]; const docs = [doc('Payslip', { files: same('1') }), doc('Updated payslip', { ...card, files: same('2') }), doc('Theirs', { ...card, owner: 'r', files: same('3') })];
    const pack = lenderPack(people, docs); expect(pack.entries.map(entry => entry.document)).toEqual(['Payslip', 'Theirs']); expect(pack.entries[0].alsoFor[0]).toContain('Updated payslip (MIR — Sample Bank');
    expect(names(docs, { prints: new Map([['1', 'x'], ['2', 'y'], ['3', 'z']]) })).toHaveLength(3); expect(names(docs, { prints: new Map([['1', 'x'], ['2', 'x'], ['3', 'z']]) })).toHaveLength(2);
  });
  it('makes safe names, and tells two people with one first name apart', () => {
    expect(names([doc("Zoë’s ../licence: front?", { files: [file('x', undefined, 'IMG 1.final.jpeg')] })])).toEqual(['01_Jordan_Zoes_licence_front.jpeg']);
    const twins = [people[0], { ...people[1], name: 'Jordan Other' }]; expect(lenderPack(twins, [doc('ID'), doc('ID', { owner: 'r' })]).entries.map(entry => entry.fileName)).toEqual(['01_Jordan_Joint_Sample_ID.pdf', '02_Jordan_Other_ID.pdf']);
    expect(packName(people, new Date('2027-01-01T14:00:00Z'))).toBe('Jordan_Joint_Sample_lender_pack_2027-01-02.zip');
  });
  it('lists what is missing by reason, lender requests apart, and says when an approval has no file', () => {
    const pack = lenderPack(people, [doc('Payslip', { status: 'reupload', reason: 'Cut off' }), doc('Bank', { files: [] }), doc('Insurance', { ...card, status: 'not_uploaded', files: [] }), doc('Visa', { status: 'waived', waiver: { at: '', reason: 'Citizen' } })]);
    expect(pack).toMatchObject({ entries: [], incomplete: true, missing: [{ document: 'Payslip', status: 'rejected', note: 'Cut off' }], noFile: [{ document: 'Bank' }], mirMissing: [{ document: 'Insurance', note: 'due 5 Jan 2027' }], notNeeded: [{ document: 'Visa', reason: 'Citizen' }] });
    const words = checklistText(pack, { client: 'Jordan' }); expect(words).toContain('INCOMPLETE: 1 requested document not approved yet, 1 lender request item outstanding, 1 approved document with no file in Connect.'); expect(words).toContain('Visa | Citizen');
    expect(lenderPack(people, [doc('ID')]).incomplete).toBe(false); expect(packNote(lenderPack(people, [doc('ID')]))).toBe('📄 Lender pack downloaded: 1 approved file (Jordan Joint (Sample) 1). Nothing outstanding. Nothing was sent by Connect.');
  });
});

describe('making it', () => {
  const make = (read: (f: { id: string }) => Promise<Blob>, skipUnread = false) => makeLenderPack({ people, documents: [doc('ID'), doc('Payslip')], without: [], client: 'Jordan', read, skipUnread });
  it('makes nothing when a file cannot be read, unless told to go on, and then says so in the checklist', async () => {
    const read = async (f: { id: string }) => { if (f.id === 'ID') throw new Error('gone'); return new Blob(['hello']); };
    const stopped = await make(read); expect('failed' in stopped && stopped.failed.map(entry => entry.document)).toEqual(['ID']);
    const made = await make(read, true); if ('failed' in made) throw new Error('not made'); const zip = await JSZip.loadAsync(await made.blob.arrayBuffer());
    expect(Object.keys(zip.files)).toEqual(['00_Checklist.txt', '01_Jordan_Payslip.pdf']); expect(await zip.file('01_Jordan_Payslip.pdf')!.async('string')).toBe('hello'); expect(await zip.file('00_Checklist.txt')!.async('string')).toContain('COULD NOT BE READ, LEFT OUT (1)');
    expect('failed' in await make(async () => { throw new Error('none'); }, true)).toBe(true);
  });
  it('stops when a document was rejected or removed after the window opened', async () => {
    const answer = (rows: unknown[]) => mocks.from.mockReturnValue({ select: () => ({ in: async () => ({ data: rows, error: null }) }) }); const { entries } = lenderPack(people, [doc('ID')]); const row = { id: 'ID', status: 'approved', removed_at: null, superseded_at: null };
    answer([row]); expect(await stillApproved(entries)).toBe(true); answer([{ ...row, status: 'rejected' }]); expect(await stillApproved(entries)).toBe(false); answer([{ ...row, removed_at: 'x' }]); expect(await stillApproved(entries)).toBe(false); answer([]); expect(await stillApproved(entries)).toBe(false);
  });
});

it('on the sample deal, holds exactly the four approved documents, opens from the MIR tab too, and cancelling downloads nothing', async () => {
  const made = vi.spyOn(URL, 'createObjectURL');
  const panel = (view: 'documents' | 'mir') => <QueryClientProvider client={new QueryClient()}><DocumentCollectionPanel view={view} leadId="sample-lead-ob-11" isPreviewMode primaryApplicantName="Jordan Joint (Sample)" primaryApplicantEmail="sample.ob11@example.com">{deal => <DealDocumentChecklist leadId="sample-lead-ob-11" isPreviewMode deal={deal} />}</DocumentCollectionPanel></QueryClientProvider>;
  for (const [view, button] of [['documents', 'lender-pack-button'], ['mir', 'mir-lender-pack-button']] as const) {
    render(panel(view)); await screen.findByTestId('documents-view'); fireEvent.click(screen.getByTestId(button)); const pack = within(await screen.findByTestId('lender-pack'));
    expect(pack.getAllByTestId('pack-file').map(row => row.dataset.file)).toEqual(['01_Jordan_Passport_photo_page.pdf', '02_Jordan_Medicare_card.pdf', '03_Riley_Medicare_card.pdf', '04_Riley_MIR_Sample_Building_Society_Credit_card_closure_letter.pdf']);
    const missing = (status: string) => pack.getAllByTestId('pack-missing-item').filter(row => row.dataset.status === status).map(row => row.dataset.document);
    expect(missing('rejected')).toEqual(['Most recent payslip', 'Car loan statement', 'Passport photo page']); expect(missing('awaiting_check')).toEqual(['Previous payslip', 'Council rates notice', 'Updated payslip (last 4 weeks)']); expect(pack.getByTestId('pack-mir-missing').dataset.count).toBe('4'); expect(pack.getByTestId('pack-incomplete')).toBeInTheDocument();
    fireEvent.click(pack.getByRole('button', { name: 'Cancel' })); await waitFor(() => expect(screen.queryByTestId('lender-pack')).toBeNull()); cleanup();
  }
  expect(made).not.toHaveBeenCalled(); for (const call of Object.values(mocks)) expect(call).not.toHaveBeenCalled();
});
