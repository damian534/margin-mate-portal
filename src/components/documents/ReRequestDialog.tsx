import { useEffect, useRef, useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { EmailPreview } from '@/components/ConnectEmailComposer';
import { PreviewPicker, RecipientList, RecipientWarnings, type SendState } from '@/components/RecipientNotices';
import { askReupload, sampleUpdatePreview, sampleUpdatesSent, type Sample } from '@/components/standalone-fact-find/ApplicantUpdates';
import { ConnectEmailError, previewUpdates, sendUpdates, type UpdatePreview } from '@/lib/connectEmailApi';
import { DocumentSendError, previewDocumentEmail, sendDocumentEmail, type DocumentCopy, type DocumentPreview } from '@/lib/dealDocumentSend';
import type { DeclinedDocument, DocumentPerson } from '@/lib/documentPeople';
import type { FactFindRow } from '@/lib/factFindBroker';
import { isAsked } from '../../../supabase/functions/_shared/documentUpdates';
import { buildDocumentsEmailHtml, documentsSubject } from '../../../supabase/functions/_shared/dealDocumentEmail';
import { toast } from 'sonner';

export type DeclinedGroup = { person: DocumentPerson; documents: DeclinedDocument[] };
type Email = { id: string; name: string; to: string | null; person: DocumentPerson; documents: DeclinedDocument[]; factFind?: UpdatePreview; deal?: { copy: DocumentCopy; preview: DocumentPreview }; problem?: string };
type Results = Record<string, SendState>;

/**
 * “Re-request all declined”: every declined document, and each person's exact email, in one review with one confirm. It
 * only calls the two existing senders. Opening, previewing and cancelling save and send nothing.
 */
export function ReRequestDialog({ open, groups, find, sample, copies, onClose, onDealSent, onDone, onSample }: {
  open: boolean; groups: DeclinedGroup[]; find: FactFindRow | null; sample: boolean; /** The deal list's own email copies for these document ids, one per person. */ copies: (ids: string[]) => DocumentCopy[];
  onClose: () => void; onDealSent?: (copies: DocumentCopy[], results: Results, sentNow: DocumentCopy[]) => Promise<void>; onDone?: () => Promise<void> | void; onSample?: Sample;
}) {
  const [emails, setEmails] = useState<Email[] | null>(null); const [active, setActive] = useState<string | null>(null); const [results, setResults] = useState<Results>({}); const [busy, setBusy] = useState(false);
  const attempt = useRef(''); const marked = useRef(new Set<string>()); const listed = useRef<DeclinedGroup[]>([]); if (!open || !emails) listed.current = groups;
  useEffect(() => {
    if (!open) { setEmails(null); return; }
    let live = true; attempt.current = crypto.randomUUID(); marked.current = new Set(); setResults({}); setBusy(false);
    const own = copies(groups.flatMap(group => group.documents.filter(doc => doc.source === 'deal').map(doc => doc.id)));
    const plan = groups.flatMap(({ person, documents }) => {
      const fromFactFind = documents.filter(doc => doc.source === 'fact_find'); const fromDeal = documents.filter(doc => doc.source === 'deal'); const both = fromFactFind.length > 0 && fromDeal.length > 0;
      return [
        ...(fromFactFind.length && find ? [async (): Promise<Email> => { const base = { id: `${person.key}:fact_find`, name: both ? `${person.name} (fact find link)` : person.name, person, documents: fromFactFind };
          try { const preview = sample ? sampleUpdatePreview(find, person.applicant!, true) : await previewUpdates(find.id, person.applicant!.id, true); return { ...base, to: preview.to, factFind: preview }; } catch (error) { return { ...base, to: null, problem: (error as Error).message }; } }] : []),
        ...(fromDeal.length ? [async (): Promise<Email> => { const copy = own.find(one => one.docIds.some(id => fromDeal.some(doc => doc.id === id)))!; const base = { id: `${person.key}:deal`, name: both ? `${person.name} (upload page link)` : person.name, person, documents: fromDeal };
          if (!copy?.email) return { ...base, to: null };
          const rejected = fromDeal.map(doc => ({ name: doc.name, reason: doc.reason }));
          try { return { ...base, to: copy.email, deal: { copy, preview: sample ? { to: copy.email, name: copy.name, subject: documentsSubject(copy.name, rejected.length), html: buildDocumentsEmailHtml(copy.name, '#', 'Sample Broker', [], rejected) } : await previewDocumentEmail('send-fact-find', copy) } }; } catch (error) { return { ...base, to: null, problem: (error as Error).message }; } }] : []),
      ];
    });
    void Promise.all(plan.map(build => build())).then(made => { if (live) { setEmails(made); setActive(made.find(email => email.to)?.id ?? null); } });
    return () => { live = false; };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const going = (emails ?? []).filter(email => email.to); const waiting = going.filter(email => results[email.id]?.status !== 'sent'); const started = Object.keys(results).length > 0;
  const total = listed.current.reduce((sum, group) => sum + group.documents.length, 0); const current = going.find(email => email.id === active);
  const warnings = (emails ?? []).filter(email => !email.to).map(email => email.problem ? `${email.name}’s email could not be prepared, so they will not be emailed. ${email.problem}` : `${email.name} has no valid email address saved, so they will not be emailed.`);

  const sendOne = async (email: Email) => {
    if (email.factFind) {
      const applicant = email.person.applicant!;
      // Recorded as asked-again only now, at confirm, and once: a retry must stay the same email.
      for (const doc of email.documents) { const mark = `${applicant.id}:${doc.id}`; if (marked.current.has(mark)) continue; if (!isAsked(applicant.doc_updates?.[doc.id])) await askReupload(applicant, doc.id, true, onSample); marked.current.add(mark); }
      if (onSample) onSample(latest => sampleUpdatesSent(latest, applicant.id)); else return (await sendUpdates(find!.id, applicant.id, { to: email.to!, body: email.factFind.body })).logged;
    } else if (!sample) await sendDocumentEmail('send-fact-find', email.deal!.copy, attempt.current);
    return true;
  };
  const go = async () => {
    if (busy || !waiting.length) return;
    setBusy(true);
    try {
      const next: Results = { ...results }; const sentNow: Email[] = [];
      for (const email of waiting) {
        try { const logged = await sendOne(email); next[email.id] = { status: 'sent', logged }; sentNow.push(email); }
        catch (error) { const unknown = (error instanceof DocumentSendError && error.unknown) || (error instanceof ConnectEmailError && error.sent === null); next[email.id] = { status: unknown ? 'unknown' : 'failed', error: (error as Error).message }; }
        setResults({ ...next });
      }
      const deal = going.filter(email => email.deal); const tried = deal.filter(email => waiting.includes(email));
      if (tried.length) await onDealSent?.(tried.map(email => email.deal!.copy), Object.fromEntries(tried.map(email => [email.deal!.copy.id, next[email.id]])), sentNow.filter(email => email.deal).map(email => email.deal!.copy));
      await onDone?.();
      const names = (list: Email[]) => list.map(email => email.name).join(' and '); const failed = going.filter(email => next[email.id]?.status !== 'sent'); const sent = going.filter(email => next[email.id]?.status === 'sent');
      if (failed.length) toast.error(`Not sent to ${names(failed)}`, { description: `${sent.length ? `Sent to ${names(sent)}. ` : 'Nobody was emailed. '}Retry sends only what is left.`, duration: 15_000 });
      else { toast.success(sample ? `Sample mode — no email was sent to ${names(sent)}` : `Asked again: emailed ${names(sent)}`); onClose(); }
    } finally { setBusy(false); }
  };
  return <Dialog open={open} onOpenChange={next => { if (!next && !busy) onClose(); }}><DialogContent className="ff-paper w-[calc(100vw-1rem)] sm:max-w-3xl max-h-[92dvh] overflow-y-auto p-5 sm:p-8" data-testid="re-request-dialog"><div className="docs-calm space-y-6">
    <DialogHeader className="text-left"><DialogTitle className="text-2xl">Ask again for {total} document{total === 1 ? '' : 's'}</DialogTitle><DialogDescription className="text-base">Check the list and each email. Nothing is sent until you press Send.</DialogDescription></DialogHeader>
    {sample && <p className="rounded-lg bg-muted px-4 py-3 text-sm font-medium">Sample mode — no email will be sent</p>}
    <ul className="space-y-5" data-testid="re-request-list">{listed.current.map(({ person, documents }) => <li key={person.key} className="space-y-2" data-person={person.name}><p className="text-base font-semibold">{person.name}</p>
      <ul className="space-y-2">{documents.map(doc => <li key={`${doc.source}-${doc.id}`} className="text-[15px] leading-6" data-testid="re-request-item"><span className="font-medium">{doc.name}</span>{doc.reason && <span className="block text-muted-foreground">{doc.reason}</span>}</li>)}</ul></li>)}</ul>
    {!emails ? <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Preparing the emails…</p> : <div className="space-y-4 border-t border-border pt-6">
      <h3 className="text-lg font-semibold">{going.length === 1 ? 'One email' : `${going.length} separate emails`}</h3>
      <RecipientList people={going.map(email => ({ id: email.id, name: email.name, email: email.to!, detail: `${email.documents.length} declined document${email.documents.length === 1 ? '' : 's'}${email.factFind ? ', plus anything they still haven’t uploaded' : ''}` }))} results={results} />
      <RecipientWarnings warnings={warnings} />
      <PreviewPicker people={going} active={active} onPick={setActive} />
      {current && <div className="space-y-2" data-testid="re-request-preview"><p className="text-sm break-words"><span className="text-muted-foreground">To </span>{current.to}<br /><span className="text-muted-foreground">Subject </span>{current.factFind?.subject ?? current.deal?.preview.subject}</p>
        {current.factFind ? <EmailPreview body={current.factFind.body} kind="document_request" label={`Email to ${current.name}`} /> : <iframe title={`Email to ${current.name}`} sandbox="" srcDoc={current.deal!.preview.html} className="h-80 w-full rounded-lg border border-border bg-card" />}</div>}
    </div>}
    <DialogFooter className="gap-2"><Button variant="ghost" className="h-12 sm:h-11" disabled={busy} onClick={onClose}>{started ? 'Close' : 'Cancel'}</Button>
      <Button className="h-12 sm:h-11 gap-2 px-6" disabled={busy || !waiting.length} data-testid="re-request-send" onClick={() => void go()}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}{busy ? 'Sending…' : started ? 'Retry what’s left' : waiting.length === 1 ? 'Send 1 email' : `Send ${waiting.length} emails`}</Button></DialogFooter>
  </div></DialogContent></Dialog>;
}
