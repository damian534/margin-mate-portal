import { useEffect, useRef, useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { EmailPreview } from '@/components/ConnectEmailComposer';
import { PreviewPicker, RecipientList, RecipientWarnings, type SendState } from '@/components/RecipientNotices';
import { askReupload, sampleUpdatePreview, sampleUpdatesSent, type Sample } from '@/components/standalone-fact-find/ApplicantUpdates';
import { ConnectEmailError, previewUpdates, sendUpdates, type UpdatePreview, type UpdateSelection } from '@/lib/connectEmailApi';
import { DocumentSendError, previewDocumentEmail, sendDocumentEmail, type DocumentCopy, type DocumentPreview } from '@/lib/dealDocumentSend';
import { NEEDED_LABEL, type DocumentPerson, type NeededDocument, type RequestGroup } from '@/lib/documentPeople';
import type { FactFindRow } from '@/lib/factFindBroker';
import { isAsked, sentBackLabel } from '../../../supabase/functions/_shared/documentUpdates';
import { OUTSTANDING_SUBJECT, type OutstandingPurpose } from '../../../supabase/functions/_shared/connectEmail';
import { buildDocumentsEmailHtml, documentsSubject } from '../../../supabase/functions/_shared/dealDocumentEmail';
import { toast } from 'sonner';

type Email = { id: string; name: string; to: string | null; person: DocumentPerson; documents: NeededDocument[]; /** Written by the fact find sender, for anyone on the fact find: their one link opens documents from both lists. */ factFind?: { preview: UpdatePreview; only: UpdateSelection }; /** For someone with no place on the fact find, the deal's own request email goes. */ deal?: DocumentPreview; /** The deal list's record of its documents in this email. */ copy?: DocumentCopy; problem?: string };
type Results = Record<string, SendState>;
/** Documents chosen in Request documents that are not saved anywhere yet: how to word their email, and how to save them once confirmed. */
export type ReviewDraft = { preview: (group: RequestGroup) => Promise<UpdatePreview>; /** Runs once, after Send is pressed and before the first email, for these people only. */ save: (people: string[]) => Promise<void>; onBack: () => void };

/**
 * The one review before any document request: “Request selected” and “Request documents” both end here. The documents by person, and each person's exact email, in one review with one confirm. One email per
 * person, always. It only calls the two existing senders. Opening, previewing and cancelling save and send nothing.
 */
export function ReRequestDialog({ open, groups, purpose, draft, find, sample, copies, onClose, onSent, onDealSent, onDone, onSample }: {
  open: boolean; groups: RequestGroup[]; /** One person’s whole outstanding list: their link again, or what they still owe. */ purpose?: OutstandingPurpose; draft?: ReviewDraft | null; find: FactFindRow | null; sample: boolean; /** The deal list's own email copies for these document ids, one per person. */ copies: (ids: string[]) => DocumentCopy[];
  onClose: () => void; /** Everyone was emailed. */ onSent?: () => void; onDealSent?: (copies: DocumentCopy[], results: Results, sentNow: DocumentCopy[]) => Promise<void>; onDone?: () => Promise<void> | void; onSample?: Sample;
}) {
  const [emails, setEmails] = useState<Email[] | null>(null); const [active, setActive] = useState<string | null>(null); const [results, setResults] = useState<Results>({}); const [busy, setBusy] = useState(false);
  const attempt = useRef(''); const marked = useRef(new Set<string>()); const [saved, setSaved] = useState(false); const [problem, setProblem] = useState(''); const listed = useRef<RequestGroup[]>([]); if (open && !emails) listed.current = groups;
  useEffect(() => {
    if (!open) { setEmails(null); return; }
    let live = true; attempt.current = crypto.randomUUID(); marked.current = new Set(); setSaved(false); setProblem(''); setResults({}); setBusy(false);
    const write = async ({ person, documents }: RequestGroup): Promise<Email> => {
      const items = documents.filter(doc => doc.source === 'fact_find').map(doc => doc.id); const own = documents.filter(doc => doc.source === 'deal'); const ids = own.map(doc => doc.id); const base = { id: person.key, name: person.name, person, documents, to: null };
      try {
        const copy = ids.length ? copies(ids)[0] : undefined; if (ids.length && copy?.docIds.length !== ids.length) throw new Error('One of these documents has just changed. Close this window and check the list again.');
        if (person.applicant && find) {
          const only = { items, dealDocuments: ids, ...(purpose ? { purpose } : {}) }; const sentBack = own.filter(doc => doc.status === 'rejected').map(doc => sentBackLabel(doc.name, doc.reason));
          const preview = draft ? await draft.preview({ person, documents }) : sample ? sampleUpdatePreview(find, person.applicant!, { items, dealItems: own.map(doc => doc.status === 'rejected' ? sentBackLabel(doc.name, doc.reason) : doc.name), dealBack: sentBack, purpose }) : await previewUpdates(find.id, person.applicant!.id, only);
          return { ...base, to: preview.to, factFind: { preview, only }, copy };
        }
        if (!copy?.email) return { ...base, copy };
        const waiting = own.filter(doc => doc.status !== 'rejected').map(doc => doc.name); const rejected = own.filter(doc => doc.status === 'rejected').map(doc => ({ name: doc.name, reason: doc.reason }));
        return { ...base, to: copy.email, copy, deal: sample ? { to: copy.email, name: copy.name, subject: documentsSubject(copy.name, rejected.length), html: buildDocumentsEmailHtml(copy.name, '#', 'Sample Broker', waiting.length ? [{ section: 'Other', names: waiting }] : [], rejected) } : await previewDocumentEmail('send-fact-find', copy) };
      } catch (error) { return { ...base, problem: (error as Error).message }; }
    };
    void Promise.all(groups.map(write)).then(made => { if (live) { setEmails(made); setActive(made.find(email => email.to)?.id ?? null); } });
    return () => { live = false; };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const going = (emails ?? []).filter(email => email.to); const waiting = going.filter(email => results[email.id]?.status !== 'sent'); const started = Object.keys(results).length > 0;
  const total = listed.current.reduce((sum, group) => sum + group.documents.length, 0); const current = going.find(email => email.id === active);
  const warnings = (emails ?? []).filter(email => !email.to).map(email => email.problem ? `${email.name}’s email could not be prepared, so they will not be emailed. ${email.problem}` : `${email.name} has no valid email address saved, so they will not be emailed.`);

  const sendOne = async (email: Email) => {
    if (email.factFind) {
      const applicant = email.person.applicant!; const { preview, only } = email.factFind;
      // Recorded as asked-again only now, at confirm, and once: a retry must stay the same email.
      for (const doc of email.documents) { if (doc.source !== 'fact_find' || doc.status !== 'rejected' || marked.current.has(doc.key)) continue; if (!isAsked(applicant.doc_updates?.[doc.id])) await askReupload(applicant, doc.id, true, onSample); marked.current.add(doc.key); }
      if (onSample) { onSample(latest => { const next = sampleUpdatesSent(latest, applicant.id, email.documents.flatMap(doc => doc.covers)); return purpose ? { ...next, email_history: [...(next.email_history ?? []), { at: new Date().toISOString(), by_name: 'Sample Broker', kind: 'document_request', to: email.to!, subject: OUTSTANDING_SUBJECT[purpose], link_included: true }] } : next; }); return true; }
      return (await sendUpdates(find!.id, applicant.id, { to: email.to!, body: preview.body }, { ...only, attemptId: attempt.current })).logged;
    }
    if (!sample) await sendDocumentEmail('send-fact-find', email.copy!, attempt.current);
    return true;
  };
  const go = async () => {
    if (busy || !waiting.length) return;
    setBusy(true); setProblem('');
    try {
      if (draft && !saved) {
        try { await draft.save(waiting.map(email => email.id)); setSaved(true); }
        catch (error) { setProblem(`${(error as Error).message} Nobody was emailed.`); return; }
      }
      const next: Results = { ...results }; const sentNow: Email[] = [];
      for (const email of waiting) {
        try { const logged = await sendOne(email); next[email.id] = { status: 'sent', logged }; sentNow.push(email); }
        catch (error) { const unknown = (error instanceof DocumentSendError && error.unknown) || (error instanceof ConnectEmailError && error.sent === null); next[email.id] = { status: unknown ? 'unknown' : 'failed', error: (error as Error).message }; }
        setResults({ ...next });
      }
      // The deal's own documents in these emails are marked as requested and noted on the deal, at the address each email went to.
      const copyOf = (email: Email) => ({ ...email.copy!, email: email.to }); const tried = waiting.filter(email => email.copy);
      if (tried.length) await onDealSent?.(tried.map(copyOf), Object.fromEntries(tried.map(email => [email.copy!.id, next[email.id]])), sentNow.filter(email => email.copy).map(copyOf));
      await onDone?.();
      const names = (list: Email[]) => list.map(email => email.name).join(' and '); const failed = going.filter(email => next[email.id]?.status !== 'sent'); const sent = going.filter(email => next[email.id]?.status === 'sent');
      if (failed.length) toast.error(`Not sent to ${names(failed)}`, { description: `${sent.length ? `Sent to ${names(sent)}. ` : 'Nobody was emailed. '}${draft ? 'Their documents are on the list, marked not sent yet. ' : ''}Retry sends only what is left.`, duration: 15_000 });
      else { toast.success(sample ? `Sample mode — no email was sent to ${names(sent)}` : purpose === 'link' ? `Link sent to ${names(sent)}` : purpose ? `What’s outstanding sent to ${names(sent)}` : `Requested: one email each to ${names(sent)}`); onSent?.(); onClose(); }
    } finally { setBusy(false); }
  };
  return <Dialog open={open} onOpenChange={next => { if (!next && !busy) onClose(); }}><DialogContent className="ff-paper w-[calc(100vw-1rem)] sm:max-w-3xl max-h-[92dvh] overflow-y-auto p-5 sm:p-6" data-testid="re-request-dialog"><div className="docs-calm space-y-4">
    <DialogHeader className="text-left"><DialogTitle className="text-xl">{purpose ? purpose === 'link' ? `Resend ${listed.current[0]?.person.name}’s link` : `Send ${listed.current[0]?.person.name} what’s outstanding` : draft ? 'Review before sending' : `Request ${total} document${total === 1 ? '' : 's'}`}</DialogTitle><DialogDescription className="text-sm">{draft ? 'Not sent yet. Nothing is saved or emailed until you press Send.' : purpose ? 'One email, with their own upload link and everything they still owe. Nothing is saved or sent until you press Send.' : 'Check the list and each email. Nothing is sent until you press Send.'}</DialogDescription></DialogHeader>
    {sample && <p className="rounded-lg bg-muted px-4 py-3 text-sm font-medium">Sample mode — no email will be sent</p>}
    <ul className={`grid gap-3 ${listed.current.length > 1 ? 'sm:grid-cols-2' : ''}`} data-testid="re-request-list">{listed.current.map(({ person, documents }) => <li key={person.key} className="min-w-0 rounded-xl border border-border px-4 py-3" data-person={person.name}><p className="text-sm font-semibold">{person.name}</p>
      <ul className="space-y-1.5 pt-1.5">{documents.map(doc => <li key={doc.key} className="text-[13px] leading-5" data-testid="re-request-item" data-status={doc.status}><span className="font-medium">{doc.name}</span>{draft ? <span className="ml-1.5 inline-block rounded-full border border-dashed border-border px-2 text-[11px] font-semibold leading-[18px] text-muted-foreground" data-testid="draft-state">{results[person.key]?.status === 'sent' ? 'Sent' : 'Not sent yet'}</span> : <span className="text-muted-foreground"> · {NEEDED_LABEL[doc.status]}</span>}{doc.reason && <span className="block text-xs text-muted-foreground">{doc.reason}</span>}</li>)}</ul></li>)}</ul>
    {!emails ? <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Preparing the emails…</p> : <div className="space-y-4 border-t border-border pt-4">
      <h3 className="text-base font-semibold">{going.length === 1 ? 'One email' : `${going.length} emails, one per person`}</h3>
      <RecipientList people={going.map(email => ({ id: email.id, name: email.name, email: email.to!, detail: `${email.documents.length} document${email.documents.length === 1 ? '' : 's'}` }))} results={results} />
      <RecipientWarnings warnings={warnings} />
      <PreviewPicker people={going} active={active} onPick={setActive} />
      {current && <div className="space-y-2" data-testid="re-request-preview"><p className="text-sm break-words"><span className="text-muted-foreground">To </span>{current.to}<br /><span className="text-muted-foreground">Subject </span>{current.factFind?.preview.subject ?? current.deal?.subject}</p>
        {current.factFind ? <EmailPreview body={current.factFind.preview.body} kind="document_request" label={`Email to ${current.name}`} /> : <iframe title={`Email to ${current.name}`} sandbox="" srcDoc={current.deal!.html} className="h-80 w-full rounded-lg border border-border bg-card" />}</div>}
    </div>}
    {problem && <p role="alert" className="text-sm font-medium text-destructive">{problem}</p>}
    <DialogFooter className="gap-2">{draft && !saved && <Button variant="outline" className="h-12 sm:mr-auto sm:h-11" disabled={busy} data-testid="review-back" onClick={draft.onBack}>Back</Button>}<Button variant="ghost" className="h-12 sm:h-11" disabled={busy} onClick={onClose}>{started || saved ? 'Close' : 'Cancel'}</Button>
      <Button className="h-12 sm:h-11 gap-2 px-6" disabled={busy || !waiting.length} data-testid="re-request-send" onClick={() => void go()}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}{busy ? 'Sending…' : started ? 'Retry what’s left' : waiting.length === 1 ? 'Send 1 email' : `Send ${waiting.length} emails`}</Button></DialogFooter>
  </div></DialogContent></Dialog>;
}
