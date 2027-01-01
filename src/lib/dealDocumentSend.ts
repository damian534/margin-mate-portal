import { supabase } from '@/integrations/supabase/client';

export type DocumentSender = 'send-fact-find' | 'send-mir-request';
/** One applicant's copy of a deal document request, or the reason they get none. */
export type DocumentCopy = { id: string; name: string; /** Null: no usable address, so they will not be emailed. */ email: string | null; count: number; docIds: string[]; /** What the send function needs for this applicant. */ payload: Record<string, unknown> };
export type DocumentPreview = { to: string; name: string; subject: string; html: string };
/** `unknown` is set when no answer came back: the same attempt can then be retried safely. */
export class DocumentSendError extends Error { constructor(message: string, public unknown = false) { super(message); } }

async function call(sender: DocumentSender, body: Record<string, unknown>) {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new DocumentSendError('Please sign in again.');
  const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${sender}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }).catch(() => null);
  if (!response) throw new DocumentSendError('We could not confirm whether the email was sent.', true);
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new DocumentSendError(result?.error === 'Failed to send email' ? `The email service refused it${result?.details?.message ? `: ${result.details.message}` : '.'}` : result?.error ?? 'The email was not sent.');
  return result;
}
/** The email as this applicant will get it, built by the function that sends it. Sends and creates nothing. */
export const previewDocumentEmail = (sender: DocumentSender, copy: DocumentCopy): Promise<DocumentPreview> => call(sender, { ...copy.payload, recipient_email: copy.email, preview: true });
export const sendDocumentEmail = (sender: DocumentSender, copy: DocumentCopy, attemptId: string): Promise<unknown> => call(sender, { ...copy.payload, recipient_email: copy.email, attempt_id: attemptId });
/** What the deal timeline says about each applicant after a send. */
export const outcomeLines = (copies: DocumentCopy[], results: Record<string, { status: string; error?: string }>) => copies.map(copy => !copy.email ? `${copy.name}: NOT emailed, no valid email address saved` : results[copy.id]?.status === 'sent' ? `${copy.name}: emailed to ${copy.email}` : results[copy.id]?.status === 'unknown' ? `${copy.name}: not confirmed (${copy.email})` : `${copy.name}: NOT emailed (${copy.email})${results[copy.id]?.error ? `: ${results[copy.id].error}` : ''}`);
