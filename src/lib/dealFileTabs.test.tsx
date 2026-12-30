// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CLIENT_FILE_TABS, dealFilePath, fileTabFrom, withDealFile } from './dealFileTabs';
import { sampleFactFinds } from './factFindSamples';

const mocks = vi.hoisted(() => ({ preview: true, row: null as unknown }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: mocks.row, error: null }) }) }) }) } }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1', email: 'x@example.com' }, effectiveBrokerId: 'b1', isPreviewMode: mocks.preview, role: 'broker' }) }));
vi.mock('@/components/AppHeader', () => ({ AppHeader: () => null }));
import FactFind from '@/pages/FactFind';
import { DealFactFindTab } from '@/components/standalone-fact-find/DealFactFindTab';
import { DealNextSteps } from '@/components/standalone-fact-find/DealNextSteps';
import type { DealFactFindFile } from '@/hooks/useDealFactFind';
afterEach(() => { cleanup(); mocks.preview = true; mocks.row = null; });

describe('addresses that open a deal’s file', () => {
  const tab = (address: string) => { const url = new URL(address, 'https://x.test'); return fileTabFrom(url.searchParams, url.hash); };
  it('has Fact Find and Documents straight after Summary', () => expect(CLIENT_FILE_TABS.slice(0, 3).map(t => t.label)).toEqual(['Summary', 'Fact Find', 'Documents']));
  it('understands new and older ways of naming a tab, and ignores a dashboard name', () => {
    expect(tab('/admin?lead=d1&section=fact-find')).toBe('fact_find'); expect(tab('/admin?lead=d1&tab=documents')).toBe('documents'); expect(tab('/admin?lead=d1#documents')).toBe('documents');
    expect(tab('/admin?lead=d1')).toBeNull(); expect(tab('/admin?lead=d1&tab=onboarding')).toBeNull();
  });
  it('has eight tabs, and links naming the removed Structure or Privacy & consents tab fall back to Summary', () => {
    expect(CLIENT_FILE_TABS.map(t => t.label)).toEqual(['Summary', 'Fact Find', 'Documents', 'Lending', 'Funds Position', 'E-Sign', 'Notes', 'Communications']);
    for (const word of ['section=structure', 'section=consent', 'section=privacy-consents', 'tab=structure', 'tab=consent', 'section=unknown']) expect(tab(`/admin?lead=d1&${word}`)).toBeNull();
    expect(tab('/admin?lead=d1#structure')).toBeNull();
  });
  it('builds a link that opens the same tab, and closing keeps the rest of the address', () => {
    for (const { key } of CLIENT_FILE_TABS) expect(tab(dealFilePath('d1', key)) ?? 'summary').toBe(key);
    expect(withDealFile(new URLSearchParams('lead=d1&section=documents&preview=true'), null).toString()).toBe('preview=true');
  });
});

describe('old fact find links', () => {
  const Where = () => { const l = useLocation(); return <p data-testid="where">{l.pathname + l.search}</p>; };
  const open = async (address: string) => { render(<MemoryRouter initialEntries={[address]}><Routes><Route path="/fact-find" element={<FactFind />} /><Route path="/admin" element={<Where />} /></Routes></MemoryRouter>); return (await screen.findByTestId('where')).textContent; };
  it('land on the deal’s Fact Find tab, or Documents when the link asks for it', async () => {
    mocks.preview = false; mocks.row = { deal_id: 'd1' };
    expect(await open('/fact-find?id=f1')).toBe('/admin?lead=d1&section=fact-find'); cleanup();
    expect(await open('/fact-find?id=f1#documents')).toBe('/admin?lead=d1&section=documents');
  });
  it('without a fact find go to Onboarding, and an unknown one says so', async () => {
    expect(await open('/fact-find')).toBe('/admin?tab=onboarding&preview=true'); cleanup();
    mocks.preview = false; render(<MemoryRouter initialEntries={['/fact-find?id=gone']}><FactFind /></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('This fact find could not be found.'));
  });
});

describe('the Fact Find tab', () => {
  const file = (find: unknown): DealFactFindFile => ({ find, loaded: true, error: '', load: vi.fn(), changed: vi.fn(), change: vi.fn(), create: vi.fn() }) as never;
  const show = (find: unknown) => { render(<QueryClientProvider client={new QueryClient()}><DealFactFindTab file={file(find)} sample board="onboarding" onDeleted={vi.fn()} /></QueryClientProvider>); };
  it('shows status, Fact find %, answers and PDF, with no document list and no Next steps', () => {
    show(sampleFactFinds()[3]); const tab = screen.getByTestId('fact-find-detail');
    expect(within(tab).getByTestId('fact-find-progress').textContent).toContain('100%');
    for (const id of ['documents-progress', 'document-checklist', 'request-panel', 'waiting-on', 'next-steps']) expect(within(tab).queryByTestId(id)).toBeNull();
    expect(within(tab).getByText(/^(Signed|Submitted) answers$/)).toBeTruthy(); expect(within(tab).getAllByRole('button', { name: /Download answers \(PDF\)/ }).length).toBeGreaterThan(0);
  });
  it('the Next steps sit on Summary and open the tools on the other tabs', () => {
    const answers = vi.fn(); const documents = vi.fn();
    render(<QueryClientProvider client={new QueryClient()}><DealNextSteps file={file(sampleFactFinds()[3])} sample board="onboarding" onOpenAnswers={answers} onOpenDocuments={documents} /></QueryClientProvider>);
    screen.getByTestId('next-step-open-review-answers').click(); expect(answers).toHaveBeenCalledTimes(1); expect(documents).not.toHaveBeenCalled();
    screen.getByTestId('next-step-open-select_documents-request').click(); expect(documents).toHaveBeenCalledWith(true); cleanup();
    // Nothing to follow until every applicant has completed the fact find.
    render(<QueryClientProvider client={new QueryClient()}><DealNextSteps file={file(sampleFactFinds()[1])} sample board="onboarding" onOpenAnswers={answers} onOpenDocuments={documents} /></QueryClientProvider>);
    expect(screen.queryByTestId('next-steps')).toBeNull();
  });
  it('a deal with no fact find offers to set one up, and nothing offers the retired call mode', () => {
    show(null); expect(screen.getByTestId('fact-find-empty').textContent).toContain('No fact find yet'); expect(screen.queryByRole('button', { name: /call mode/i })).toBeNull(); cleanup();
    show(sampleFactFinds()[3]); expect(screen.queryByRole('button', { name: /call mode/i })).toBeNull();
  });
});
