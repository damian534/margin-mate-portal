// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const api = vi.hoisted(() => ({ prepare: vi.fn(), send: vi.fn() }));
const toasts = vi.hoisted(() => ({ success: vi.fn(), warning: vi.fn(), error: vi.fn() }));
vi.mock('@/lib/connectEmailApi', () => ({
  ConnectEmailError: class extends Error { constructor(message: string, public sent: boolean | null = false) { super(message); } },
  prepareConnectEmail: api.prepare, sendConnectEmail: api.send,
}));
vi.mock('sonner', () => ({ toast: toasts }));
import { ConnectEmailComposer } from '@/components/ConnectEmailComposer';

const sample = { clientEmail: 'alex.sample@example.com', firstName: 'Alex', brokerName: 'Sample Broker', linkAvailable: true };
const context = { from: 'Damian Medici <damian@margin.com.au>', replyTo: 'damian@margin.com.au', clientEmail: 'client@example.com', clientFirstName: 'Alex', brokerName: 'Damian Medici', linkAvailable: true };
const items = ['Medicare card', 'Most recent payslip'];
const open = (props: Partial<Parameters<typeof ConnectEmailComposer>[0]> = {}) => { const onOpenChange = vi.fn(); render(<ConnectEmailComposer open onOpenChange={onOpenChange} kind="document_request" clientName="Alex Sample" target={{ factFindId: 'find-1' }} items={items} {...props} />); return onOpenChange; };
const body = () => screen.getByLabelText('Message') as HTMLTextAreaElement;

beforeEach(() => { vi.clearAllMocks(); api.prepare.mockResolvedValue(context); });

describe('email composer', () => {
  it('sample mode works end to end without calling the server', async () => {
    const onOpenChange = open({ sample });
    expect(screen.getByTestId('composer-sample').textContent).toBe('Sample mode — no email will be sent');
    expect((screen.getByLabelText('To') as HTMLInputElement).value).toBe('alex.sample@example.com');
    expect(body().value.split('\n').filter(line => line.startsWith('• '))).toEqual(items.map(item => `• ${item}`));
    expect(screen.getByTestId('email-preview').querySelector('a')?.textContent).toBe('Upload your documents securely');
    fireEvent.click(screen.getByTestId('review-send'));
    expect(screen.getByTestId('confirm-to').textContent).toBe('alex.sample@example.com');
    expect(api.send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('confirm-send'));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false, true));
    expect(api.prepare).not.toHaveBeenCalled(); expect(api.send).not.toHaveBeenCalled();
    expect(toasts.success.mock.calls[0][0]).toMatch(/Sample mode — no email was sent/);
  });
  it('sends only on Confirm send, with warnings shown first, and keeps the attempt for a retry', async () => {
    api.send.mockRejectedValueOnce(Object.assign(new Error('The email was not sent. Provider said no.'), { sent: false })).mockResolvedValueOnce({ logged: true, linkIncluded: false });
    const onOpenChange = open();
    await screen.findByTestId('insert-link');
    fireEvent.change(screen.getByLabelText('To'), { target: { value: 'other@example.com' } });
    fireEvent.change(body(), { target: { value: 'Edited message without a link' } });
    fireEvent.click(screen.getByTestId('review-send'));
    expect(api.send).not.toHaveBeenCalled();
    expect(screen.getByTestId('confirm-from').textContent).toContain('Damian Medici <damian@margin.com.au>');
    expect(screen.getAllByTestId('send-warning').map(node => node.textContent)).toEqual([expect.stringMatching(/not the email on file/), expect.stringMatching(/no longer includes/)]);
    fireEvent.click(screen.getByTestId('confirm-send'));
    expect((await screen.findByTestId('send-failure')).textContent).toMatch(/was not sent/);
    expect(onOpenChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Back to edit'));
    expect(body().value).toBe('Edited message without a link');
    fireEvent.click(screen.getByTestId('review-send')); fireEvent.click(screen.getByTestId('confirm-send'));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false, true));
    expect(api.send).toHaveBeenCalledTimes(2);
    expect(api.send.mock.calls[1][1]).toMatchObject({ kind: 'document_request', to: 'other@example.com', body: 'Edited message without a link' });
    expect(toasts.success.mock.calls[0][0]).toBe('Email sent to other@example.com');
  });
  it('warns, rather than reporting a failure, when the email went but could not be recorded', async () => {
    api.send.mockResolvedValue({ logged: false, linkIncluded: true });
    open();
    await screen.findByTestId('insert-link');
    fireEvent.click(screen.getByTestId('review-send')); fireEvent.click(screen.getByTestId('confirm-send'));
    await waitFor(() => expect(toasts.warning).toHaveBeenCalled());
    expect(toasts.warning.mock.calls[0][0]).toMatch(/WAS sent/); expect(toasts.error).not.toHaveBeenCalled();
  });
  it('blocks review on a bad recipient or empty subject, and disables link insertion without an active link', async () => {
    api.prepare.mockResolvedValue({ ...context, linkAvailable: false });
    open();
    expect(((await screen.findByTestId('insert-link')) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('no-link-notice')).toBeTruthy();
    expect(body().value).not.toContain('{{secure_link}}');
    fireEvent.change(screen.getByLabelText('To'), { target: { value: 'a@example.com, b@example.com' } });
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: '' } });
    fireEvent.click(screen.getByTestId('review-send'));
    expect(screen.getByTestId('problem-to')).toBeTruthy(); expect(screen.getByTestId('problem-subject')).toBeTruthy();
    expect(screen.queryByTestId('confirm-send')).toBeNull(); expect(api.send).not.toHaveBeenCalled();
  });
});
