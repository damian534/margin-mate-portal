import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Link2, Loader2, Mail, Send, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { BODY_MAX, DOCUMENT_REQUEST_SUBJECT, LINK_TEXT, SECURE_LINK, SUBJECT_MAX, cleanSubject, documentRequestBody, emailProblems, generalBody, insertLinkToken, renderEmailHtml, sendWarnings, type ConnectEmailKind, type FieldProblems } from '../../supabase/functions/_shared/connectEmail';
import { ConnectEmailError, prepareConnectEmail, sendConnectEmail, type ConnectEmailContext, type ConnectEmailTarget } from '@/lib/connectEmailApi';
import { toast } from 'sonner';

export type ComposerSample = { clientEmail: string; firstName: string; brokerName: string; linkAvailable: boolean };
type Props = {
  open: boolean; /** `sent` is true when it closes because the email went (or was simulated in sample mode). */ onOpenChange: (open: boolean, sent?: boolean) => void;
  kind: ConnectEmailKind; clientName: string;
  /** The deal, or the fact find the email is sent from. Not used in sample mode. */
  target: ConnectEmailTarget;
  /** Document request only: the display labels of what is currently requested. */
  items?: string[];
  /** Shown above the fields, e.g. that co-applicants have their own link. */
  note?: string;
  /** Sample mode: made-up details, the send is simulated and nothing is called or recorded. */
  sample?: ComposerSample | null;
  onSent?: () => void;
  /** Runs after Confirm send and before the email goes, e.g. saving the request it describes. False (or a failure) stops the send. */
  beforeSend?: () => Promise<boolean>;
};
const SAMPLE_FROM = 'Sample Broker <notifications@margin.com.au>';

/** The email as the client will see it. Links are shown but go nowhere here: the real address exists only once the email is sent. */
function Preview({ body, kind, label }: { body: string; kind: ConnectEmailKind; label: string }) {
  const html = useMemo(() => renderEmailHtml(body, kind, '#'), [body, kind]);
  return <div role="region" aria-label={label} data-testid="email-preview" className="min-h-24 rounded-md border border-border bg-white p-4 text-left break-words [overflow-wrap:anywhere]" onClick={event => { if ((event.target as HTMLElement).closest('a')) event.preventDefault(); }} dangerouslySetInnerHTML={{ __html: html }} />;
}

/**
 * Writes and sends one email to a client. Two steps: edit with a live preview, then a confirm view; only "Confirm
 * send" sends. Opening, typing and previewing never create or change a link, and nothing is ever sent automatically.
 */
export function ConnectEmailComposer({ open, onOpenChange, kind, clientName, target, items, note, sample, onSent, beforeSend }: Props) {
  const [context, setContext] = useState<ConnectEmailContext | null>(null); const [loadError, setLoadError] = useState('');
  const [to, setTo] = useState(''); const [subject, setSubject] = useState(''); const [body, setBody] = useState('');
  const [step, setStep] = useState<'edit' | 'confirm'>('edit'); const [problems, setProblems] = useState<FieldProblems>({});
  const [sending, setSending] = useState(false); const [failure, setFailure] = useState(''); const [attemptId, setAttemptId] = useState('');
  const area = useRef<HTMLTextAreaElement>(null);
  const targetKey = target.factFindId ?? target.leadId ?? ''; const itemsKey = (items ?? []).join('\n');

  useEffect(() => {
    if (!open) return;
    let live = true;
    setStep('edit'); setProblems({}); setFailure(''); setLoadError(''); setContext(null); setSending(false);
    const fill = (details: ConnectEmailContext) => {
      if (!live) return;
      setContext(details); setTo(details.clientEmail ?? '');
      setSubject(kind === 'document_request' ? DOCUMENT_REQUEST_SUBJECT : '');
      const starter = kind === 'document_request' ? documentRequestBody({ firstName: details.clientFirstName, items: items ?? [], brokerName: details.brokerName }) : generalBody({ firstName: details.clientFirstName, brokerName: details.brokerName });
      // Without an active link the link line is left out rather than prefilled with something that cannot be sent.
      setBody(details.linkAvailable ? starter : starter.replace(`${SECURE_LINK}\n\n`, ''));
    };
    if (sample) fill({ from: SAMPLE_FROM, replyTo: 'sample.broker@margin.com.au', clientEmail: sample.clientEmail, clientFirstName: sample.firstName, brokerName: sample.brokerName, linkAvailable: sample.linkAvailable });
    else prepareConnectEmail(target).then(fill).catch(error => { if (live) setLoadError((error as Error).message || 'Could not open the email. Please try again.'); });
    return () => { live = false; };
  }, [open, kind, targetKey, itemsKey, !!sample]); // eslint-disable-line react-hooks/exhaustive-deps

  const linkAvailable = !!context?.linkAvailable;
  const insertLink = () => {
    const field = area.current; const next = insertLinkToken(body, field?.selectionStart ?? body.length, field?.selectionEnd ?? body.length);
    setBody(next.body);
    requestAnimationFrame(() => { field?.focus(); field?.setSelectionRange(next.cursor, next.cursor); });
  };
  const review = () => {
    const found = emailProblems({ to, subject, body, linkAvailable });
    setProblems(found);
    if (Object.keys(found).length) return;
    // A fresh attempt for each review: pressing Confirm twice, or retrying after a dropped connection, reuses it and cannot send twice.
    setAttemptId(crypto.randomUUID()); setFailure(''); setStep('confirm');
  };
  const confirm = async () => {
    if (sending) return;
    const recipient = to.trim();
    setSending(true); setFailure('');
    try {
      if (beforeSend && !(await beforeSend().catch(() => false))) { setFailure('The document request could not be saved, so no email was sent.'); return; }
      if (sample) { toast.success(`Sample mode — no email was sent to ${recipient}`, { description: 'Nothing was sent, saved or recorded.' }); onOpenChange(false, true); return; }
      const result = await sendConnectEmail(target, { kind, to: recipient, subject: cleanSubject(subject), body, attemptId });
      if (result.logged) toast.success(`Email sent to ${recipient}`, { description: 'Recorded in the audit trail and the deal timeline.' });
      else toast.warning(`The email WAS sent to ${recipient}, but it could not be recorded in the audit trail.`, { description: 'Please do not send it again.', duration: 20_000 });
      onOpenChange(false, true); onSent?.();
    } catch (error) {
      const message = error instanceof ConnectEmailError ? error.message : 'The email was not sent. Please try again.';
      setFailure(message); toast.error(message);
    } finally { setSending(false); }
  };
  const warnings = step === 'confirm' ? sendWarnings({ to, onFile: context?.clientEmail, kind, body }) : [];
  const title = kind === 'document_request' ? 'Document request email' : 'Email';
  const fieldError = (key: keyof FieldProblems) => problems[key] ? <p role="alert" className="text-xs font-medium text-destructive" data-testid={`problem-${key}`}>{problems[key]}</p> : null;

  return <Dialog open={open} onOpenChange={next => { if (!sending) onOpenChange(next); }}>
    <DialogContent className="ff-paper w-[calc(100vw-1rem)] sm:max-w-4xl max-h-[92dvh] overflow-y-auto p-4 sm:p-6" data-testid="email-composer">
      <DialogHeader>
        <DialogTitle>{step === 'confirm' ? `Review and send — ${clientName}` : `${title} — ${clientName}`}</DialogTitle>
        <DialogDescription>{step === 'confirm' ? 'Check it over. Nothing is sent until you press Confirm send.' : 'Write the email, then review it before it goes. Replies come back to you.'}</DialogDescription>
      </DialogHeader>
      {sample && <p className="rounded-md border border-border bg-muted px-3 py-2 text-xs font-semibold" data-testid="composer-sample">Sample mode — no email will be sent</p>}
      {loadError ? <p role="alert" className="text-sm text-destructive">{loadError}</p> : !context ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" />Opening…</p>
        : step === 'edit' ? <div className="grid gap-5 md:grid-cols-2">
          <div className="space-y-3 min-w-0">
            {note && <p className="text-xs text-muted-foreground">{note}</p>}
            <div className="space-y-1"><Label htmlFor="ce-to">To</Label><Input id="ce-to" type="email" inputMode="email" autoComplete="off" className="h-11 sm:h-10" value={to} onChange={event => setTo(event.target.value)} />{!context.clientEmail && <p className="text-xs text-muted-foreground">There is no email saved for this client — type one.</p>}{fieldError('to')}</div>
            <div className="space-y-1"><Label htmlFor="ce-subject">Subject</Label><Input id="ce-subject" className="h-11 sm:h-10" maxLength={SUBJECT_MAX} value={subject} onChange={event => setSubject(event.target.value)} />{fieldError('subject')}</div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2"><Label htmlFor="ce-body">Message</Label>
                <Button type="button" variant="outline" className="h-10 sm:h-8 gap-1.5 px-3 text-xs" disabled={!linkAvailable} data-testid="insert-link" onClick={insertLink}><Link2 className="w-3.5 h-3.5" />Insert client link</Button></div>
              <Textarea id="ce-body" ref={area} rows={14} maxLength={BODY_MAX} className="text-sm leading-6" value={body} onChange={event => setBody(event.target.value)} />
              {fieldError('body')}
              {linkAvailable ? <p className="text-xs text-muted-foreground">{SECURE_LINK} becomes a “{LINK_TEXT[kind]}” link to the client’s personal page. Lines starting with • or - become a bullet list.</p>
                : <p className="rounded-md border border-border bg-muted px-3 py-2 text-xs" data-testid="no-link-notice">This client has no active personal link, so a link can’t be inserted. Issue one first with Copy link or New link on the fact find, then come back. Opening this email never creates a link.</p>}
            </div>
          </div>
          <div className="space-y-1 min-w-0"><p className="text-sm font-medium">Preview — as the client will see it</p><Preview body={body} kind={kind} label="Email preview" /></div>
        </div> : <div className="space-y-4" data-testid="email-confirm">
          <dl className="grid grid-cols-[4.5rem_1fr] gap-x-3 gap-y-1.5 text-sm">
            <dt className="text-muted-foreground">From</dt><dd className="break-words min-w-0" data-testid="confirm-from">{context.from}{context.replyTo && <span className="block text-xs text-muted-foreground">Replies go to {context.replyTo}</span>}</dd>
            <dt className="text-muted-foreground">To</dt><dd className="break-words min-w-0 font-medium" data-testid="confirm-to">{to.trim()}</dd>
            <dt className="text-muted-foreground">Subject</dt><dd className="break-words min-w-0" data-testid="confirm-subject">{cleanSubject(subject)}</dd>
          </dl>
          {note && <p className="text-sm" data-testid="confirm-note">{note}</p>}
          {warnings.map(warning => <p key={warning} role="alert" data-testid="send-warning" className="flex gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900"><TriangleAlert className="w-4 h-4 mt-0.5 shrink-0" aria-hidden />{warning}</p>)}
          <Preview body={body} kind={kind} label="Email to be sent" />
          {failure && <p role="alert" data-testid="send-failure" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">{failure} Your message is still here.</p>}
        </div>}
      <DialogFooter className="gap-2">
        {step === 'confirm' ? <>
          <Button variant="ghost" className="h-11 sm:h-10 gap-2" disabled={sending} onClick={() => setStep('edit')}><ArrowLeft className="w-4 h-4" />Back to edit</Button>
          <Button className="h-11 sm:h-10 gap-2" disabled={sending} data-testid="confirm-send" onClick={() => void confirm()}>{sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}{sending ? 'Sending…' : 'Confirm send'}</Button>
        </> : <>
          <Button variant="ghost" className="h-11 sm:h-10" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button className="h-11 sm:h-10 gap-2" disabled={!context} data-testid="review-send" onClick={review}>Review and send</Button>
        </>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

/** "Send email" on a client or deal: opens the composer for an ad-hoc email. */
export function SendClientEmailButton({ leadId, clientName, sample, className }: { leadId: string; clientName: string; sample?: ComposerSample | null; className?: string }) {
  const [open, setOpen] = useState(false);
  return <>
    <Button variant="outline" size="sm" className={className ?? 'gap-1.5'} data-testid="send-client-email" onClick={() => setOpen(true)}><Mail className="w-4 h-4" /> Send email</Button>
    <ConnectEmailComposer open={open} onOpenChange={setOpen} kind="general" clientName={clientName} target={{ leadId }} sample={sample} />
  </>;
}
