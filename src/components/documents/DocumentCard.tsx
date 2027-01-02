import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, Check, Download, FileText, Loader2, MoreHorizontal, RotateCcw, Send, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { BROKER_STATUS_LABEL, DOCUMENT_SECTIONS, brokerSummary, sectionOf, type BrokerStatus, type DocumentSectionKey, type Waiver } from '@/lib/brokerDocuments';
import { DOCUMENTS_MEANING, documentsDisplay, documentsLabel, reuploadLabel } from '@/lib/dealProgress';
import { documentFlags } from '../../../supabase/functions/_shared/documentChecks';
import { DocumentsBar, DocumentsLegend } from './DocumentsBar';
import { openClientFile } from '@/lib/openClientFile';
import { toast } from 'sonner';

const CHIP: Record<BrokerStatus, string> = {
  not_sent: 'bg-card text-muted-foreground border-dashed border-border', not_uploaded: 'bg-muted text-foreground border-border', awaiting_check: 'bg-warning/15 text-foreground border-warning/50',
  checked: 'bg-success/10 text-success border-success/30', reupload: 'bg-destructive/10 text-destructive border-destructive/40', waived: 'bg-card text-muted-foreground border-dashed border-border',
};
/** A tick that draws itself once, or simply appears when motion is reduced. */
export const Tick = ({ className = '', label }: { className?: string; label?: string }) => <span className={`docs-tick inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-success text-success-foreground ${className}`} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}><Check className="h-3.5 w-3.5" strokeWidth={3} /></span>;
const day = (iso: string) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });

export type CardFile = { id: string; file_name: string; file_path?: string | null; uploaded_at?: string | null; /** What the upload page noticed about it. */ checks?: unknown };
/** Ticking a document for the next request. */
export type CardSelect = { checked: boolean; toggle: (on: boolean) => void; /** Opens the review with just this one. */ only: () => void };
export type DocumentCardProps = {
  testId?: string; name: string; /** Its heading on the client's page. */ group?: string; description?: string | null; who?: string | null; status: BrokerStatus; /** The saved state behind the chip. */ state?: string;
  requestedAt?: string | null; uploadedAt?: string | null; files: CardFile[]; reason?: string | null; note?: ReactNode; badges?: ReactNode; sample?: boolean; busy?: boolean; disabled?: boolean; select?: CardSelect;
  /** When it was last checked: advice about older files is dropped. */ reviewedAt?: string | null; /** The client has not been asked for this yet, so they cannot see it. */ unsent?: boolean; /** Left out when there is nothing to check yet. */ onApprove?: () => void; onDecline?: () => void; onRemove?: () => void; /** Who said it is not needed, when and why. */ waiver?: Waiver | null; /** Puts a not-needed document back on the client's list. */ onRestore?: () => void;
  onDeleteFile?: (file: CardFile) => void; /** Less used actions, kept behind the row's ••• button. */ more?: ReactNode; children?: ReactNode;
};

/** The private file links of one document: open in a new tab, or download. */
export function DocumentFiles({ files, sample, onDelete }: { files: CardFile[]; sample?: boolean; onDelete?: (file: CardFile) => void }) {
  const open = async (file: CardFile, download = false) => { if (!(await openClientFile(file, { download, sample }))) toast.error('Could not open this file. Please try again.'); };
  const icon = 'inline-flex h-10 w-10 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
  return <ul className="flex flex-wrap items-center gap-x-3">{files.map(file => <li key={file.id} className="flex min-w-0 max-w-full items-center text-xs" data-testid="document-file">
    <button type="button" className="flex min-h-10 sm:min-h-7 min-w-0 items-center gap-1.5 rounded-md text-left font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Open ${file.file_name}`} onClick={() => void open(file)}><FileText className="h-3.5 w-3.5 shrink-0" aria-hidden /><span className="min-w-0 [overflow-wrap:anywhere]">{file.file_name}</span></button>{files.length > 1 && file.uploaded_at && <span className="whitespace-nowrap pl-1.5 text-muted-foreground">{day(file.uploaded_at)}</span>}
    <button type="button" className={icon} aria-label={`Download ${file.file_name}`} title="Download" onClick={() => void open(file, true)}><Download className="h-3.5 w-3.5" /></button>
    {onDelete && <button type="button" className={icon} aria-label={`Delete file ${file.file_name}`} title="Delete this file" onClick={() => onDelete(file)}><X className="h-3.5 w-3.5" /></button>}
  </li>)}</ul>;
}

/** One requested document as the broker sees it, on one compact row: where it stands, the files, and what can be done. */
export function DocumentCard(p: DocumentCardProps) {
  // Advice for whoever checks it, and only until they do. Approve and Reject never depend on it.
  const flags = p.status === 'awaiting_check' ? documentFlags({ name: p.name, hint: p.description }, p.files, { reviewedAt: p.reviewedAt }) : [];
  const [open, setOpen] = useState(false); const stop = p.busy || p.disabled; const button = 'h-10 sm:h-8 gap-1 px-2.5 text-[13px]'; const dates = [p.group, p.who ? `For ${p.who}` : '', p.requestedAt ? `Requested ${day(p.requestedAt)}` : '', p.uploadedAt ? `Uploaded ${day(p.uploadedAt)}` : ''].filter(Boolean).join(' · ');
  return <li className="list-none px-3 py-2" data-testid={p.testId} data-document={p.name} data-status={p.status} data-section={sectionOf(p.status)}>
    <div className="flex items-start gap-2.5">
      {p.select && <Checkbox className="mt-0.5 h-5 w-5 shrink-0" checked={p.select.checked} onCheckedChange={value => p.select!.toggle(value === true)} aria-label={`Select ${p.name} to request`} />}
      <div className="flex min-w-0 flex-1 flex-wrap items-start gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1 basis-64">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5"><h5 className="min-w-0 text-sm font-semibold leading-6 break-words">{p.name}</h5><span data-testid="doc-state" data-state={p.state ?? p.status} className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 text-[11px] font-semibold leading-[18px] ${CHIP[p.status]}`}>{p.status === 'checked' && <Check className="docs-check h-3 w-3" strokeWidth={3} aria-hidden />}{BROKER_STATUS_LABEL[p.status]}</span>{p.badges}</div>
          {p.description && <p className={p.files.length ? 'sr-only' : 'truncate text-xs leading-5 text-muted-foreground'} title={p.description}>{p.description}</p>}
          {p.status === 'reupload' && <p className="text-[13px] font-medium leading-5 text-destructive" data-testid="decline-reason">{p.reason ? `Reason: ${p.reason}` : 'No reason saved.'}{p.unsent && <span className="block font-normal">The client can’t see this yet — it goes on their list once you request it.</span>}</p>}
          {flags.length > 0 && <ul aria-label="Worth a look before you approve" data-testid="document-flags">{flags.map(flag => <li key={flag.text} data-flag={flag.code} className="flex items-start gap-1.5 text-[13px] leading-5"><AlertTriangle className="mt-[3px] h-3.5 w-3.5 shrink-0 text-warning" aria-hidden /><span><span className="font-medium">{flag.text}.</span> <span className="text-muted-foreground">{flag.why}</span></span></li>)}</ul>}
          {p.status === 'waived' && p.waiver && <p className="text-[13px] leading-5" data-testid="waiver-reason">{p.waiver.reason ? `Not needed: ${p.waiver.reason}` : 'Not needed. No reason saved.'}<span className="text-muted-foreground"> — {[p.waiver.by_name, day(p.waiver.at)].filter(Boolean).join(', ')}</span></p>}
          <div className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground"><p className="leading-5" data-testid="document-dates">{dates}</p>{p.files.length > 0 && <DocumentFiles files={p.files} sample={p.sample} onDelete={p.onDeleteFile} />}{p.note}</div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {p.onApprove && <Button type="button" size="sm" variant="outline" className={`${button} border-success/50 text-success hover:bg-success/10 hover:text-success`} disabled={stop} onClick={p.onApprove}>{p.busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}Approve</Button>}
          {p.onDecline && <Button type="button" size="sm" variant="outline" className={`${button} border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive`} disabled={stop} onClick={p.onDecline}><X className="h-3.5 w-3.5" />Reject</Button>}
          {p.onRestore && <Button type="button" size="sm" variant="outline" className={button} disabled={stop} onClick={p.onRestore}>{p.busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}Restore requirement</Button>}
          {p.onRemove && <Button type="button" size="icon" variant="ghost" className="h-10 w-10 sm:h-8 sm:w-8 text-muted-foreground hover:text-destructive" disabled={stop} aria-label="Remove" title="Remove this request" onClick={p.onRemove}><Trash2 className="h-4 w-4" /></Button>}
          {(p.more || p.select) && <Popover open={open} onOpenChange={setOpen}><PopoverTrigger asChild><Button type="button" size="icon" variant="ghost" className="h-10 w-10 sm:h-8 sm:w-8 text-muted-foreground" aria-label={`More for ${p.name}`} title="More"><MoreHorizontal className="h-4 w-4" /></Button></PopoverTrigger>
            <PopoverContent align="end" className="ff-paper flex w-64 flex-col p-1.5 [&_button]:w-full [&_button]:justify-start" data-testid="document-more" onClick={event => { if ((event.target as HTMLElement).closest('button')) setOpen(false); }}>
              {p.select && <Button type="button" size="sm" variant="ghost" className="h-10 sm:h-9 gap-2" disabled={stop} onClick={p.select.only}><Send className="h-4 w-4" />Request only this one</Button>}{p.more}</PopoverContent></Popover>}
        </div>
      </div>
    </div>
    {p.children}
  </li>;
}

/** One of a person's sections: Approved, Rejected, Still to upload, Awaiting check or Not needed. */
export function DocumentSection({ section, count, children }: { section: DocumentSectionKey; count: number; children: ReactNode }) {
  const label = DOCUMENT_SECTIONS.find(([key]) => key === section)![1]; const dot = { rejected: 'bg-destructive', still_to_upload: 'bg-muted-foreground', awaiting_check: 'bg-warning', approved: 'bg-success', not_needed: 'bg-muted-foreground' }[section];
  return <section aria-label={label} className="space-y-1.5" data-testid="person-section" data-section={section} data-count={count}>
    <h4 className="flex items-center gap-2 text-[13px] font-semibold leading-5"><span className={`h-2 w-2 rounded-full ${count ? dot : 'bg-border'}`} aria-hidden />{label}<span className="font-normal text-muted-foreground tabular-nums">{count || 'None'}</span></h4>
    {count > 0 && <div className="docs-card divide-y divide-border rounded-xl border border-border bg-card">{children}</div>}
  </section>;
}

/** The Documents measure for this list (uploaded of what was requested, and how many of those are checked), with what is left to do beside it. */
export function DocumentProgress({ statuses, countTestId = 'documents-count' }: { statuses: BrokerStatus[]; countTestId?: string }) {
  const s = brokerSummary(statuses); const { percent } = documentsDisplay(s);
  return <div className="space-y-2" data-testid="broker-progress">
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1"><span className="text-sm font-medium" title={DOCUMENTS_MEANING} data-testid={countTestId}>Documents <span className="text-xl font-bold tabular-nums">{percent === null ? '—' : `${percent}%`}</span>{percent !== null && ' uploaded'} · {documentsLabel(s)}</span>
      <span className="flex flex-wrap gap-x-3 text-sm" data-testid="broker-counts"><span>{s.toCheck} to check</span>{s.reupload > 0 && <span className="text-destructive">{reuploadLabel(s)}</span>}<span className="text-muted-foreground">{s.outstanding} not yet uploaded</span>{s.waived > 0 && <span className="text-muted-foreground">{s.waived} not needed</span>}{s.notSent > 0 && <span className="text-muted-foreground">{s.notSent} not sent yet</span>}</span></div>
    <DocumentsBar docs={s} className="h-2" /><DocumentsLegend docs={s} className="text-xs" />
  </div>;
}

export function DocumentGroup({ title, statuses = [], plain, children }: { title: string; statuses?: BrokerStatus[]; /** Just the cards, where a heading above already says what they are. */ plain?: boolean; children: ReactNode }) {
  const s = brokerSummary(statuses);
  if (plain) return <ul className="divide-y divide-border" data-testid="broker-doc-group" data-group={title}>{children}</ul>;
  return <section className="space-y-1.5" data-testid="broker-doc-group" data-group={title}>
    <div className="flex items-baseline justify-between gap-3 "><h4 className="text-sm font-semibold text-muted-foreground">{title}</h4>{s.total > 0 && <span className="text-xs text-muted-foreground" data-testid="group-count">{documentsLabel(s)}{s.reupload > 0 && <span className="text-destructive"> · {reuploadLabel(s)}</span>}</span>}</div>
    <ul className="divide-y divide-border rounded-xl border border-border bg-card">{children}</ul>
  </section>;
}

/** Keeps the last document's words on a dialog while it fades out. */
function useLast<T>(value: T | null) { const last = useRef(value); if (value) last.current = value; return last.current; }
export const REASON_MAX = 500;
/** Asks why, in the app's own dialog: a browser pop-up can be suppressed, which would silently cancel the rejection. */
export function DeclineDialog({ name, onCancel, onConfirm }: { name: string | null; onCancel: () => void; onConfirm: (reason: string) => void }) {
  const shown = useLast(name); const [reason, setReason] = useState(''); const [missing, setMissing] = useState(false);
  useEffect(() => { setReason(''); setMissing(false); }, [name]);
  return <Dialog open={!!name} onOpenChange={next => { if (!next) onCancel(); }}><DialogContent className="ff-paper sm:max-w-md" data-testid="decline-dialog">
    <DialogHeader><DialogTitle>Reject “{shown}”</DialogTitle><DialogDescription>It moves to Rejected, ticked and ready for your next request. The client sees your reason on their page, and the file they sent is kept. No email or message is sent by this.</DialogDescription></DialogHeader>
    <div className="space-y-1.5"><label htmlFor="decline-reason" className="text-sm font-medium">Reason the client will see</label><Textarea id="decline-reason" rows={3} maxLength={REASON_MAX} placeholder="e.g. Page 2 is missing — please send all pages" aria-invalid={missing} value={reason} onChange={e => { setReason(e.target.value); setMissing(false); }} />{missing && <p role="alert" className="text-sm font-medium text-destructive">Enter a short reason so the client knows what to send again.</p>}</div>
    <DialogFooter className="gap-2"><Button variant="ghost" onClick={onCancel}>Cancel</Button><Button variant="destructive" onClick={() => { const text = reason.trim(); if (!text) { setMissing(true); return; } onConfirm(text); }}>Reject document</Button></DialogFooter>
  </DialogContent></Dialog>;
}
/** Asks why a document is not needed. The reason is for staff only: the client just stops being asked. */
export function NotNeededDialog({ target: current, busy, onCancel, onConfirm }: { target: { name: string; who?: string | null } | null; busy?: boolean; onCancel: () => void; onConfirm: (reason: string) => void }) {
  const target = useLast(current); const [reason, setReason] = useState(''); const [missing, setMissing] = useState(false); const open = !!current;
  useEffect(() => { if (open) { setReason(''); setMissing(false); } }, [open]);
  return <Dialog open={open} onOpenChange={next => { if (!next && !busy) onCancel(); }}><DialogContent className="ff-paper sm:max-w-md" data-testid="not-needed-dialog">
    <DialogHeader><DialogTitle>Mark “{target?.name}” as not needed{target?.who ? ` from ${target.who}` : ''}?</DialogTitle><DialogDescription>They stop being asked for it: it leaves their page, reminders and your counts. Any file they sent is kept, nothing is sent to them, and you can restore it any time.</DialogDescription></DialogHeader>
    <div className="space-y-1.5"><label htmlFor="not-needed-reason" className="text-sm font-medium">Why isn’t it needed? Only your team sees this.</label><Textarea id="not-needed-reason" rows={2} maxLength={300} placeholder="e.g. Passport provided instead of driver licence" aria-invalid={missing} value={reason} onChange={e => { setReason(e.target.value); setMissing(false); }} />{missing && <p role="alert" className="text-sm font-medium text-destructive">Enter a short reason for the history.</p>}</div>
    <DialogFooter className="gap-2"><Button variant="ghost" disabled={busy} onClick={onCancel}>Cancel</Button><Button disabled={busy} onClick={() => { const text = reason.trim(); if (!text) { setMissing(true); return; } onConfirm(text); }}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Mark as not needed</Button></DialogFooter>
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
