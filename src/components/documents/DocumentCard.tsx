import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BadgeCheck, Check, CircleAlert, CircleDashed, Clock, Download, ExternalLink, FileText, Loader2, RotateCcw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { BROKER_STATUS_LABEL, brokerSummary, type BrokerStatus } from '@/lib/brokerDocuments';
import { DOCUMENTS_MEANING, documentsDisplay, documentsLabel, reuploadLabel } from '@/lib/dealProgress';
import { DocumentsBar, DocumentsLegend } from './DocumentsBar';
import { openClientFile } from '@/lib/openClientFile';
import { toast } from 'sonner';

const CHIP: Record<BrokerStatus, string> = {
  not_sent: 'bg-card text-muted-foreground border-dashed border-border', not_uploaded: 'bg-muted text-foreground border-border', awaiting_check: 'bg-warning/15 text-foreground border-warning/50',
  checked: 'bg-success/10 text-success border-success/30', reupload: 'bg-destructive/10 text-destructive border-destructive/40', waived: 'bg-card text-muted-foreground border-dashed border-border',
};
/** A tick that draws itself once, or simply appears when motion is reduced. */
export const Tick = ({ className = '', label }: { className?: string; label?: string }) => <span className={`docs-tick inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-success text-success-foreground ${className}`} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}><Check className="h-3.5 w-3.5" strokeWidth={3} /></span>;
const icon = (status: BrokerStatus) => { const c = 'h-6 w-6 shrink-0 stroke-[1.5]';
  return status === 'checked' ? <Tick /> : status === 'reupload' ? <CircleAlert className={`${c} text-destructive`} aria-hidden /> : status === 'awaiting_check' ? <Clock className={`${c} text-warning`} aria-hidden /> : <CircleDashed className={`${c} text-muted-foreground`} aria-hidden />; };
const day = (iso: string) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });

export type CardFile = { id: string; file_name: string; file_path?: string | null; uploaded_at?: string | null };
export type DocumentCardProps = {
  testId?: string; name: string; description?: string | null; who?: string | null; status: BrokerStatus; /** The saved state behind the chip. */ state?: string;
  requestedAt?: string | null; uploadedAt?: string | null; files: CardFile[]; reason?: string | null; note?: ReactNode; badges?: ReactNode; sample?: boolean; busy?: boolean; disabled?: boolean;
  /** The client has not been asked for this yet, so they cannot see it. */ unsent?: boolean; /** Left out when there is nothing to check yet. */ onApprove?: () => void; onDecline?: () => void; onRemove?: () => void;
  onDeleteFile?: (file: CardFile) => void; /** Quieter actions that already existed, such as Undo. */ more?: ReactNode; children?: ReactNode;
};

/** The private file links of one document: open in a new tab, or download. */
export function DocumentFiles({ files, sample, onDelete }: { files: CardFile[]; sample?: boolean; onDelete?: (file: CardFile) => void }) {
  const open = async (file: CardFile, download = false) => { if (!(await openClientFile(file, { download, sample }))) toast.error('Could not open this file. Please try again.'); };
  return <ul className="space-y-1.5">{files.map(file => <li key={file.id} className="flex flex-wrap items-center gap-x-2 rounded-lg border border-border bg-card pl-3 pr-1 min-h-11 text-sm" data-testid="document-file">
    <FileText className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden /><span className="min-w-0 flex-1 basis-36 break-words py-2 [overflow-wrap:anywhere]">{file.file_name}{file.uploaded_at && <span className="text-xs text-muted-foreground"> · {day(file.uploaded_at)}</span>}</span>
    <Button type="button" variant="ghost" size="sm" className="h-10 gap-1.5 text-primary" aria-label={`Open ${file.file_name}`} onClick={() => void open(file)}><ExternalLink className="h-4 w-4" />Open</Button>
    <Button type="button" variant="ghost" size="icon" className="h-10 w-10 text-muted-foreground" aria-label={`Download ${file.file_name}`} title="Download" onClick={() => void open(file, true)}><Download className="h-4 w-4" /></Button>
    {onDelete && <Button type="button" variant="ghost" size="icon" className="h-10 w-10 text-muted-foreground" aria-label={`Delete file ${file.file_name}`} title="Delete this file" onClick={() => onDelete(file)}><Trash2 className="h-4 w-4" /></Button>}
  </li>)}</ul>;
}

/** One requested document as the broker sees it: the client's own wording, where it stands, the files, and what can be done. */
export function DocumentCard(p: DocumentCardProps) {
  const stop = p.busy || p.disabled; const button = 'h-11 sm:h-9 gap-1.5';
  return <li className={`list-none docs-card rounded-xl border border-border bg-card p-5 space-y-4 ${p.status === 'not_sent' ? 'border-dashed' : ''}`} data-testid={p.testId} data-status={p.status}>
    <div className="flex items-start gap-4">
      {icon(p.status)}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5"><h5 className="min-w-0 text-[17px] font-semibold leading-6 break-words">{p.name}</h5>
          <span data-testid="doc-state" data-state={p.state ?? p.status} className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${CHIP[p.status]}`}>{BROKER_STATUS_LABEL[p.status]}</span></div>
        {p.description && <p className="text-[15px] leading-6 text-muted-foreground whitespace-pre-wrap break-words">{p.description}</p>}
        <p className="pt-0.5 text-xs text-muted-foreground" data-testid="document-dates">{[p.who ? `For ${p.who}` : '', p.requestedAt ? `Requested ${day(p.requestedAt)}` : '', p.uploadedAt ? `Uploaded ${day(p.uploadedAt)}` : ''].filter(Boolean).join(' · ')}</p>
        {p.badges && <div className="flex flex-wrap gap-1.5 pt-1.5 empty:hidden">{p.badges}</div>}
      </div>
    </div>
    <div className="space-y-4 empty:hidden sm:pl-10">
      {p.status === 'reupload' && <p className="rounded-lg bg-destructive/5 p-4 text-[15px] font-medium text-destructive" data-testid="decline-reason">Declined{p.reason ? `: ${p.reason}` : '.'}{p.unsent && <span className="block font-normal">The client can’t see this yet — it goes on their list when you press Request Documents.</span>}</p>}
      {p.note}
      {p.files.length > 0 && <DocumentFiles files={p.files} sample={p.sample} onDelete={p.onDeleteFile} />}
      {p.children}
      <div className="flex flex-wrap items-center gap-2">
        {p.onApprove && <Button type="button" size="sm" variant={p.status === 'reupload' ? 'outline' : 'default'} className={`${button} ${p.status === 'reupload' ? '' : 'bg-success text-success-foreground hover:bg-success/90'}`} disabled={stop} onClick={p.onApprove}>{p.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <BadgeCheck className="h-4 w-4" />}Approve</Button>}
        {p.onDecline && <Button type="button" size="sm" variant="outline" className={`${button} border-destructive/50 text-destructive hover:bg-destructive/10 hover:text-destructive`} disabled={stop} onClick={p.onDecline}><RotateCcw className="h-4 w-4" />Decline</Button>}
        {p.more}
        {p.onRemove && <Button type="button" size="sm" variant="ghost" className={`${button} ml-auto text-muted-foreground hover:text-destructive`} disabled={stop} onClick={p.onRemove}><Trash2 className="h-4 w-4" />Remove</Button>}
      </div>
    </div>
  </li>;
}

/** The Documents measure for this list (uploaded of what was requested, and how many of those are checked), with what is left to do beside it. */
export function DocumentProgress({ statuses, countTestId = 'documents-count' }: { statuses: BrokerStatus[]; countTestId?: string }) {
  const s = brokerSummary(statuses); const { percent } = documentsDisplay(s);
  return <div className="space-y-2" data-testid="broker-progress">
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1"><span className="text-sm font-medium" title={DOCUMENTS_MEANING} data-testid={countTestId}>Documents <span className="text-xl font-bold tabular-nums">{percent === null ? '—' : `${percent}%`}</span>{percent !== null && ' uploaded'} · {documentsLabel(s)}</span>
      <span className="flex flex-wrap gap-x-3 text-sm" data-testid="broker-counts"><span>{s.toCheck} to check</span>{s.reupload > 0 && <span className="text-destructive">{reuploadLabel(s)}</span>}<span className="text-muted-foreground">{s.outstanding} not yet uploaded</span>{s.waived > 0 && <span className="text-muted-foreground">{s.waived} waived</span>}{s.notSent > 0 && <span className="text-muted-foreground">{s.notSent} not sent yet</span>}</span></div>
    <DocumentsBar docs={s} className="h-2" /><DocumentsLegend docs={s} className="text-xs" />
  </div>;
}

export function DocumentGroup({ title, statuses = [], plain, children }: { title: string; statuses?: BrokerStatus[]; /** Just the cards, where a heading above already says what they are. */ plain?: boolean; children: ReactNode }) {
  const s = brokerSummary(statuses);
  if (plain) return <ul className="space-y-3" data-testid="broker-doc-group" data-group={title}>{children}</ul>;
  return <section className="space-y-3" data-testid="broker-doc-group" data-group={title}>
    <div className="flex items-baseline justify-between gap-3 "><h4 className="text-sm font-semibold text-muted-foreground">{title}</h4>{s.total > 0 && <span className="text-xs text-muted-foreground" data-testid="group-count">{documentsLabel(s)}{s.reupload > 0 && <span className="text-destructive"> · {reuploadLabel(s)}</span>}</span>}</div>
    <ul className="space-y-3">{children}</ul>
  </section>;
}

/** Keeps the last document's words on a dialog while it fades out. */
function useLast<T>(value: T | null) { const last = useRef(value); if (value) last.current = value; return last.current; }
export const REASON_MAX = 500;
/** Asks why, in the app's own dialog: a browser pop-up can be suppressed, which would silently cancel the decline. */
export function DeclineDialog({ name, askName, onCancel, onConfirm }: { name: string | null; /** Offers “Ask [Name] to re-upload”, which adds it to that applicant's pending updates. */ askName?: string; onCancel: () => void; onConfirm: (reason: string, ask: boolean) => void }) {
  const shown = useLast(name); const [reason, setReason] = useState(''); const [missing, setMissing] = useState(false); const [ask, setAsk] = useState(true);
  useEffect(() => { setReason(''); setMissing(false); setAsk(true); }, [name]);
  return <Dialog open={!!name} onOpenChange={next => { if (!next) onCancel(); }}><DialogContent className="ff-paper sm:max-w-md" data-testid="decline-dialog">
    <DialogHeader><DialogTitle>Decline “{shown}”</DialogTitle><DialogDescription>It is marked Needs re-upload and the client sees your reason on their page. The file they sent is kept. No email or message is sent by this.</DialogDescription></DialogHeader>
    <div className="space-y-1.5"><label htmlFor="decline-reason" className="text-sm font-medium">Reason the client will see</label><Textarea id="decline-reason" rows={3} maxLength={REASON_MAX} placeholder="e.g. Page 2 is missing — please send all pages" aria-invalid={missing} value={reason} onChange={e => { setReason(e.target.value); setMissing(false); }} />{missing && <p role="alert" className="text-sm font-medium text-destructive">Enter a short reason so the client knows what to send again.</p>}</div>
    {askName && <div className="flex items-start gap-3 rounded-lg border border-border p-3"><Checkbox id="decline-ask" className="mt-0.5 h-5 w-5" checked={ask} onCheckedChange={value => setAsk(value === true)} /><label htmlFor="decline-ask" className="cursor-pointer text-sm font-medium">Ask {askName} to re-upload<span className="block font-normal text-muted-foreground">Adds it to {askName}’s pending updates. You send them all in one email when you’re ready.</span></label></div>}
    <DialogFooter className="gap-2"><Button variant="ghost" onClick={onCancel}>Cancel</Button><Button variant="destructive" onClick={() => { const text = reason.trim(); if (!text) { setMissing(true); return; } onConfirm(text, !!askName && ask); }}>Decline document</Button></DialogFooter>
  </DialogContent></Dialog>;
}
export function RemoveDialog({ target: current, busy, onCancel, onConfirm }: { target: { name: string; who?: string | null; files: number } | null; busy?: boolean; onCancel: () => void; onConfirm: () => void }) {
  const target = useLast(current);
  return <AlertDialog open={!!current} onOpenChange={next => { if (!next && !busy) onCancel(); }}><AlertDialogContent data-testid="remove-dialog">
    <AlertDialogHeader><AlertDialogTitle>Remove “{target?.name}”{target?.who ? ` for ${target.who}` : ''}?</AlertDialogTitle><AlertDialogDescription>The client is no longer asked for it, and it leaves this list and the counts. {target?.files ? `The ${target.files} uploaded file${target.files === 1 ? ' is' : 's are'} kept under Removed requests.` : 'Nothing has been uploaded for it.'} The removal is recorded, and nothing is sent to the client.</AlertDialogDescription></AlertDialogHeader>
    <AlertDialogFooter><AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel><Button variant="destructive" disabled={busy} onClick={onConfirm}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Remove request</Button></AlertDialogFooter>
  </AlertDialogContent></AlertDialog>;
}
export type RemovedRow = { id: string; name: string; who?: string | null; removedAt?: string | null; files: CardFile[] };
/** Requests a broker took off the list. Closed by default; the files stay openable for the record. */
export function RemovedRequests({ rows, sample }: { rows: RemovedRow[]; sample?: boolean }) {
  if (!rows.length) return null;
  return <details className="px-1" data-testid="removed-requests"><summary className="cursor-pointer text-sm font-medium text-muted-foreground">Removed requests ({rows.length}) — kept on record, not shown to the client</summary>
    <ul className="space-y-3 pt-3">{rows.map(row => <li key={row.id} className="space-y-1.5"><p className="text-sm font-medium break-words">{row.name}{row.who ? ` — ${row.who}` : ''}{row.removedAt && <span className="font-normal text-muted-foreground"> · removed {day(row.removedAt)}</span>}</p>{row.files.length ? <DocumentFiles files={row.files} sample={sample} /> : <p className="text-xs text-muted-foreground">No file was uploaded.</p>}</li>)}</ul></details>;
}
