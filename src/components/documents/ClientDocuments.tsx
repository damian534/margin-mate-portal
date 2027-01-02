import type { ReactNode } from 'react';
import { DocumentsBar, DocumentsLegend } from './DocumentsBar';
import { documentsDisplay, reuploadLabel, type DocumentsMeasure } from '@/lib/dealProgress';

/** What a client reads beside one document. Checked only ever means a person has checked it. */
export type ClientStatus = 'todo' | 'uploaded' | 'checked' | 'again' | 'waived' | 'optional';
const PILL: Record<ClientStatus, [string, string]> = { todo: ['Not uploaded', 'bg-muted text-muted-foreground'], optional: ['Only if it applies', 'bg-muted text-muted-foreground'], uploaded: ['Uploaded — we’re checking it', 'bg-warning/15 text-foreground'], checked: ['Checked', 'bg-success/10 text-success'], again: ['Needs another go', 'bg-destructive/10 text-destructive'], waived: ['Not needed', 'bg-muted text-muted-foreground'] };
export const ClientPill = ({ status }: { status: ClientStatus }) => <span data-testid="client-status" className={`inline-flex w-fit shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${PILL[status][1]}`}>{PILL[status][0]}</span>;

/** Whose list it is, how far along they are, and one plain sentence about what happens now. */
export function ClientProgress({ name, docs, business, title, hint, children }: { name?: string | null; docs: DocumentsMeasure; business: string; /** Said instead, when there is something better to say. */ title?: string; hint?: string; children?: ReactNode }) {
  const shown = documentsDisplay(docs); const done = shown.complete || !docs.total;
  return <div className="space-y-5">
    <div className="space-y-2">{name && <p className="text-base text-muted-foreground" data-testid="client-name">{name}</p>}
      <h1 className="text-[34px] leading-[1.1] sm:text-[40px]">{title ?? (done ? 'All done. Thank you.' : shown.allUploaded ? 'Everything is uploaded. Thank you.' : shown.uploaded ? `You’re ${shown.percent}% there.` : 'Your document checklist.')}</h1>
      <p className="text-base leading-7 text-muted-foreground">{hint ?? (done ? `${business} has everything on your list. You can still add or replace files here.` : shown.allUploaded ? `${business} still needs to check your documents. You can still add or replace files here.` : docs.reupload ? `${docs.reupload === 1 ? 'One document needs' : `${docs.reupload} documents need`} another go. We’ll show you exactly what to fix.` : 'Add what you have now. You can close this page and come back with the same link — your progress is kept.')}</p></div>
    {docs.total > 0 && <div className="space-y-2" data-testid="doc-progress"><DocumentsBar docs={docs} className="h-2" /><p className="text-sm text-muted-foreground"><span className="font-semibold text-foreground tabular-nums">{shown.uploaded} of {docs.total}</span> uploaded, {docs.checked} checked{docs.reupload > 0 && <span className="text-destructive"> · {reuploadLabel(docs)}</span>}</p><DocumentsLegend docs={docs} className="text-xs" /></div>}
    {children}
  </div>;
}
/** Everything sent back, first and on its own, each with what to fix. */
export const ClientAttention = ({ count, children }: { count: number; children: ReactNode }) => count ? <section aria-label="Needs another go" data-testid="client-attention" className="docs-in space-y-4"><div><h2 className="text-2xl font-semibold">Let’s fix {count === 1 ? 'this one' : 'these'} first</h2><p className="text-[15px] leading-6 text-muted-foreground">Thanks for sending {count === 1 ? 'it' : 'them'}. We just need a better copy.</p></div>{children}</section> : null;
