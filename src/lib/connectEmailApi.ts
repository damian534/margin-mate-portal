import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import type { ConnectEmailKind } from '../../supabase/functions/_shared/connectEmail';

export type ConnectEmailTarget = { leadId?: string; factFindId?: string };
/** What the server knows about this client and sender; the browser never supplies any of it. */
export type ConnectEmailContext = { from: string; replyTo: string | null; clientEmail: string | null; clientFirstName: string | null; brokerName: string | null; linkAvailable: boolean };
/** `sent` is false when the email definitely did not go, null when that could not be confirmed. */
export class ConnectEmailError extends Error { constructor(message: string, public sent: boolean | null = false) { super(message); } }

async function call(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('send-connect-email', { body });
  if (!error) return data as Record<string, unknown>;
  if (!(error instanceof FunctionsHttpError)) throw new ConnectEmailError('We could not confirm whether the email was sent. Press Confirm send again — the same email cannot go twice.', null);
  const details = await error.context.json().catch(() => null);
  throw new ConnectEmailError(details?.error ?? 'The email was not sent. Please try again.', details?.sent === null ? null : false);
}
const target = (to: ConnectEmailTarget) => to.factFindId ? { fact_find_id: to.factFindId } : { lead_id: to.leadId };

/** Reads the sender, the client's email on file and whether they hold an active link. Creates and changes nothing. */
export async function prepareConnectEmail(to: ConnectEmailTarget): Promise<ConnectEmailContext> {
  const data = await call({ action: 'prepare', ...target(to) });
  return { from: String(data.from ?? ''), replyTo: (data.reply_to as string | null) ?? null, clientEmail: (data.client_email as string | null) ?? null, clientFirstName: (data.client_first_name as string | null) ?? null, brokerName: (data.broker_name as string | null) ?? null, linkAvailable: !!data.link_available };
}
/** Sends one email. `attemptId` stays the same for a retry of the same reviewed email, so it can never go twice. */
export async function sendConnectEmail(to: ConnectEmailTarget, email: { kind: ConnectEmailKind; to: string; subject: string; body: string; attemptId: string }) {
  const data = await call({ action: 'send', ...target(to), kind: email.kind, to: email.to, subject: email.subject, body: email.body, attempt_id: email.attemptId });
  return { logged: !!data.logged, linkIncluded: !!data.link_included };
}
