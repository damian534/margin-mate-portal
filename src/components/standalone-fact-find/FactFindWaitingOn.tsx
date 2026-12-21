import { useState } from 'react';
import { BadgeCheck, Ban, CircleCheck, FileText, Flag, IdCard, Inbox, Landmark, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/integrations/supabase/client';
import { factFindCall } from '@/lib/factFindApi';
import { applicantDocuments, type DocLine, type FactFindApplicantRow, type FactFindFileRow } from '@/lib/factFindBroker';
import { BANKSTATEMENTS_CHIP, FACT_FIND_CHANGED, awaitingRequest, groupedChecklist, isBankStatementItem, purposeLabel } from '../../../supabase/functions/_shared/factFindDocuments';
import { StateChip } from './FactFindLook';
import { toast } from 'sonner';

/** Shown on bank-statement items: these are requested through the brokerage's BankStatements link, and the broker records their arrival. */
export const BankStatementsChip = () => <span data-testid="bank-chip" className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/5 text-primary px-2 py-0.5 text-[11px] font-semibold"><Landmark className="w-3 h-3" aria-hidden />{BANKSTATEMENTS_CHIP}</span>;

/** ID received, from the real upload records. Shown in the fact find's detail view only, never on board cards or list rows. */
export const IdIndicator = ({ received }: { received: boolean }) => <span data-testid="id-received" data-received={received} className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${received ? 'bg-success/10 text-success border-success/30' : 'bg-muted text-foreground border-border'}`}><IdCard className="w-3 h-3" aria-hidden />ID {received ? 'received' : 'not received'}</span>;

/**
 * "Waiting on" for one applicant: documents collected x of y, ID received and every outstanding item by name with its
 * state. `review` adds the full grouped checklist with files and the Checked OK / Flagged / Waived actions.
 */
export function WaitingOn({ applicant, purpose, review = false, limit, dense = false, onChanged }: { applicant: FactFindApplicantRow; purpose?: string | null; review?: boolean; /** One wrapped line for the compact list. */ dense?: boolean; /** Most outstanding items to name before "+ n more". */ limit?: number; onChanged?: () => void | Promise<void> }) {
  const [busy, setBusy] = useState('');
  // Flagging asks for an optional note in the app's own dialog: a browser pop-up can be suppressed, which silently cancelled the flag.
  const [flagging, setFlagging] = useState<DocLine | null>(null); const [note, setNote] = useState('');
  const documents = applicantDocuments(applicant, purpose);
  if (dense) {
    const waiting = documents?.waiting ?? []; const first = limit ? waiting.slice(0, limit) : waiting; const rest = waiting.length - first.length;
    return <div className="contents" data-testid="waiting-on">
      <span className="font-medium" data-testid="documents-count">{documents ? `Docs ${documents.complete} of ${documents.total}` : applicant.signed_at ? 'No docs requested yet' : 'No docs requested yet'}</span>
      {documents && (waiting.length ? <><span className="text-muted-foreground">Waiting on:</span><ul className="contents" data-testid="waiting-items">{first.map(line => <li key={line.item.key} className="inline-flex items-center gap-1 min-w-0 list-none"><span className="break-words">{line.item.name}</span><StateChip state={line.state} /></li>)}{rest > 0 && <li className="list-none text-muted-foreground">+{rest} more</li>}</ul></>
        : <span className="inline-flex items-center gap-1 text-success font-medium"><CircleCheck className="w-3.5 h-3.5" />Nothing outstanding</span>)}
    </div>;
  }
  if (!documents) return <div className="space-y-1.5 text-sm" data-testid="waiting-on">
    <div className="flex flex-wrap items-center gap-2"><span className="font-medium">Documents</span><IdIndicator received={false} /></div>
    <p className="text-muted-foreground">{applicant.signed_at ? 'No documents requested yet. Staff can manually select and request documents now, before this applicant completes their fact find.' : 'No documents requested yet. Staff can manually select and request documents now, before this applicant completes their fact find.'}</p>
  </div>;
  const mark = async (line: DocLine, state: 'received' | 'checked' | 'flagged' | 'waived' | 'clear', reason?: string) => {
    setBusy(line.item.key);
    try { await factFindCall({ action: 'doc_review', applicant_id: applicant.id, item: line.item.key, state, reason }); await onChanged?.(); window.dispatchEvent(new Event(FACT_FIND_CHANGED)); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(''); }
  };
  const open = async (file: FactFindFileRow) => {
    if (!file.file_path) return;
    const { data, error } = await supabase.storage.from('client-documents').createSignedUrl(file.file_path, 60);
    if (error || !data?.signedUrl) { toast.error('Could not open this file. Please try again.'); return; }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  };
  const shown = limit ? documents.waiting.slice(0, limit) : documents.waiting; const more = documents.waiting.length - shown.length;
  const groups = groupedChecklist(documents.lines.map(line => line.item));
  return <div className="space-y-3 text-sm" data-testid="waiting-on">
    <div className="flex flex-wrap items-center gap-2">
      <span className="font-medium" data-testid="documents-count">Documents {documents.complete} of {documents.total} in</span>
      <IdIndicator received={documents.idReceived} />
      {purpose && <span className="text-xs text-muted-foreground">{purposeLabel(purpose)}</span>}
    </div>
    {awaitingRequest({ mode: applicant.doc_mode, request: applicant.doc_request }) && <p className="text-muted-foreground" data-testid="awaiting-request">No documents requested yet — staff can manually select and request documents now, before the fact find is completed.</p>}
    {documents.waiting.length ? <div className="space-y-1.5"><p className="ff-eyebrow">Waiting on</p><ul className="flex flex-wrap gap-x-4 gap-y-1.5" data-testid="waiting-items">{shown.map(line => <li key={line.item.key} className="inline-flex items-center gap-1.5 min-w-0"><span className="break-words">{line.item.name}</span><StateChip state={line.state} /></li>)}{more > 0 && <li className="text-muted-foreground">+ {more} more</li>}</ul></div>
      : <p className="inline-flex items-center gap-1.5 text-success font-medium"><CircleCheck className="w-4 h-4" />Nothing outstanding — everything on the checklist is in or waived.</p>}
    {review && <div className="space-y-5 pt-2" data-testid="document-checklist">{groups.map(group => { const lines = group.items.map(item => documents.lines.find(line => line.item.key === item.key)!); const counted = lines.filter(line => !line.item.optional);
      return <section key={group.title}>
        <div className="flex items-baseline justify-between gap-3 border-b-2 border-foreground pb-2"><h3 className="ff-eyebrow !text-foreground">{group.title}</h3><span className="text-xs text-muted-foreground">{counted.filter(line => ['received', 'checked', 'waived'].includes(line.state)).length} of {counted.length} in</span></div>
        <ul>{lines.map(line => <li key={line.item.key} data-testid={`broker-doc-${line.item.key}`} className="border-b border-border py-3 space-y-2">
          <div className="flex items-start justify-between gap-3"><p className="font-medium min-w-0 break-words">{line.item.name}{line.item.optional && <span className="font-normal text-muted-foreground"> · only if it applies</span>}</p><StateChip state={line.state} /></div>
          {isBankStatementItem(line.item) && <BankStatementsChip />}
          {line.external && !line.files.length && <p className="text-xs text-muted-foreground" data-testid="bank-received-note">Marked received through BankStatements — no file is held in Connect.</p>}
          {line.state === 'flagged' && <p className="text-xs text-destructive">Sent back to the client{line.reason ? `: ${line.reason}` : '.'}</p>}
          {line.files.length > 0 && <ul className="space-y-1">{line.files.map(file => <li key={file.id}><button type="button" className="inline-flex items-center gap-2 min-h-11 sm:min-h-8 text-left text-primary underline underline-offset-4 break-all" onClick={() => void open(file)}><FileText className="w-4 h-4 shrink-0" />{file.file_name}<span className="text-xs text-muted-foreground no-underline shrink-0">{new Date(file.uploaded_at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}</span></button></li>)}</ul>}
          {!line.item.placeholder && <div className="flex flex-wrap gap-2">
            {isBankStatementItem(line.item) && (line.state === 'needed' || line.state === 'requested') && <Button size="sm" variant="outline" className="h-11 sm:h-9 gap-1.5" disabled={!!busy} title="Statements arrived through the BankStatements link" onClick={() => void mark(line, 'received')}><Inbox className="w-3.5 h-3.5" />Mark received</Button>}
            {(line.files.length > 0 || line.external) && line.state !== 'checked' && line.state !== 'waived' && <Button size="sm" variant="outline" className="h-11 sm:h-9 gap-1.5" disabled={!!busy} onClick={() => void mark(line, 'checked')}><BadgeCheck className="w-3.5 h-3.5" />Checked OK</Button>}
            {(line.files.length > 0 || line.external) && line.state !== 'flagged' && line.state !== 'waived' && <Button size="sm" variant="outline" className="h-11 sm:h-9 gap-1.5" disabled={!!busy} onClick={() => { setNote(''); setFlagging(line); }}><Flag className="w-3.5 h-3.5" />Flag</Button>}
            {line.state !== 'waived' && <Button size="sm" variant="ghost" className="h-11 sm:h-9 gap-1.5" disabled={!!busy} onClick={() => void mark(line, 'waived')}><Ban className="w-3.5 h-3.5" />Waive</Button>}
            {(['checked', 'flagged', 'waived'].includes(line.state) || (line.state === 'received' && line.external && !line.files.length)) && <Button size="sm" variant="ghost" className="h-11 sm:h-9 gap-1.5" disabled={!!busy} aria-label={`Undo ${line.item.name}`} onClick={() => void mark(line, 'clear')}><Undo2 className="w-3.5 h-3.5" />Undo</Button>}
          </div>}
        </li>)}</ul>
      </section>; })}</div>}
    <Dialog open={!!flagging} onOpenChange={next => { if (!next) setFlagging(null); }}>
      <DialogContent className="ff-paper sm:max-w-md" data-testid="flag-dialog">
        <DialogHeader><DialogTitle>Flag “{flagging?.item.name}”</DialogTitle><DialogDescription>The client is asked to send this again, and it stops counting as in until they do.</DialogDescription></DialogHeader>
        <div className="space-y-1.5"><label htmlFor="flag-note" className="text-sm font-medium">Note for the client (optional)</label><Textarea id="flag-note" rows={3} maxLength={500} placeholder="e.g. Please re-send — pages missing" value={note} onChange={e => setNote(e.target.value)} /><p className="text-xs text-muted-foreground">The client sees this note on their checklist.</p></div>
        <DialogFooter className="gap-2"><Button variant="ghost" onClick={() => setFlagging(null)}>Cancel</Button><Button onClick={() => { const line = flagging; setFlagging(null); if (line) void mark(line, 'flagged', note.trim() || undefined); }}>Flag and send back</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}
