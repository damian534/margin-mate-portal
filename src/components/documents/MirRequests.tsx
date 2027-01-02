import type { ReactNode } from 'react';
import { Landmark, Loader2, Mail } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { MirBatch, MirStatus } from '@/lib/mirRequests';
import { RemovedRequests, type RemovedRow } from './DocumentCard';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
const CHIP: Record<MirStatus['key'], string> = { rejected: 'bg-destructive/10 text-destructive border-destructive/40', awaiting_check: 'bg-warning/15 text-foreground border-warning/50', still_to_upload: 'bg-muted text-foreground border-border', approved: 'bg-success/10 text-success border-success/30' };
const Fact = ({ label, children }: { label: string; children: ReactNode }) => <div className="min-w-0"><dt className="text-xs leading-4 text-muted-foreground">{label}</dt><dd className="text-[13px] font-semibold leading-5">{children}</dd></div>;

/**
 * The deal's MIR tab: what the lender has asked for since lodgement, one card per request. It only lays out what the
 * documents panel already holds; asking, resending and reviewing are the same actions as before.
 */
export function MirRequests<T extends { id: string }>({ batches, loading, sample, removed, card, onRequest, onResend, resending }: {
  batches: MirBatch<T>[]; loading: boolean; sample: boolean; removed: RemovedRow[]; /** One document's own row, with its files and review buttons. */ card: (doc: T) => ReactNode;
  onRequest: () => void; onResend: (id: string, docs: T[]) => void; /** The request being prepared for a resend. */ resending: string | null;
}) {
  return <div className="docs-calm docs-in space-y-5" data-testid="mir-tab">
    <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-border pb-3 pt-2">
      <div className="min-w-0 flex-1 basis-72"><h3 className="text-lg font-semibold">Lender requests (MIR)</h3><p className="text-[13px] leading-5 text-muted-foreground">What the lender has asked for since you lodged. These stay separate from the client’s Documents list.</p></div>
      <Button size="sm" className="h-11 gap-2 px-4 sm:h-9" data-testid="request-mir" onClick={onRequest}><Landmark className="h-4 w-4" />Request MIR</Button>
    </header>
    {sample && batches.length > 0 && <p className="rounded-xl bg-muted/70 px-4 py-2.5 text-[13px] leading-5" data-testid="mir-sample">Sample requests, made up to show the layout. The due date is sample only: Connect doesn’t save one on real lender requests yet.</p>}
    {loading ? <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading lender requests…</p>
      : !batches.length ? <p className="rounded-xl bg-muted/70 px-4 py-6 text-center text-sm text-muted-foreground" data-testid="mir-empty">The lender hasn’t asked for anything more on this deal.</p>
        : batches.map(batch => <section key={batch.id} aria-label={`${batch.lender ?? 'Lender not recorded'} request`} data-testid="mir-request" data-lender={batch.lender ?? ''} data-status={batch.status.key} data-count={batch.documents.length} className="docs-card rounded-xl border border-border bg-card">
          <div className="space-y-2.5 border-b border-border px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2"><h4 className="flex min-w-0 flex-wrap items-center gap-x-2 text-base font-semibold"><span className="break-words">{batch.lender ?? 'Lender not recorded'}</span><span data-testid="mir-status" className={`rounded-full border px-2 font-sans text-[11px] font-semibold leading-[18px] tracking-normal ${CHIP[batch.status.key]}`}>{batch.status.label}</span></h4>
              {batch.saved && <Button size="sm" variant="ghost" className="h-10 gap-1.5 text-[13px] text-muted-foreground sm:h-8" disabled={resending === batch.id} onClick={() => onResend(batch.id, batch.documents)}><Mail className="h-4 w-4" />{resending === batch.id ? 'Preparing…' : 'Resend'}</Button>}</div>
            <dl className="flex flex-wrap gap-x-8 gap-y-2"><Fact label="Requested">{batch.requestedAt ? day(batch.requestedAt) : 'Not recorded'}</Fact><Fact label="Due">{batch.dueDate ? day(batch.dueDate) : 'No date'}</Fact><Fact label="Supplied">{batch.supplied} of {batch.documents.length}</Fact><Fact label="Approved">{batch.approved} of {batch.documents.length}</Fact></dl>
            {batch.message && <p className="text-[13px] leading-5 text-muted-foreground break-words">Message sent: {batch.message}</p>}
          </div>
          <h5 className="px-4 pt-2.5 text-[13px] font-semibold">What’s needed</h5>
          <ul className="divide-y divide-border px-1 pb-1">{batch.documents.map(card)}</ul>
        </section>)}
    <RemovedRequests rows={removed} sample={sample} />
  </div>;
}
