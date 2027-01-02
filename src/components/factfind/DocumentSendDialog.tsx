import { useEffect, useRef, useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PreviewPicker, RecipientList, RecipientWarnings, type SendState } from '@/components/RecipientNotices';
import { DocumentSendError, previewDocumentEmail, sendDocumentEmail, type DocumentCopy, type DocumentPreview, type DocumentSender } from '@/lib/dealDocumentSend';
import { toast } from 'sonner';

export type DocumentSend = { title: string; sender: DocumentSender; copies: DocumentCopy[]; /** Applicants on the deal who get nothing this time, and why. */ warnings?: string[] };
type Results = Record<string, SendState>;
/**
 * The last step before a deal document request goes: who gets it, who does not, and each applicant's own email. Every
 * applicant is sent separately; a retry covers only those who have not received it and cannot email anyone twice.
 */
export function DocumentSendDialog({ send, sample, onSample, onClose, prepare, onResult }: {
  send: DocumentSend | null; sample: boolean; /** Sample mode, once Send request is pressed: show the result on screen only. */ onSample?: () => void; onClose: () => void;
  /** Runs once, after Send request and before the first email, e.g. saving the request. Returns the copies to send; null stops it. */ prepare?: (copies: DocumentCopy[]) => Promise<DocumentCopy[] | null>;
  /** After each round: every applicant's result so far, and the ones sent in this round. */ onResult: (copies: DocumentCopy[], results: Results, sentNow: DocumentCopy[]) => Promise<void> | void;
}) {
  const [copies, setCopies] = useState<DocumentCopy[]>([]); const [results, setResults] = useState<Results>({}); const [active, setActive] = useState<string | null>(null);
  const [previews, setPreviews] = useState<Record<string, DocumentPreview | string>>({}); const [busy, setBusy] = useState(false); const attempt = useRef(''); const prepared = useRef(false);
  useEffect(() => {
    if (!send) return;
    let live = true; attempt.current = crypto.randomUUID(); prepared.current = false;
    const going = send.copies.filter(copy => copy.email);
    setCopies(send.copies); setResults({}); setPreviews({}); setActive(going[0]?.id ?? null); setBusy(false);
    if (!sample) for (const copy of going) void previewDocumentEmail(send.sender, copy).then(preview => preview, error => (error as Error).message).then(value => { if (live) setPreviews(current => ({ ...current, [copy.id]: value })); });
    return () => { live = false; };
  }, [send, sample]);
  const going = copies.filter(copy => copy.email); const waiting = going.filter(copy => results[copy.id]?.status !== 'sent'); const started = Object.keys(results).length > 0;
  const warnings = [...copies.filter(copy => !copy.email).map(copy => `${copy.name} has no valid email address saved, so they will not receive this request.`), ...(send?.warnings ?? [])];
  const go = async () => {
    if (busy || !send) return;
    setBusy(true);
    try {
      if (sample) { toast.success(`Sample mode — no email was sent to ${going.map(copy => copy.name).join(' and ')}`); onSample?.(); onClose(); return; }
      let all = copies;
      if (prepare && !prepared.current) { const ready = await prepare(copies); if (!ready) return; all = ready; setCopies(ready); }
      prepared.current = true;
      const next: Results = { ...results }; const sentNow: DocumentCopy[] = [];
      for (const copy of all.filter(one => one.email && next[one.id]?.status !== 'sent')) {
        try { await sendDocumentEmail(send.sender, copy, attempt.current); next[copy.id] = { status: 'sent' }; sentNow.push(copy); }
        catch (error) { next[copy.id] = { status: error instanceof DocumentSendError && error.unknown ? 'unknown' : 'failed', error: (error as Error).message }; }
        setResults({ ...next });
      }
      await onResult(all, next, sentNow);
      const failed = all.filter(copy => copy.email && next[copy.id]?.status !== 'sent');
      if (failed.length) toast.error(`Not sent to ${failed.map(copy => copy.name).join(' and ')}`, { description: 'Retry sends only to them.' });
      else { toast.success(`Document request sent to ${all.filter(copy => copy.email).map(copy => copy.name).join(' and ')}`); onClose(); }
    } finally { setBusy(false); }
  };
  const preview = active ? previews[active] : undefined; const current = going.find(copy => copy.id === active);
  return <Dialog open={!!send} onOpenChange={next => { if (!next && !busy) onClose(); }}>
    <DialogContent className="ff-paper w-[calc(100vw-1rem)] sm:max-w-3xl max-h-[92dvh] overflow-y-auto p-4 sm:p-6" data-testid="request-documents-confirm">
      <DialogHeader><DialogTitle>{send?.title}</DialogTitle><DialogDescription>Each applicant gets their own email with their own upload link. Nothing is sent until you press Send request.</DialogDescription></DialogHeader>
      <div className="space-y-4">
        {sample && <p className="rounded-md border border-border bg-muted px-3 py-2 text-xs font-semibold">Sample mode — no email will be sent</p>}
        <RecipientList people={going.map(copy => ({ id: copy.id, name: copy.name, email: copy.email!, detail: `${copy.count} document${copy.count === 1 ? '' : 's'}` }))} results={results} />
        <RecipientWarnings warnings={warnings} />
        <PreviewPicker people={going} active={active} onPick={setActive} />
        {current && (sample ? <p className="text-sm text-muted-foreground">The email preview is available on real deals.</p>
          : !preview ? <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" />Loading {current.name}’s email…</p>
            : typeof preview === 'string' ? <p role="alert" className="text-sm text-destructive">{current.name}’s email could not be previewed: {preview}</p>
              : <div className="space-y-1.5"><p className="text-sm break-words"><span className="text-muted-foreground">To </span>{preview.to}<br /><span className="text-muted-foreground">Subject </span>{preview.subject}</p>
                <iframe title={`Email to ${current.name}`} sandbox="" srcDoc={preview.html} className="h-80 w-full rounded-md border border-border bg-white" data-testid="document-email-preview" /></div>)}
      </div>
      <DialogFooter className="gap-2"><Button variant="ghost" className="h-11 sm:h-10" disabled={busy} onClick={onClose}>{started ? 'Close' : 'Cancel'}</Button>
        <Button className="h-11 sm:h-10 gap-2" data-testid="request-documents-go" disabled={busy || !waiting.length} onClick={() => void go()}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}{busy ? 'Sending…' : started ? `Retry ${waiting.map(copy => copy.name).join(' and ')}` : 'Send request'}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
