// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1', email: 'damian@margin.com.au' }, effectiveBrokerId: 'b1', isPreviewMode: false }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { FactFindRemindersSettings, REMINDERS_BANNER, REMINDER_SENDER_NOTE } from '@/components/FactFindRemindersSettings';
import { defaultReminders, type Reminder } from '@/lib/factFindRemindersApi';
import { DEFAULT_REMINDERS } from '../../supabase/functions/_shared/factFindReminders';

let stored: Reminder[];
const api = { load: vi.fn(), save: vi.fn(), sendTest: vi.fn() };
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><FactFindRemindersSettings api={api as any} /></QueryClientProvider>);
const ready = () => screen.findByTestId('ffr-editor');
const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;

beforeEach(() => {
  cleanup(); stored = defaultReminders();
  api.load.mockReset().mockImplementation(async () => stored.map(r => ({ ...r })));
  api.save.mockReset().mockImplementation(async (_b: string, _u: string, r: Reminder) => { stored = stored.map(x => (x.key === r.key ? { ...r } : x)); });
  api.sendTest.mockReset().mockResolvedValue('damian@margin.com.au');
});

describe('Fact Find Reminders settings', () => {
  it('shows the banner and all five reminders, every one Off, by email', async () => {
    show(); await ready();
    expect(screen.getByTestId('ffr-banner').textContent).toBe(REMINDERS_BANNER);
    expect(REMINDERS_BANNER).toBe('Disabled reminders do not send. Automatic sending is not switched on yet — turning a reminder on saves your preference but will not email clients until the sending scheduler is separately activated.');
    for (const d of DEFAULT_REMINDERS) {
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
    expect(screen.getByTestId('ffr-sender-note').textContent).toBe(REMINDER_SENDER_NOTE);
    expect(REMINDER_SENDER_NOTE).toBe('Fact-find emails send from Margin Connect <noreply@connect.margin.com.au>. This differs from the Branding default sender (Margin Finance <noreply@margin.com.au>) used for other automated emails.');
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
    expect(api.sendTest.mock.calls[0]).toEqual(['Edited subject', DEFAULT_REMINDERS[0].body]);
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
});
