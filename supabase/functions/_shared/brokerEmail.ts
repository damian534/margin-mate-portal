// Sends a registered email template as the deal's broker (or as Margin Finance), with replies to the broker.
// The sender is always worked out here from the brokerage's saved "Send as" choice and the broker's own profile —
// never from the browser. Server-only.
// deno-lint-ignore-file no-explicit-any
import * as React from 'npm:react@18.3.1';
import { renderAsync } from 'npm:@react-email/components@0.0.22';
import { TEMPLATES } from './transactional-email-templates/registry.ts';
import { sendWorkflowEmail, type SendResult } from './workflowEmail.ts';
import { asSendAs, reminderSender, type ReminderSender, type SendAs } from './factFindReminders.ts';

export interface ClientSender extends ReminderSender { sendAs: SendAs; brokerName: string }
/** Who emails for this brokerage come from. `db` must be the service client: it reads only the broker's name, email and the saved choice. */
export async function clientSender(db: any, brokerId: string | null): Promise<ClientSender> {
  if (!brokerId) return { sendAs: 'margin_finance', brokerName: '', ...reminderSender('margin_finance', {}) };
  const [profile, settings] = await Promise.all([
    db.from('profiles').select('full_name,email').eq('user_id', brokerId).maybeSingle(),
    db.from('broker_email_settings').select('client_email_send_as').eq('broker_id', brokerId).maybeSingle(),
  ]);
  if (profile.error || settings.error) throw new Error('The sender for this email could not be read. Please try again.');
  const broker = { name: profile.data?.full_name?.trim() || '', email: profile.data?.email?.trim() || '' };
  const sendAs = asSendAs(settings.data?.client_email_send_as);
  return { sendAs, brokerName: broker.name, ...reminderSender(sendAs, broker) };
}

/** Renders the template and sends it from the given sender. Never throws and never logs the recipient. */
export async function sendAsBroker(templateName: string, to: string, options: { templateData?: Record<string, any>; sender: ReminderSender; idempotencyKey?: string }): Promise<SendResult> {
  const template = TEMPLATES[templateName];
  if (!template) return { ok: false, status: 0, retry: false, detail: 'Unknown email template' };
  try {
    const data = options.templateData ?? {};
    const element = React.createElement(template.component, data);
    const [html, text] = await Promise.all([renderAsync(element), renderAsync(element, { plainText: true })]);
    const subject = typeof template.subject === 'function' ? template.subject(data) : template.subject;
    return await sendWorkflowEmail({ to, subject, html, text, from: options.sender.from, replyTo: options.sender.replyTo, idempotencyKey: options.idempotencyKey });
  } catch (error) {
    return { ok: false, status: 0, retry: false, detail: error instanceof Error ? error.name : 'The email could not be prepared' };
  }
}
