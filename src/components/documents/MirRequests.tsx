import { useState, type ReactNode } from 'react';
import { FolderCheck, Landmark, Loader2, Mail } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { sortMir, type MirBatch, type MirSort, type MirStatus } from '@/lib/mirRequests';
import { dueState, type DueState } from '../../../supabase/functions/_shared/mirDue';
import { DueDateEditor } from './MirDueDate';
import { RemovedRequests, type RemovedRow } from './DocumentCard';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
const CHIP: Record<MirStatus['key'], string> = { rejected: 'bg-destructive/10 text-destructive border-destructive/40', awaiting_check: 'bg-warning/15 text-foreground border-warning/50', still_to_upload: 'bg-muted text-foreground border-border', approved: 'bg-success/10 text-success border-success/30' };
/** A date on its own has no time of day, so it is shown as written and never shifted. */
const dueDate = (due: string) => new Date(`${due}T00:00:00`).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const DUE: Record<DueState['key'], string> = { overdue: 'bg-destructive/10 text-destructive border-destructive/40', soon: 'bg-warning/15 text-foreground border-warning/50', later: 'bg-muted text-foreground border-border', met: '', none: '' };
const Fact = ({ label, children }: { label: string; children: ReactNode }) => <div className="min-w-0"><dt className="text-xs leading-4 text-muted-foreground">{label}</dt><dd className="text-[13px] font-semibold leading-5">{children}</dd></div>;

/**
 * The deal's MIR tab: what the lender has asked for since lodgement, one card per request. It only lays out what the
 * documents panel already holds; asking, resending and reviewing are the same actions as before.
 */
export function MirRequests<T extends { id: string }>({ batches, loading, sample, removed, card, onRequest, onResend, resending, onDueDate, onReminder, onLenderPack }: {
  /** Opens the lender pack for the whole deal. */ onLenderPack?: () => void;
  batches: MirBatch<T>[]; loading: boolean; sample: boolean; removed: RemovedRow[]; /** One document's own row, with its files and review buttons. */ card: (doc: T) => ReactNode;
  /** Saves a request's due date. False when it could not be saved. */ onDueDate: (id: string, due: string | null) => Promise<boolean>; /** Shows the reminder a due date sends. */ onReminder: (batch: MirBatch<T>) => void;
  onRequest: () => void; onResend: (id: string, docs: T[]) => void; /** The request being prepared for a resend. */ resending: string | null;
}) {
  const [sort, setSort] = useState<MirSort>('due'); const now = new Date(); const dated = batches.some(batch => batch.dueDate); const sorted = sortMir(batches, dated ? sort : 'newest');
  return <div className="docs-calm docs-in space-y-5" data-testid="mir-tab">
    <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-border pb-3 pt-2">
      <div className="min-w-0 flex-1 basis-72"><h3 className="text-lg font-semibold">Lender requests (MIR)</h3><p className="text-[13px] leading-5 text-muted-foreground">What the lender has asked for since you lodged. These stay separate from the client’s Documents list.</p></div>
      <div className="flex flex-wrap gap-2">{onLenderPack && <Button size="sm" variant="outline" className="h-11 gap-2 sm:h-9" data-testid="mir-lender-pack-button" title="Every approved document on this deal, lender requests included. You check the list first." onClick={onLenderPack}><FolderCheck className="h-4 w-4" />Lender pack</Button>}
      <Button size="sm" className="h-11 gap-2 px-4 sm:h-9" data-testid="request-mir" onClick={onRequest}><Landmark className="h-4 w-4" />Request MIR</Button></div>
    </header>
    {sample && batches.length > 0 && <p className="rounded-xl bg-muted/70 px-4 py-2.5 text-[13px] leading-5" data-testid="mir-sample">Sample requests, made up so you can try the due dates and sorting. Changes here are not saved and nothing is sent.</p>}
    {dated && batches.length > 1 && <div role="group" aria-label="Sort lender requests" className="flex flex-wrap items-center gap-1.5"><span className="text-[13px] text-muted-foreground">Sort by</span>{([['due', 'Soonest due'], ['newest', 'Newest request']] as const).map(([key, label]) => <Button key={key} size="sm" variant={sort === key ? 'default' : 'outline'} className="h-10 text-[13px] sm:h-8" aria-pressed={sort === key} onClick={() => setSort(key)}>{label}</Button>)}</div>}
    {loading ? <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading lender requests…</p>
      : !batches.length ? <p className="rounded-xl bg-muted/70 px-4 py-6 text-center text-sm text-muted-foreground" data-testid="mir-empty">The lender hasn’t asked for anything more on this deal.</p>
        : sorted.map(batch => { const due = dueState(batch.dueDate, now, batch.supplied === batch.documents.length); const lender = batch.lender ?? 'Lender not recorded'; return <section key={batch.id} aria-label={`${batch.lender ?? 'Lender not recorded'} request`} data-testid="mir-request" data-lender={batch.lender ?? ''} data-status={batch.status.key} data-due={due.key} data-count={batch.documents.length} className="docs-card rounded-xl border border-border bg-card">
          <div className="space-y-2.5 border-b border-border px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2"><h4 className="flex min-w-0 flex-wrap items-center gap-x-2 text-base font-semibold"><span className="break-words">{batch.lender ?? 'Lender not recorded'}</span><span data-testid="mir-status" className={`rounded-full border px-2 font-sans text-[11px] font-semibold leading-[18px] tracking-normal ${CHIP[batch.status.key]}`}>{batch.status.label}</span>{due.label && due.key !== 'none' && <span data-testid="mir-due" className={`rounded-full border px-2 font-sans text-[11px] font-semibold leading-[18px] tracking-normal ${DUE[due.key]}`}>{due.label}</span>}</h4>
              {batch.saved && <Button size="sm" variant="ghost" className="h-10 gap-1.5 text-[13px] text-muted-foreground sm:h-8" disabled={resending === batch.id} onClick={() => onResend(batch.id, batch.documents)}><Mail className="h-4 w-4" />{resending === batch.id ? 'Preparing…' : 'Resend'}</Button>}</div>
            <dl className="flex flex-wrap gap-x-8 gap-y-2"><Fact label="Requested">{batch.requestedAt ? day(batch.requestedAt) : 'Not recorded'}</Fact><Fact label="Due"><span className="flex flex-wrap items-center gap-x-2"><span>{batch.dueDate ? dueDate(batch.dueDate) : 'No date'}</span>{batch.saved && <DueDateEditor lender={lender} value={batch.dueDate} onSave={value => onDueDate(batch.id, value)} />}</span></Fact><Fact label="Supplied">{batch.supplied} of {batch.documents.length}</Fact><Fact label="Approved">{batch.approved} of {batch.documents.length}</Fact></dl>
            {(due.key === 'soon' || due.key === 'later') && <p className="text-[13px] leading-5 text-muted-foreground">Anyone who still owes something is reminded by email two days before and on the day. <button type="button" className="min-h-8 underline underline-offset-2 hover:text-foreground" aria-label={`Preview the reminder for ${lender}`} onClick={() => onReminder(batch)}>Preview</button></p>}
            {batch.message && <p className="text-[13px] leading-5 text-muted-foreground break-words">Message sent: {batch.message}</p>}
          </div>
          <h5 className="px-4 pt-2.5 text-[13px] font-semibold">What’s needed</h5>
          <ul className="divide-y divide-border px-1 pb-1">{batch.documents.map(card)}</ul>
        </section>; })}
    <RemovedRequests rows={removed} sample={sample} />
  </div>;
}
