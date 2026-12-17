// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const auth = vi.hoisted(() => ({ role: 'broker' }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1', email: 'damian@margin.com.au' }, effectiveBrokerId: 'b1', isPreviewMode: false, role: auth.role, isPlatformOwner: false }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { FactFindRemindersSettings, REMINDERS_BANNER } from '@/components/FactFindRemindersSettings';
import { defaultReminders, type Reminder } from '@/lib/factFindRemindersApi';
import { DEFAULT_REMINDERS, closeDate } from '../../supabase/functions/_shared/factFindReminders';

let stored: Reminder[];
let sendAs: 'broker' | 'margin_finance';
const api = { load: vi.fn(), save: vi.fn(), sendTest: vi.fn(), loadSender: vi.fn(), saveSendAs: vi.fn() };
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><FactFindRemindersSettings api={api as any} /></QueryClientProvider>);
const ready = () => screen.findByTestId('ffr-editor');
const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;

beforeEach(() => {
  cleanup(); stored = defaultReminders();
  api.load.mockReset().mockImplementation(async () => stored.map(r => ({ ...r })));
  api.save.mockReset().mockImplementation(async (_b: string, _u: string, r: Reminder) => { stored = stored.map(x => (x.key === r.key ? { ...r } : x)); });
  api.sendTest.mockReset().mockResolvedValue('damian@margin.com.au');
  auth.role = 'broker'; sendAs = 'broker';
  api.loadSender.mockReset().mockImplementation(async () => ({ sendAs, brokerName: 'Damian Medici', brokerEmail: 'damian@margin.com.au' }));
  api.saveSendAs.mockReset().mockImplementation(async (_b: string, next: 'broker' | 'margin_finance') => { sendAs = next; });
});

describe('Reminders: who the emails come from', () => {
  it('defaults to the broker personally, with replies to the broker, in every preview', async () => {
    show(); await ready();
    await waitFor(() => expect(screen.getByTestId('ffr-from').textContent).toBe('Damian Medici <damian@margin.com.au>'));
    expect(screen.getByTestId('ffr-reply-to').textContent).toBe('damian@margin.com.au');
    expect(screen.getByTestId('ffr-sendas-broker').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('ffr-sendas-note').textContent).toBe('The client sees this as coming from Damian Medici <damian@margin.com.au> personally. When the client presses Reply, their answer goes to damian@margin.com.au.');
    expect(screen.getByTestId('ffr-sender-note').textContent).toContain('These emails carry no unsubscribe footer.');
    for (const g of ['documents', 'close_off']) {
      fireEvent.click(screen.getByTestId(`ffr-group-${g}`));
      expect(screen.getByTestId('ffr-from').textContent).toBe('Damian Medici <damian@margin.com.au>'); expect(screen.getByTestId('ffr-reply-to').textContent).toBe('damian@margin.com.au');
    }
  });
  it('switching to Margin Finance updates the preview at once, saves for the brokerage and keeps replies with the broker', async () => {
    show(); await ready(); await waitFor(() => expect(screen.getByTestId('ffr-from').textContent).toContain('damian@'));
    fireEvent.click(screen.getByTestId('ffr-sendas-margin_finance'));
    expect(screen.getByTestId('ffr-from').textContent).toBe('Margin Finance <notifications@margin.com.au>');
    expect(screen.getByTestId('ffr-reply-to').textContent).toBe('damian@margin.com.au');
    await waitFor(() => expect(api.saveSendAs).toHaveBeenCalledWith('b1', 'margin_finance'));
    expect(api.save).not.toHaveBeenCalled(); expect(api.sendTest).not.toHaveBeenCalled();
  });
  it('puts the previous sender back when the save fails', async () => {
    api.saveSendAs.mockRejectedValueOnce(new Error('offline'));
    show(); await ready(); await waitFor(() => expect(screen.getByTestId('ffr-from').textContent).toContain('damian@'));
    fireEvent.click(screen.getByTestId('ffr-sendas-margin_finance'));
    await waitFor(() => expect(screen.getByTestId('ffr-from').textContent).toBe('Damian Medici <damian@margin.com.au>'));
  });
  it('staff see the sender but cannot change it', async () => {
    auth.role = 'broker_staff';
    show(); await ready(); await waitFor(() => expect(screen.getByTestId('ffr-from').textContent).toContain('damian@'));
    expect((screen.getByTestId('ffr-sendas-margin_finance') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('ffr-sendas-readonly')).toBeTruthy();
    fireEvent.click(screen.getByTestId('ffr-sendas-margin_finance')); expect(api.saveSendAs).not.toHaveBeenCalled();
  });
  it('a test send carries the brokerage, so the server uses its saved sender', async () => {
    show(); await ready(); await waitFor(() => expect(screen.getByTestId('ffr-from').textContent).toContain('damian@'));
    fireEvent.click(screen.getByRole('button', { name: 'Send test to myself' }));
    await waitFor(() => expect(api.sendTest).toHaveBeenCalledWith(expect.objectContaining({ key: 'day2_not_started' }), 'b1'));
  });
});

describe('Fact Find Reminders settings', () => {
  it('shows the banner and the fact find reminders, every one Off, by email', async () => {
    show(); await ready();
    expect(screen.getByTestId('ffr-banner').textContent).toBe(REMINDERS_BANNER);
    expect(REMINDERS_BANNER).toBe('Disabled reminders do not send. Automatic sending is not switched on yet — turning a reminder on saves your preference but will not email clients until the sending scheduler is separately activated.');
    expect(screen.getByRole('heading', { name: 'Reminders' })).toBeTruthy();
    for (const d of DEFAULT_REMINDERS.filter(x => x.group === 'fact_find')) {
      const row = within(screen.getByTestId(`ffr-row-${d.key}`));
      expect(row.getByRole("button", { name: d.name })).toBeTruthy(); expect(row.getByText('Email')).toBeTruthy();
      expect(screen.getByTestId(`ffr-state-${d.key}`).textContent).toBe('Off');
    }
    expect(within(screen.getByTestId('ffr-row-day2_not_started')).getByText('2 days after invitation')).toBeTruthy();
    expect(within(screen.getByTestId('ffr-row-started_not_signed')).getByText('3 days after last activity')).toBeTruthy();
  });
  it('previews with sample names and the link as a button, never as an address', async () => {
    show(); await ready();
    expect(screen.getByTestId('ffr-preview-subject').textContent).toBe('A quick nudge to get started, Damian');
    const body = screen.getByTestId('ffr-preview-body').textContent!;
    expect(body).toContain('Hi Damian,'); expect(body).toContain('Damian Medici'); expect(body).toContain('Continue your fact find');
    expect(body).not.toContain('http'); expect(body).not.toContain('{{');
    fireEvent.change(field('Subject'), { target: { value: 'Hello {{first_name}}!' } });
    expect(screen.getByTestId('ffr-preview-subject').textContent).toBe('Hello Damian!');
    expect(screen.getByTestId('ffr-unsaved')).toBeTruthy(); expect(screen.getByTestId('ffr-dirty-day2_not_started')).toBeTruthy();
  });
  it('blocks saving without a subject, a message or at least one day', async () => {
    show(); await ready();
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(field('Subject'), { target: { value: ' ' } });
    expect(screen.getByText('Enter a subject.')).toBeTruthy(); expect(save.disabled).toBe(true);
    fireEvent.change(field('Subject'), { target: { value: 'Ok' } });
    fireEvent.change(field('Days'), { target: { value: '0' } });
    expect(screen.getByText('Enter a whole number of days, at least 1.')).toBeTruthy(); expect(save.disabled).toBe(true);
    fireEvent.change(field('Days'), { target: { value: '4' } });
    fireEvent.change(field('Message'), { target: { value: '' } });
    expect(screen.getByText('Write a message.')).toBeTruthy(); expect(save.disabled).toBe(true);
    expect(api.save).not.toHaveBeenCalled();
  });
  it('saves an edit, keeps it Off, and the summary follows', async () => {
    show(); await ready();
    fireEvent.change(field('Days'), { target: { value: '4' } });
    fireEvent.change(field('Subject'), { target: { value: 'New subject' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.save).toHaveBeenCalledTimes(1));
    expect(api.save.mock.calls[0][0]).toBe('b1');
    expect(api.save.mock.calls[0][2]).toMatchObject({ key: 'day2_not_started', days: 4, subject: 'New subject', enabled: false });
    await screen.findByTestId('ffr-saved');
    expect(within(screen.getByTestId('ffr-row-day2_not_started')).getByText('4 days after invitation')).toBeTruthy();
    expect(screen.getByTestId('ffr-state-day2_not_started').textContent).toBe('Off');
  });
  it('a failed save keeps the edits and leaves the summary unchanged', async () => {
    api.save.mockRejectedValueOnce(new Error('nope'));
    show(); await ready();
    fireEvent.change(field('Subject'), { target: { value: 'Kept' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.save).toHaveBeenCalled());
    expect(field('Subject').value).toBe('Kept'); expect(screen.getByTestId('ffr-unsaved')).toBeTruthy();
  });
  it('reset asks first, restores only the wording and leaves the On/Off state', async () => {
    stored[0] = { ...stored[0], enabled: true, subject: 'Edited', body: 'Edited body', name: 'My name', days: 7 };
    show(); await ready();
    fireEvent.click(screen.getByRole('button', { name: /Reset to default wording/ }));
    expect(field('Subject').value).toBe('Edited');
    fireEvent.click(await screen.findByRole('button', { name: 'Reset wording' }));
    expect(field('Subject').value).toBe(DEFAULT_REMINDERS[0].subject); expect(field('Message').value).toBe(DEFAULT_REMINDERS[0].body);
    expect(field('Name').value).toBe('My name'); expect(field('Days').value).toBe('7');
    expect(screen.getByText('This reminder is On')).toBeTruthy();
    expect(api.save).not.toHaveBeenCalled();
  });
  it('sends a test with wording only, to the locked own address', async () => {
    show(); await ready();
    const to = field('Goes to (locked to your sign-in)');
    expect(to.value).toBe('damian@margin.com.au'); expect(to.disabled).toBe(true); expect(to.readOnly).toBe(true);
    expect(screen.getByTestId('ffr-test-uses').textContent).toContain('saved wording');
    fireEvent.change(field('Subject'), { target: { value: 'Edited subject' } });
    expect(screen.getByTestId('ffr-test-uses').textContent).toContain('unsaved edits');
    fireEvent.click(screen.getByRole('button', { name: 'Send test to myself' }));
    await waitFor(() => expect(api.sendTest).toHaveBeenCalledTimes(1));
    expect(api.sendTest.mock.calls[0]).toHaveLength(2); expect(api.sendTest.mock.calls[0][1]).toBe('b1'); expect(JSON.stringify(api.sendTest.mock.calls[0])).not.toContain('@'); expect(api.sendTest.mock.calls[0][0]).toMatchObject({ key: 'day2_not_started', subject: 'Edited subject', body: DEFAULT_REMINDERS[0].body, graceDays: null });
    expect(api.save).not.toHaveBeenCalled();
  });
  it('inserts a placeholder into the message and offers SMS only as unavailable', async () => {
    show(); await ready();
    fireEvent.change(field('Message'), { target: { value: 'Hi ' } });
    fireEvent.click(screen.getByRole('button', { name: '{{first_name}}' }));
    expect(field('Message').value).toContain('{{first_name}}');
    expect(screen.getByText(/SMS — not available/)).toBeTruthy();
    expect(screen.queryByRole('option', { name: /SMS/ })).toBeNull();
  });

  it('has three groups, each listing its own reminders, all Off', async () => {
    show(); await ready();
    expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(['Fact Find · 4', 'Documents · 3', 'Close Off · 2']);
    expect(screen.queryByTestId('ffr-row-documents_outstanding')).toBeNull();
    fireEvent.click(screen.getByTestId('ffr-group-documents'));
    const rows = within(screen.getByTestId('ffr-summary')).getAllByTestId(/^ffr-row-/).map(r => r.getAttribute('data-testid'));
    expect(rows).toEqual(['ffr-row-documents_none_uploaded', 'ffr-row-documents_outstanding', 'ffr-row-documents_partial']);
    for (const key of ['documents_none_uploaded', 'documents_outstanding', 'documents_partial']) expect(screen.getByTestId(`ffr-state-${key}`).textContent).toBe('Off');
    expect(within(screen.getByTestId('ffr-row-documents_none_uploaded')).getByText('3 days after documents requested')).toBeTruthy();
    expect(within(screen.getByTestId('ffr-row-documents_partial')).getByText('7 days after documents requested / last activity')).toBeTruthy();
    fireEvent.click(screen.getByTestId('ffr-group-close_off'));
    expect(within(screen.getByTestId('ffr-row-close_off_warning')).getByText('14 days of no client activity')).toBeTruthy();
    expect(within(screen.getByTestId('ffr-row-close_off_final')).getByText('7 days after warning')).toBeTruthy();
    for (const key of ['close_off_warning', 'close_off_final']) expect(screen.getByTestId(`ffr-state-${key}`).textContent).toBe('Off');
    expect(screen.getByTestId('ffr-closeoff-note').textContent).toContain('works whether this reminder is On or Off');
  });
  it('previews documents as a sample bulleted list with an “Upload your documents” button', async () => {
    show(); await ready();
    fireEvent.click(screen.getByTestId('ffr-group-documents'));
    expect(field('Subject').value).toBe('A quick reminder about your documents, {{first_name}}');
    expect(within(screen.getByTestId('ffr-preview-documents')).getAllByRole('listitem').map(li => li.textContent)).toEqual(['Photo ID', 'Most recent payslip', 'Three months of bank statements']);
    const body = screen.getByTestId('ffr-preview-body').textContent!;
    expect(body).toContain('Upload your documents'); expect(body).not.toContain('Continue your fact find'); expect(body).not.toContain('http'); expect(body).not.toContain('{{');
    for (const token of ['{{first_name}}', '{{broker_name}}', '{{documents_outstanding}}', '{{fact_find_link}}']) expect(screen.getByRole('button', { name: token })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '{{close_date}}' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Send test to myself' }));
    await waitFor(() => expect(api.sendTest).toHaveBeenCalledTimes(1));
    expect(api.sendTest.mock.calls[0][0]).toMatchObject({ key: 'documents_none_uploaded', graceDays: null });
  });
  it('close-off warning shows the computed close date, follows grace days and saves them', async () => {
    show(); await ready();
    fireEvent.click(screen.getByTestId('ffr-group-close_off'));
    expect(field('Grace days').value).toBe('7'); expect(field('Days').value).toBe('14');
    expect(screen.getByRole('button', { name: '{{close_date}}' })).toBeTruthy(); expect(screen.queryByRole('button', { name: '{{fact_find_link}}' })).toBeNull();
    const seven = closeDate(7); const ten = closeDate(10);
    expect(screen.getByTestId('ffr-preview-body').textContent).toContain(`If I don't hear back from you by ${seven}, I will be closing off your file.`);
    expect(screen.getByTestId('ffr-preview-body').textContent).toContain('Email sent on behalf of Damian Medici');
    fireEvent.change(field('Grace days'), { target: { value: '10' } });
    expect(screen.getByTestId('ffr-preview-body').textContent).toContain(`by ${ten},`); expect(screen.getByTestId('ffr-grace-note').textContent).toContain(ten);
    fireEvent.change(field('Grace days'), { target: { value: '0' } });
    expect(screen.getByText('Enter a whole number of grace days, at least 1.')).toBeTruthy(); expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(field('Grace days'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.save).toHaveBeenCalledTimes(1));
    expect(api.save.mock.calls[0][2]).toMatchObject({ key: 'close_off_warning', graceDays: 10, days: 14, enabled: false });
    fireEvent.click(screen.getByRole('button', { name: 'Send test to myself' }));
    await waitFor(() => expect(api.sendTest).toHaveBeenCalledTimes(1));
    expect(api.sendTest.mock.calls[0][0]).toMatchObject({ key: 'close_off_warning', graceDays: 10 });
    fireEvent.click(within(screen.getByTestId('ffr-row-close_off_final')).getByRole('button', { name: 'Edit' }));
    expect(screen.queryByLabelText('Grace days')).toBeNull(); expect(field('Subject').value).toBe('We Are Closing Off Your File');
    expect(screen.getByTestId('ffr-preview-body').textContent).not.toContain('{{');
  });
});
