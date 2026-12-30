// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const rpc = vi.fn(async (..._args: unknown[]) => ({ data: { changed: true }, error: null }));
const invoke = vi.fn(async (..._args: unknown[]) => ({ data: { ok: true }, error: null }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args), functions: { invoke: (...args: unknown[]) => invoke(...args) } } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
const auth = { user: { id: 'u1', email: 'damian@margin.com.au' }, effectiveBrokerId: 'b1', isPreviewMode: false, role: 'broker' as string, isPlatformOwner: false };
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => auth }));

import { NextStepsPanel } from '@/components/standalone-fact-find/FactFindNextSteps';
import { TemplateYearDialog } from '@/components/factfind/TemplateYearDialog';
import { FactFindRemindersSettings, REMINDERS_BANNER, REMINDERS_BANNER_ON, automationPoints } from '@/components/FactFindRemindersSettings';
import { defaultReminders } from '@/lib/factFindRemindersApi';
import type { FactFindRow } from '@/lib/factFindBroker';

const find = (next_steps: FactFindRow['next_steps'] = {}): FactFindRow => ({ id: 'f1', deal_id: 'd1', status: 'signed', progress_pct: 100, next_steps, leads: { first_name: 'Dana', last_name: 'Dummy' }, fact_find_applicants: [{ id: 'a1', name: 'Dana Dummy', display_order: 0, current_step: 6, revision: 1, answers: {}, signed_at: '2026-12-18T02:00:00Z', signature_name: null, declaration_text: null, signature_ip: null, fact_find_consents: [] }] });
beforeEach(() => { rpc.mockClear(); invoke.mockClear(); auth.role = 'broker'; });
afterEach(cleanup);

describe('Next steps panel on a completed fact find', () => {
  it('shows the six steps in order, each with what to do and what done means', () => {
    render(<NextStepsPanel find={find()} onOpen={vi.fn()} onChanged={vi.fn()} />);
    const titles = screen.getAllByRole('heading', { level: 3 }).map(h => h.textContent);
    expect(titles).toEqual(['Step 1 — Review the fact find', 'Step 2 — Enter in MyCRM and send the Hello Pack', 'Step 3 — Credit check', 'Step 4 — Approve and send the document request', 'Step 5 — Review uploaded documents', 'Step 6 — Documents complete']);
    expect(screen.getByTestId('next-steps-count').textContent).toBe('0 of 6 done · now: step 1');
    expect(screen.getByTestId('next-step-review').getAttribute('data-state')).toBe('current');
    expect((screen.getByTestId('next-step-tick-mycrm_pack') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('next-steps').textContent).toContain('It never emails, texts or sends anything to the client.');
  });
  it('ticking a step saves who and when through the database step and sends nothing', async () => {
    const onChanged = vi.fn(); const onOpen = vi.fn();
    render(<NextStepsPanel find={find()} onOpen={onOpen} onChanged={onChanged} />);
    fireEvent.click(screen.getByTestId('next-step-tick-review'));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('fact_find_next_step', { _fact_find_id: 'f1', _step: 'review', _done: true }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(rpc).toHaveBeenCalledTimes(1); expect(invoke).not.toHaveBeenCalled(); expect(onOpen).not.toHaveBeenCalled();
  });
  it('shows who ticked a step and when, and opening a tool is a separate button', () => {
    const onOpen = vi.fn();
    render(<NextStepsPanel find={find({ review: { at: '2026-12-18T03:00:00Z', by_name: 'Corina Spiteri' } })} onOpen={onOpen} onChanged={vi.fn()} />);
    expect(screen.getByTestId('next-step-who-review').textContent).toContain('Ticked by Corina Spiteri');
    expect(screen.getByTestId('next-steps-count').textContent).toBe('1 of 6 done · now: step 2');
    fireEvent.click(screen.getByTestId('next-step-open-mycrm_pack-email')); expect(onOpen).toHaveBeenCalledWith('email'); expect(rpc).not.toHaveBeenCalled();
    // The document request email cannot be opened before documents are selected.
    expect((screen.getByTestId('next-step-open-send_request-request_email') as HTMLButtonElement).disabled).toBe(true); expect((screen.getByTestId('next-step-open-send_request-request') as HTMLButtonElement).disabled).toBe(false);
  });
  it('a file where only the documents were selected before the steps merged says so and leaves the step open', () => {
    const tick = { at: '2026-12-18T03:00:00Z', by_name: 'Corina Spiteri' }; render(<NextStepsPanel find={find({ review: tick, mycrm_pack: tick, credit_check: tick, select_documents: tick })} onOpen={vi.fn()} onChanged={vi.fn()} />);
    expect(screen.getByTestId('next-step-send_request').getAttribute('data-state')).toBe('current'); expect(screen.getByTestId('next-step-selected').textContent).toContain('already selected on the earlier checklist, by Corina Spiteri');
  });
  it('sample mode ticks on screen only', () => {
    const onSampleChange = vi.fn();
    render(<NextStepsPanel find={find()} sample onOpen={vi.fn()} onChanged={vi.fn()} onSampleChange={onSampleChange} />);
    fireEvent.click(screen.getByTestId('next-step-tick-review'));
    expect(onSampleChange).toHaveBeenCalledWith(expect.objectContaining({ review: expect.objectContaining({ by_name: 'Sample Broker' }) })); expect(rpc).not.toHaveBeenCalled();
  });
});

describe('year check when a checklist is added to a deal', () => {
  it('shows each year-bearing document, lets the year be changed and previews exactly what the client sees', () => {
    const onConfirm = vi.fn();
    render(<TemplateYearDialog open templateName="PAYG" clientName="Dana Dummy" items={[{ section: 'Income', name: 'Most recent payslip' }, { section: 'Income', name: '2025 income statement' }]} onCancel={vi.fn()} onConfirm={onConfirm} />);
    expect(screen.getByText('Check the year — PAYG checklist for Dana Dummy')).toBeTruthy();
    expect(screen.getByTestId('template-year-preview-1').textContent).toBe('Client sees: 2025 income statement'); expect(screen.queryByTestId('template-year-0')).toBeNull();
    fireEvent.change(screen.getByLabelText('Income statement'), { target: { value: '2026' } });
    expect(screen.getByTestId('template-year-preview-1').textContent).toBe('Client sees: 2026 income statement');
    fireEvent.click(screen.getByTestId('template-year-confirm')); expect(onConfirm).toHaveBeenCalledWith({ 1: '2026' });
  });
});

describe('automatic sending switch in Settings › Reminders', () => {
  const api = () => ({ load: vi.fn(async () => defaultReminders().map(r => (r.key === 'day2_not_started' || r.group === 'close_off' ? { ...r, enabled: true } : r))), save: vi.fn(), loadSender: vi.fn(async () => ({ sendAs: 'broker' as const, brokerName: 'Damian Medici', brokerEmail: 'damian@margin.com.au' })), saveSendAs: vi.fn(), sendTest: vi.fn(),
    loadAutomation: vi.fn(async () => ({ on: false, since: null as string | null })), setAutomation: vi.fn(async (_b: string, on: boolean) => ({ on, since: on ? '2026-12-18T03:00:00Z' : null })) });
  const show = (a: ReturnType<typeof api>) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><FactFindRemindersSettings api={a as never} /></QueryClientProvider>);
  it('starts Off and says plainly that nothing is sent, even for reminders marked On', async () => {
    const a = api(); show(a); await screen.findByTestId('ffr-auto');
    expect(screen.getByTestId('ffr-banner').textContent).toBe(REMINDERS_BANNER); expect(screen.getByTestId('ffr-auto').getAttribute('data-on')).toBe('false');
    expect(screen.getByTestId('ffr-state-note').textContent).toBe('On, but nothing is emailed until Automatic sending is switched on above.');
    expect(a.setAutomation).not.toHaveBeenCalled();
  });
  it('switching on asks first, naming the reminders that will send and the no catch-up rule; Cancel changes nothing', async () => {
    const a = api(); show(a); await screen.findByTestId('ffr-auto');
    fireEvent.click(screen.getByRole('switch', { name: /Automatic sending is Off/ }));
    const dialog = await screen.findByTestId('ffr-auto-confirm');
    expect(dialog.textContent).toContain('These reminders are On and will start sending to clients: Day 2 — not started, Day 10 — close-off warning, Day 12 — file closed.');
    expect(dialog.textContent).toContain('No catch-up'); expect(a.setAutomation).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByTestId('ffr-auto-confirm')).toBeNull()); expect(a.setAutomation).not.toHaveBeenCalled();
  });
  it('confirming switches it on through the server and the wording changes to say it is sending', async () => {
    const a = api(); show(a); await screen.findByTestId('ffr-auto');
    fireEvent.click(screen.getByRole('switch', { name: /Automatic sending is Off/ }));
    fireEvent.click(await screen.findByTestId('ffr-auto-go'));
    await waitFor(() => expect(a.setAutomation).toHaveBeenCalledWith('b1', true));
    await waitFor(() => expect(screen.getByTestId('ffr-banner').textContent).toBe(REMINDERS_BANNER_ON));
    expect(screen.getByTestId('ffr-state-note').textContent).toBe('On and sending: clients are emailed this automatically.'); expect(screen.getByTestId('ffr-auto-since').textContent).toContain('Nothing that fell due before then is sent.');
    // Documents reminders never send by themselves, even when automatic sending is On.
    fireEvent.click(screen.getByTestId('ffr-group-documents'));
    expect(screen.getByTestId('ffr-state-note').textContent).toBe('Off reminders do not send.');
  });
  it('staff can see the switch but not change it', async () => {
    auth.role = 'broker_staff'; const a = api(); show(a); await screen.findByTestId('ffr-auto');
    expect((screen.getByRole('switch', { name: /Automatic sending is Off/ }) as HTMLButtonElement).disabled).toBe(true); expect(screen.getByTestId('ffr-auto-readonly')).toBeTruthy();
  });
  it('says what switching on does when nothing is On', () => expect(automationPoints([])[0]).toBe('No Fact Find or Close Off reminder is On, so nothing will send until you turn one On.'));
});
