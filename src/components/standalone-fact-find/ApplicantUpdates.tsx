import { useEffect, useState, type ReactNode } from 'react';
import { ListPlus, Loader2, Send, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DOCUMENT_REQUEST_SUBJECT, OUTSTANDING_SUBJECT, documentRequestBody, outstandingBody, type OutstandingPurpose } from '../../../supabase/functions/_shared/connectEmail';
import { documentUpdates, fixLabel, hasUpdates, selectUpdates, updatesSummary } from '../../../supabase/functions/_shared/documentUpdates';
import { FACT_FIND_CHANGED } from '../../../supabase/functions/_shared/factFindDocuments';
import { firstNameOf } from '../../../supabase/functions/_shared/documentRecipients';
import { EmailPreview } from '@/components/ConnectEmailComposer';
import { ConnectEmailError, previewUpdates, sendUpdates, type UpdatePreview } from '@/lib/connectEmailApi';
import { sampleComposer } from '@/lib/factFindRequest';
import type { FactFindApplicantRow, FactFindRow } from '@/lib/factFindBroker';
import { toast } from 'sonner';

export type Sample = (change: (find: FactFindRow) => FactFindRow) => void;
const patch = (find: FactFindRow, id: string, doc_updates: FactFindApplicantRow['doc_updates']): FactFindRow => ({ ...find, fact_find_applicants: find.fact_find_applicants.map(person => person.id === id ? { ...person, doc_updates } : person) });

/** Adds a rejected document to one applicant's pending updates, or takes it off. Never emails anyone. */
export async function askReupload(applicant: FactFindApplicantRow, item: string, on: boolean, onSample?: Sample) {
  if (onSample) { onSample(find => { const next = { ...(find.fact_find_applicants.find(person => person.id === applicant.id)?.doc_updates ?? {}) }; delete next[item]; if (on) next[item] = { at: new Date().toISOString(), reupload: true }; return patch(find, applicant.id, next); }); return; }
  const { error } = await supabase.rpc('fact_find_ask_reupload', { _applicant_id: applicant.id, _item: item, _on: on });
  if (error) throw new Error(error.code === '42501' ? 'You don’t have access to change documents on this fact find.' : error.code === '22023' ? error.message : 'Could not update the pending list. Please try again.');
}
/** Sample mode: the email as it would read, built on screen by the same rules as the server. */
export function sampleUpdatePreview(find: FactFindRow, applicant: FactFindApplicantRow, only?: { items: string[]; dealItems: string[]; /** Of those, the ones sent back. */ dealBack?: string[]; purpose?: OutstandingPurpose }): UpdatePreview {
  const details = sampleComposer(find); const person = details.recipients.find(row => row.applicantId === applicant.id); const all = documentUpdates(applicant, find.doc_purpose, !!only); const updates = only ? selectUpdates(all, only.items) ?? all : all;
  const lines = (kind: string) => updates.lines.filter(line => line.kind === kind).map(line => line.label); const back = only?.dealBack ?? [];
  return { from: 'Sample Broker <notifications@margin.com.au>', replyTo: null, to: person?.email ?? 'sample.client@example.com', badEmail: null, subject: only?.purpose ? OUTSTANDING_SUBJECT[only.purpose] : DOCUMENT_REQUEST_SUBJECT, held: updates.held.map(item => item.name), body: only?.purpose ? outstandingBody({ purpose: only.purpose, firstName: person?.firstName, fix: [...lines('reupload'), ...back].map(fixLabel), waiting: [...lines('outstanding'), ...only.dealItems.filter(item => !back.includes(item))], brokerName: details.brokerName }) : documentRequestBody({ firstName: person?.firstName, items: [...updates.lines.map(line => line.label), ...(only?.dealItems ?? [])], brokerName: details.brokerName }) };
}
/** Sample mode: marks everything waiting (or just the entries an email carried) as emailed, on screen only. */
export const sampleUpdatesSent = (latest: FactFindRow, applicantId: string, carried?: string[]) => { const person = latest.fact_find_applicants.find(row => row.id === applicantId)!; return patch(latest, applicantId, Object.fromEntries(Object.entries(person.doc_updates ?? {}).map(([key, entry]) => [key, carried && !carried.includes(key) ? entry : { ...entry, sent_at: entry.sent_at ?? new Date().toISOString() }]))); };
/**
 * One applicant's own panel actions: what they have not been told yet, and “Send updates to …”.
 * “Request more documents” opens the one Request documents flow on this person. The one update email goes from the send window, to this applicant alone.
 */
export function ApplicantUpdates({ find, applicant, onRequestMore, onChanged, onSample }: { find: FactFindRow; applicant: FactFindApplicantRow; /** Opens Request documents on this person. */ onRequestMore?: () => void; onChanged?: () => void | Promise<void>; onSample?: Sample }) {
  const [sending, setSending] = useState(false); const [busy, setBusy] = useState('');
  const updates = documentUpdates(applicant, find.doc_purpose); const pending = updates.lines.filter(line => line.pending); const first = firstNameOf(applicant.name);
  const refresh = async () => { await onChanged?.(); window.dispatchEvent(new Event(FACT_FIND_CHANGED)); };
  const ask = async (key: string, on: boolean) => { setBusy(key); try { await askReupload(applicant, key, on, onSample); await refresh(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(''); } };
  return <div className={pending.length ? 'rounded-xl bg-muted/70 p-3 space-y-2' : 'space-y-2'} data-testid="applicant-updates" data-applicant={applicant.name} data-pending={pending.length}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">{pending.length > 0 && <p className="text-sm font-semibold">Updates for {applicant.name}</p>}<p className="text-xs text-muted-foreground" role="status" data-testid="updates-summary">{updatesSummary(updates)}</p></div>
      <div className="flex flex-wrap gap-2">
        {onRequestMore && <Button variant="ghost" size="sm" className="h-10 sm:h-8 gap-1.5 text-[13px]" aria-label={`Request more documents from ${applicant.name}`} data-testid="request-more" onClick={onRequestMore}><ListPlus className="h-4 w-4" />Request more documents</Button>}
        {hasUpdates(updates) && <Button variant="outline" size="sm" className="h-auto min-h-10 sm:min-h-8 gap-1.5 whitespace-normal bg-card text-[13px]" data-testid="send-updates" onClick={() => setSending(true)}><Send className="h-4 w-4 shrink-0" />Send updates to {applicant.name}</Button>}
      </div>
    </div>
    {pending.length > 0 && <ul className="space-y-1 text-sm" data-testid="pending-updates">{pending.map(line => <li key={line.key} className="flex items-center gap-2"><span className="min-w-0 break-words">• {line.label}</span>
      {line.kind === 'reupload' && <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0 text-muted-foreground" disabled={!!busy} aria-label={`Don’t ask for ${line.name} again yet`} title="Take off this list — it stays rejected" onClick={() => void ask(line.key, false)}><X className="h-4 w-4" /></Button>}</li>)}</ul>}
    <SendUpdates open={sending} find={find} applicant={applicant} onClose={() => setSending(false)} onSent={refresh} onSample={onSample} />
  </div>;
}

const Row = ({ label, children }: { label: string; children: ReactNode }) => <><dt className="text-muted-foreground">{label}</dt><dd className="min-w-0 break-words">{children}</dd></>;
/** The one place an update email goes from. It shows the server's own version of the email, and only Confirm send sends it. */
function SendUpdates({ open, find, applicant, onClose, onSent, onSample }: { open: boolean; find: FactFindRow; applicant: FactFindApplicantRow; onClose: () => void; onSent: () => Promise<void>; onSample?: Sample }) {
  const [shown, setShown] = useState<UpdatePreview | null>(null); const [problem, setProblem] = useState(''); const [sending, setSending] = useState(false); const sample = !!onSample;
  useEffect(() => {
    if (!open) return; let live = true; setShown(null); setProblem('');
    if (sample) setShown(sampleUpdatePreview(find, applicant)); else previewUpdates(find.id, applicant.id).then(preview => { if (live) setShown(preview); }).catch(e => { if (live) setProblem((e as Error).message); });
    return () => { live = false; };
  }, [open, applicant.id, sample]); // eslint-disable-line react-hooks/exhaustive-deps
  const send = async () => {
    if (!shown?.to || sending) return; setSending(true); setProblem('');
    try {
      if (onSample) {
        onSample(latest => sampleUpdatesSent(latest, applicant.id));
        toast.success(`Sample mode — no email was sent to ${applicant.name}`);
      } else {
        const { logged } = await sendUpdates(find.id, applicant.id, { to: shown.to, body: shown.body });
        if (logged) toast.success(`Updates sent to ${applicant.name}`, { description: `One email to ${shown.to}. Nobody else was emailed.` });
        else toast.warning(`The email WAS sent to ${applicant.name}, but it could not be fully recorded.`, { description: 'Please do not send it again.', duration: 20_000 });
      }
      onClose(); await onSent();
    } catch (e) { const message = e instanceof ConnectEmailError ? e.message : 'The email was not sent. Please try again.'; setProblem(message); toast.error(message); }
    finally { setSending(false); }
  };
  return <Dialog open={open} onOpenChange={next => { if (!next && !sending) onClose(); }}><DialogContent className="ff-paper sm:max-w-2xl max-h-[92dvh] overflow-y-auto" data-testid="send-updates-dialog">
    <DialogHeader><DialogTitle>Send updates to {applicant.name}</DialogTitle><DialogDescription>One email, to {applicant.name} only, with their own upload link. It lists what they still need to send. Nothing goes until you press Confirm send.</DialogDescription></DialogHeader>
    {sample && <p className="rounded-md border border-border bg-muted px-3 py-2 text-xs font-semibold">Sample mode — no email will be sent</p>}
    {!shown && !problem && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Opening…</p>}
    {shown && <div className="space-y-4">
      <dl className="grid grid-cols-[4.5rem_1fr] gap-x-3 gap-y-1.5 text-sm">
        <Row label="To"><span className="font-medium" data-testid="updates-to">{applicant.name}{shown.to && ` — ${shown.to}`}</span></Row><Row label="From">{shown.from}</Row><Row label="Subject">{shown.subject}</Row>
      </dl>
      {!shown.to && <p role="alert" className="text-sm font-medium text-destructive">{applicant.name} has {shown.badEmail ? `an email address that is not valid (${shown.badEmail})` : 'no email address saved'}. Add a valid one on the deal first.</p>}
      {shown.held.length > 0 && <p className="text-sm text-muted-foreground" data-testid="updates-held">Not in this email: {shown.held.join(', ')}. Rejected, but you haven’t asked for {shown.held.length === 1 ? 'it' : 'them'} again yet.</p>}
      <EmailPreview body={shown.body} kind="document_request" label={`Email to ${applicant.name}`} />
    </div>}
    {problem && <p role="alert" data-testid="updates-problem" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">{problem}</p>}
    <DialogFooter className="gap-2"><Button variant="ghost" className="h-11 sm:h-10" disabled={sending} onClick={onClose}>Close — don’t send</Button><Button className="h-11 sm:h-10 gap-2" disabled={!shown?.to || sending} data-testid="confirm-updates" onClick={() => void send()}>{sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}{sending ? 'Sending…' : 'Confirm send'}</Button></DialogFooter>
  </DialogContent></Dialog>;
}
