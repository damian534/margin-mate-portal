import { useRef, useState } from 'react';
import { Loader2, MailWarning } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { sampleCloseEntry, type CloseEntry, type CloseTarget } from '@/lib/closeFile';
import { reminderSender } from '../../supabase/functions/_shared/factFindReminders';
import { CLOSE_OFF_REASON, CLOSE_OFF_SAFEGUARD, defaultWording, renderCloseOff, type CloseOffEmail, type CloseOffPreview, type CloseOffResult, type PreviewResult } from '../../supabase/functions/_shared/closeOff';

export interface CloseOffApi { preview: (leadId: string) => Promise<PreviewResult>; send: (leadId: string, email: CloseOffEmail) => Promise<CloseOffResult> }
async function call<T>(body: Record<string, unknown>, fallback: T): Promise<T> {
  const { data, error } = await supabase.functions.invoke('deal-close-off', { body });
  if (error) { try { const detail = await (error as any).context?.json?.(); if (detail?.error) return { ...fallback, ...detail, ok: false }; } catch { /* keep the plain message */ } return fallback; }
  return data as T;
}
/** The server step. The recipient is always read from the deal on the server; `send` only repeats what the preview showed. */
export const closeOffApi: CloseOffApi = {
  preview: leadId => call<PreviewResult>({ mode: 'preview', lead_id: leadId }, { ok: false, error: 'The close-off email could not be prepared. Please try again.' }),
  send: (leadId, email) => call<CloseOffResult>({ mode: 'send', confirm: true, lead_id: leadId, to: email.to, subject: email.subject, body: email.body }, { ok: false, emailed: false, error: 'The request did not go through. Check the deal’s timeline before trying again: if no close-off email is recorded there, nothing was sent and the file is still open.' }),
};

const count = (n: number, one: string) => `${n} working ${one}${n === 1 ? '' : 's'}`;
/** What the confirmation says will happen. */
export const closeOffPoints = (p: CloseOffPreview) => [
  `Confirming emails ${p.name} at ${p.to} with the saved “Close-off final” wording shown below.`,
  `It cancels their personal links (fact-find and document portal links): ${count(p.links, 'fact-find link')} and ${count(p.portalLinks, 'document portal link')} stop working.`,
  `It moves the file${p.stageLabel ? (p.onboarding === false ? ` from ${p.stageLabel}` : ` from Onboarding (${p.stageLabel})`) : ''} to the Lost board with the reason “${CLOSE_OFF_REASON}”, recorded on the timeline with your name and the time.`,
  'Nothing is deleted: the contact, deal, fact find, documents, notes, tasks and timeline are all kept, and the file can be reopened from the Lost board.' + (p.onboarding === false ? ` Reopening returns it to Onboarding (Pending Fact Find), not ${p.stageLabel ?? 'the stage it is in now'} — move it back by hand if needed.` : ''),
  'The email is sent first. If it cannot be sent, the file stays open and nothing changes.',
  CLOSE_OFF_SAFEGUARD,
];
/** Sample mode: the default wording with made-up details. Nothing is read or called. */
export function sampleCloseOffPreview(target: CloseTarget): PreviewResult {
  const email = renderCloseOff(defaultWording(), { first_name: target.name.split(' ')[0] || 'there', broker_name: 'Sample Broker' });
  return email.ok === false ? { ok: false, error: email.error } : { ok: true, preview: { name: target.name, to: 'sample.client@example.com', ...reminderSender('broker', { name: 'Sample Broker', email: 'sample.broker@margin.com.au' }), subject: email.subject, body: email.body, stageLabel: target.stageLabel ?? null, onboarding: target.onboarding !== false, links: target.links ?? 0, portalLinks: 0 } };
}

/** "Send close-off email and close file" — emails the client, then closes the file. Sits beside Close file, never looks like delete. */
export const CloseOffButton = ({ name, onClick, disabled, className = '' }: { name: string; onClick: () => void; disabled?: boolean; className?: string }) => <Button type="button" variant="outline" size="sm" data-testid="close-off" disabled={disabled}
  aria-label={`Send the close-off email to ${name} and close the file`} title="Shows the email and asks you to confirm first. Nothing is sent or closed until you confirm."
  className={`gap-1.5 border-warning/60 text-foreground hover:bg-warning/15 hover:text-foreground ${className}`} onClick={event => { event.stopPropagation(); onClick(); }}><MailWarning className="w-3.5 h-3.5 text-warning" aria-hidden />Send close-off email and close file</Button>;

interface DialogProps { target: CloseTarget | null; preview: PreviewResult | null; busy: boolean; failure: string | null; spent: boolean; sample?: boolean; onCancel: () => void; onConfirm: (preview: CloseOffPreview) => void }
/** The preview and explicit confirmation. Nothing is sent or closed unless the confirm button is pressed. */
export function CloseOffDialog({ target, preview, busy, failure, spent, sample, onCancel, onConfirm }: DialogProps) {
  const ready = preview?.ok === true ? preview.preview : null;
  return <AlertDialog open={!!target} onOpenChange={open => { if (!open && !busy) onCancel(); }}>
    <AlertDialogContent className="ff-paper sm:max-w-2xl max-h-[90vh] overflow-y-auto" data-testid="close-off-dialog">
      {target && <>
        <AlertDialogHeader><AlertDialogTitle>Send the close-off email and close the file for {target.name}?</AlertDialogTitle>
          <AlertDialogDescription asChild><div className="space-y-3 text-left text-sm text-muted-foreground">
            {!preview && <p className="flex items-center gap-2" data-testid="close-off-loading"><Loader2 className="w-4 h-4 animate-spin" /> Preparing the email… nothing has been sent.</p>}
            {preview?.ok === false && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-foreground" data-testid="close-off-blocked">{preview.error} Nothing was sent and the file is still open.</p>}
            {ready && <>
              <p className="font-semibold text-foreground" data-testid="close-off-lead">Nothing is sent or closed until you press “Send email and close file”. Cancel does nothing.</p>
              <ul className="list-disc pl-5 space-y-1" data-testid="close-off-points">{closeOffPoints(ready).map(line => <li key={line}>{line}</li>)}</ul>
              {sample && <p data-testid="close-off-sample">Sample mode — confirming changes this screen only. No email is sent and nothing is saved.</p>}
            </>}
          </div></AlertDialogDescription></AlertDialogHeader>
        {ready && <div className="rounded-md border bg-card text-sm" data-testid="close-off-email">
          <dl className="border-b px-4 py-3 space-y-1">
            <div className="flex gap-2"><dt className="w-16 shrink-0 text-muted-foreground">Client</dt><dd data-testid="close-off-name">{ready.name}</dd></div>
            <div className="flex gap-2"><dt className="w-16 shrink-0 text-muted-foreground">To</dt><dd className="font-semibold break-all" data-testid="close-off-to">{ready.to}</dd></div>
            <div className="flex gap-2"><dt className="w-16 shrink-0 text-muted-foreground">From</dt><dd className="break-all" data-testid="close-off-from">{ready.from}</dd></div>
            <div className="flex gap-2"><dt className="w-16 shrink-0 text-muted-foreground">Reply-To</dt><dd className="break-all" data-testid="close-off-reply-to">{ready.replyTo ?? 'Not set — replies go to the From address'}</dd></div>
            <div className="flex gap-2"><dt className="w-16 shrink-0 text-muted-foreground">Subject</dt><dd className="font-semibold break-words min-w-0" data-testid="close-off-subject">{ready.subject}</dd></div>
          </dl>
          <div className="px-4 py-4 leading-6 whitespace-pre-line break-words" data-testid="close-off-body">{ready.body}</div>
        </div>}
        {failure && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm" data-testid="close-off-failure">{failure}</p>}
        <AlertDialogFooter className="gap-2">
          <Button variant="ghost" className="h-11 sm:h-10" disabled={busy} data-testid="cancel-close-off" onClick={onCancel}>{spent || preview?.ok === false ? 'Close' : 'Cancel'}</Button>
          {ready && !spent && <Button variant="outline" className="h-11 sm:h-10 gap-2 font-semibold border-warning bg-warning/15 hover:bg-warning/25 text-foreground hover:text-foreground" disabled={busy} data-testid="confirm-close-off" onClick={() => onConfirm(ready)}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <MailWarning className="w-4 h-4" />}{busy ? 'Sending…' : 'Send email and close file'}</Button>}
        </AlertDialogFooter>
      </>}
    </AlertDialogContent>
  </AlertDialog>;
}

/**
 * The manual close-off flow behind the button: opens the preview, and only on confirm sends the email and closes the
 * file through the one server step. The caller is told of a change only when the file really was closed.
 */
export function useCloseOff({ sample, lostStatus = 'lost', api = closeOffApi, onChanged }: { sample: boolean; lostStatus?: string; api?: CloseOffApi; onChanged: (leadId: string, entry: CloseEntry) => void | Promise<void> }) {
  const [target, setTarget] = useState<CloseTarget | null>(null); const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [busy, setBusy] = useState(false); const [failure, setFailure] = useState<string | null>(null); const [spent, setSpent] = useState(false);
  const opening = useRef(0);
  const ask = (next: CloseTarget) => {
    const mine = ++opening.current;
    setTarget(next); setFailure(null); setSpent(false); setPreview(sample ? sampleCloseOffPreview(next) : null);
    if (!sample) void api.preview(next.lead.id).catch((): PreviewResult => ({ ok: false, error: 'The close-off email could not be prepared. Please try again.' })).then(result => { if (opening.current === mine) setPreview(result); });
  };
  const cancel = () => { opening.current++; setTarget(null); setPreview(null); setFailure(null); };
  const confirm = async (shown: CloseOffPreview) => {
    if (!target || busy) return;
    setBusy(true); setFailure(null);
    try {
      if (sample) {
        const entry: CloseEntry = { ...sampleCloseEntry(target, CLOSE_OFF_REASON, lostStatus), emailed_to: shown.to, email_subject: shown.subject };
        toast.success(`File closed for ${target.name} — moved to Lost`, { description: 'Sample mode — this screen only. No email was sent and nothing was saved.' });
        cancel(); await onChanged(target.lead.id, entry); return;
      }
      const result = await api.send(target.lead.id, { to: shown.to, subject: shown.subject, body: shown.body }).catch((): CloseOffResult => ({ ok: false, emailed: false, error: 'The request did not go through. Check the deal’s timeline before trying again: if no close-off email is recorded there, nothing was sent and the file is still open.' }));
      if (result.ok === false) {
        setFailure(result.error); setSpent(result.emailed);
        toast.error(result.emailed ? `Email sent to ${target.name}, but the file was not closed` : `Nothing was sent to ${target.name} — the file is still open`, { description: result.error });
        return;
      }
      toast.success(`Close-off email sent to ${result.sent_to} — file closed for ${target.name}`, { description: 'Moved to Lost with the reason “Closed off, no response”. Everything was kept; reopen it from the Lost board.' });
      cancel(); await onChanged(target.lead.id, result.entry as unknown as CloseEntry);
    } finally { setBusy(false); }
  };
  return { ask, busy, dialog: <CloseOffDialog target={target} preview={preview} busy={busy} failure={failure} spent={spent} sample={sample} onCancel={cancel} onConfirm={shown => void confirm(shown)} /> };
}
