import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ListPlus, Loader2, Plus, Send, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DOCUMENT_REQUEST_SUBJECT, documentRequestBody } from '../../../supabase/functions/_shared/connectEmail';
import { documentUpdates, hasUpdates, selectUpdates, updatesSummary } from '../../../supabase/functions/_shared/documentUpdates';
import { CUSTOM_NAME_MAX, CUSTOM_NOTE_MAX, FACT_FIND_CHANGED, REQUEST_SECTIONS, hasRequest } from '../../../supabase/functions/_shared/factFindDocuments';
import { firstNameOf } from '../../../supabase/functions/_shared/documentRecipients';
import { EmailPreview } from '@/components/ConnectEmailComposer';
import { ConnectEmailError, previewUpdates, sendUpdates, type UpdatePreview } from '@/lib/connectEmailApi';
import { addExtraDocument, applyRequest, sampleComposer, startingSelection } from '@/lib/factFindRequest';
import type { FactFindApplicantRow, FactFindRow } from '@/lib/factFindBroker';
import { saveRequest } from './FactFindRequest';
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
export function sampleUpdatePreview(find: FactFindRow, applicant: FactFindApplicantRow, only?: { items: string[]; pageItems: string[] }): UpdatePreview {
  const details = sampleComposer(find); const person = details.recipients.find(row => row.applicantId === applicant.id); const all = documentUpdates(applicant, find.doc_purpose, !!only); const updates = only ? selectUpdates(all, only.items) ?? all : all;
  return { from: 'Sample Broker <notifications@margin.com.au>', replyTo: null, to: person?.email ?? 'sample.client@example.com', badEmail: null, subject: DOCUMENT_REQUEST_SUBJECT, held: updates.held.map(item => item.name), body: documentRequestBody({ firstName: person?.firstName, items: updates.lines.map(line => line.label), pageItems: only?.pageItems, brokerName: details.brokerName }) };
}
/** Sample mode: marks everything waiting (or just the entries an email carried) as emailed, on screen only. */
export const sampleUpdatesSent = (latest: FactFindRow, applicantId: string, carried?: string[]) => { const person = latest.fact_find_applicants.find(row => row.id === applicantId)!; return patch(latest, applicantId, Object.fromEntries(Object.entries(person.doc_updates ?? {}).map(([key, entry]) => [key, carried && !carried.includes(key) ? entry : { ...entry, sent_at: entry.sent_at ?? new Date().toISOString() }]))); };
/** Adds one document to one applicant's request and saves it straight away. Everyone else's request is left alone. */
async function addDocument(find: FactFindRow, applicant: FactFindApplicantRow, entry: { name: string; section: string; note: string }, onSample?: Sample) {
  let current = applicant;
  if (!onSample) {
    // Read again first, so an item a colleague has just added is never dropped.
    const { data, error } = await supabase.from('fact_find_applicants').select('doc_request,doc_mode,signed_at').eq('id', applicant.id).maybeSingle();
    if (error || !data) throw new Error('Could not save this document. Please try again.');
    current = { ...applicant, ...(data as unknown as Partial<FactFindApplicantRow>) };
  }
  // Someone with no request yet gets only this document: the usual starting ticks are a suggestion, not a request.
  const base = hasRequest(current.doc_request) || (current.signed_at && current.doc_mode !== 'manual') ? startingSelection(current, find.doc_purpose) : { items: [], custom: [] };
  const result = addExtraDocument([current], { [current.id]: base }, entry, find.doc_purpose);
  if (!('selections' in result)) throw new Error(result.problem);
  if (onSample) onSample(latest => applyRequest(latest, result.selections, 'Sample Broker').find);
  else await saveRequest({ ...find, fact_find_applicants: find.fact_find_applicants.map(person => person.id === current.id ? current : person) }, result.selections);
}

/**
 * One applicant's own panel actions: what they have not been told yet, “Request more documents” and “Send updates to …”.
 * Saving and reviewing only add to the pending list; the one email goes from the send window, to this applicant alone.
 */
export function ApplicantUpdates({ find, applicant, adding, onAdding, onChanged, onSample }: { find: FactFindRow; applicant: FactFindApplicantRow; /** The section the “Request more documents” window is open on, or null. */ adding: string | null; onAdding: (section: string | null) => void; onChanged?: () => void | Promise<void>; onSample?: Sample }) {
  const [sending, setSending] = useState(false); const [busy, setBusy] = useState('');
  const updates = documentUpdates(applicant, find.doc_purpose); const pending = updates.lines.filter(line => line.pending); const first = firstNameOf(applicant.name);
  const refresh = async () => { await onChanged?.(); window.dispatchEvent(new Event(FACT_FIND_CHANGED)); };
  const ask = async (key: string, on: boolean) => { setBusy(key); try { await askReupload(applicant, key, on, onSample); await refresh(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(''); } };
  return <div className={pending.length ? 'rounded-xl bg-muted/70 p-3 space-y-2' : 'space-y-2'} data-testid="applicant-updates" data-applicant={applicant.name} data-pending={pending.length}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">{pending.length > 0 && <p className="text-sm font-semibold">Updates for {applicant.name}</p>}<p className="text-xs text-muted-foreground" role="status" data-testid="updates-summary">{updatesSummary(updates)}</p></div>
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" size="sm" className="h-10 sm:h-8 gap-1.5 text-[13px]" aria-label={`Request more documents from ${applicant.name}`} data-testid="request-more" onClick={() => onAdding('Additional')}><ListPlus className="h-4 w-4" />Request more documents</Button>
        {hasUpdates(updates) && <Button variant="outline" size="sm" className="h-auto min-h-10 sm:min-h-8 gap-1.5 whitespace-normal bg-card text-[13px]" data-testid="send-updates" onClick={() => setSending(true)}><Send className="h-4 w-4 shrink-0" />Send updates to {applicant.name}</Button>}
      </div>
    </div>
    {pending.length > 0 && <ul className="space-y-1 text-sm" data-testid="pending-updates">{pending.map(line => <li key={line.key} className="flex items-center gap-2"><span className="min-w-0 break-words">• {line.label}</span>
      {line.kind === 'reupload' && <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0 text-muted-foreground" disabled={!!busy} aria-label={`Don’t ask for ${line.name} again yet`} title="Take off this list — it stays rejected" onClick={() => void ask(line.key, false)}><X className="h-4 w-4" /></Button>}</li>)}</ul>}
    <RequestMore find={find} applicant={applicant} section={adding} first={first} held={updates.held} summary={updatesSummary(updates)} busy={busy} onAsk={key => void ask(key, true)} onClose={() => onAdding(null)} onSaved={refresh} onSample={onSample} onSend={() => { onAdding(null); setSending(true); }} />
    <SendUpdates open={sending} find={find} applicant={applicant} onClose={() => setSending(false)} onSent={refresh} onSample={onSample} />
  </div>;
}

function RequestMore({ find, applicant, section, first, held, summary, busy, onAsk, onClose, onSaved, onSend, onSample }: { find: FactFindRow; applicant: FactFindApplicantRow; section: string | null; first: string; held: { key: string; name: string; reason: string }[]; summary: string; busy: string; onAsk: (key: string) => void; onClose: () => void; onSaved: () => Promise<void>; onSend: () => void; onSample?: Sample }) {
  const [name, setName] = useState(''); const [note, setNote] = useState(''); const [under, setUnder] = useState('Additional'); const [problem, setProblem] = useState(''); const [saving, setSaving] = useState(false); const [done, setDone] = useState('');
  useEffect(() => { if (section) { setName(''); setNote(''); setUnder(section); setProblem(''); setDone(''); } }, [section]);
  const add = async () => {
    if (saving) return; setSaving(true); setProblem(''); setDone('');
    try { await addDocument(find, applicant, { name, section: under, note }, onSample); setDone(`Saved to ${applicant.name}’s list. Not emailed yet.`); setName(''); setNote(''); await onSaved(); }
    catch (e) { setProblem((e as Error).message); } finally { setSaving(false); }
  };
  const enter = (event: KeyboardEvent) => { if (event.key === 'Enter') { event.preventDefault(); void add(); } };
  // Everything added is already saved, so the only thing that can be lost is a name typed but not added: say so once.
  const close = () => { if (saving) return; if (name.trim() && !problem) { setProblem(`“${name.trim()}” has not been added yet. Press Add document to save it, or close again to leave it out.`); return; } onClose(); };
  return <Dialog open={!!section} onOpenChange={next => { if (!next) close(); }}><DialogContent className="ff-paper sm:max-w-lg max-h-[92dvh] overflow-y-auto" data-testid="request-more-dialog">
    <DialogHeader><DialogTitle>Request more documents from {applicant.name}</DialogTitle><DialogDescription>Each one is saved as soon as you add it, for {applicant.name} only. Nothing is emailed until you send {first}’s updates.</DialogDescription></DialogHeader>
    <div className="space-y-3">
      <div className="space-y-1"><Label htmlFor="more-name">Document name</Label><Input id="more-name" className="h-11 sm:h-10 bg-card" maxLength={CUSTOM_NAME_MAX} value={name} aria-invalid={!!problem} onChange={event => { setName(event.target.value); setProblem(''); setDone(''); }} onKeyDown={enter} /></div>
      <div className="space-y-1"><Label htmlFor="more-note">Note for {first} (optional)</Label><Input id="more-note" className="h-11 sm:h-10 bg-card" maxLength={CUSTOM_NOTE_MAX} value={note} onChange={event => setNote(event.target.value)} onKeyDown={enter} /></div>
      <div className="space-y-1"><Label htmlFor="more-section">Section</Label><Select value={under} onValueChange={setUnder}><SelectTrigger id="more-section" className="h-11 sm:h-10 bg-card"><SelectValue /></SelectTrigger><SelectContent>{REQUEST_SECTIONS.map(title => <SelectItem key={title} value={title}>{title}</SelectItem>)}</SelectContent></Select></div>
      {problem && <p role="alert" className="text-sm font-medium text-destructive">{problem}</p>}
      <Button className="h-11 sm:h-10 gap-2" disabled={saving} data-testid="save-document" onClick={() => void add()}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}Add document</Button>
      {done && <p role="status" className="text-sm text-success" data-testid="more-saved">{done}</p>}
    </div>
    {held.length > 0 && <div className="space-y-2 border-t border-border pt-4" data-testid="declined-to-ask"><p className="text-sm font-semibold">Rejected — ask {first} to send again?</p>
      <ul className="space-y-2">{held.map(item => <li key={item.key} className="flex flex-wrap items-center justify-between gap-2 text-sm"><span className="min-w-0 flex-1 break-words">{item.name}{item.reason && <span className="block text-muted-foreground">{item.reason}</span>}</span><Button variant="outline" className="h-11 sm:h-9" disabled={!!busy} aria-label={`Ask ${first} to re-upload ${item.name}`} onClick={() => onAsk(item.key)}>Ask to re-upload</Button></li>)}</ul></div>}
    <DialogFooter className="gap-2 sm:items-center"><span className="text-sm text-muted-foreground sm:mr-auto">{summary}</span><Button variant="ghost" className="h-11 sm:h-10" onClick={close}>Done</Button>{summary && <Button variant="outline" className="h-11 sm:h-10" disabled={saving || !!name.trim()} onClick={onSend}>Review email</Button>}</DialogFooter>
  </DialogContent></Dialog>;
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
