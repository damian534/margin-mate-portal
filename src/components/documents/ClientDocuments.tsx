import type { ReactNode } from 'react';
import { DocumentsBar, DocumentsLegend } from './DocumentsBar';
import { documentsDisplay, type DocumentsMeasure } from '@/lib/dealProgress';

/** What a client reads beside one document. Checked only ever means a person has checked it. */
export type ClientStatus = 'todo' | 'uploaded' | 'checked' | 'again' | 'waived' | 'optional';
const PILL: Record<ClientStatus, [string, string]> = { todo: ['Not uploaded', 'bg-muted text-muted-foreground'], optional: ['Only if it applies', 'bg-muted text-muted-foreground'], uploaded: ['Uploaded — we’re checking it', 'bg-warning/15 text-foreground'], checked: ['Checked', 'bg-success/10 text-success'], again: ['Needs a better copy', 'bg-warning/15 text-foreground'], waived: ['Not needed', 'bg-muted text-muted-foreground'] };
export const ClientPill = ({ status }: { status: ClientStatus }) => <span data-testid="client-status" className={`inline-flex w-fit shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${PILL[status][1]}`}>{PILL[status][0]}</span>;

/** Whose list it is, how far along they are, and one plain sentence about what happens now. */
export function ClientProgress({ name, docs, business, title, hint, children }: { name?: string | null; docs: DocumentsMeasure; business: string; /** Said instead, when there is something better to say. */ title?: string; hint?: string; children?: ReactNode }) {
  const shown = documentsDisplay(docs); const done = shown.complete || !docs.total;
  return <div className="space-y-4">
    <div className="space-y-2">{name && <p className="text-base text-muted-foreground" data-testid="client-name">{name}</p>}
      <h1 className="text-[28px] leading-[1.15] sm:text-[32px]">{title ?? (done ? 'All done. Thank you.' : shown.allUploaded ? 'Everything is uploaded. Thank you.' : shown.uploaded ? `You’re ${shown.percent}% there.` : 'Your document checklist.')}</h1>
      <p className="text-[15px] leading-6 text-muted-foreground">{hint ?? (done ? `${business} has everything on your list. You can still add or replace files here.` : shown.allUploaded ? `${business} still needs to check your documents. You can still add or replace files here.` : docs.reupload ? `${docs.reupload === 1 ? 'One document needs' : `${docs.reupload} documents need`} a better copy. We’ll show you exactly what to fix.` : 'Add what you have now. You can close this page and come back with the same link — your progress is kept.')}</p></div>
    {docs.total > 0 && <div className="space-y-2" data-testid="doc-progress"><DocumentsBar docs={docs} className="h-2" /><p className="text-sm text-muted-foreground"><span className="font-semibold text-foreground tabular-nums">{shown.uploaded} of {docs.total}</span> uploaded, {docs.checked} checked{docs.reupload > 0 && <span> · {docs.reupload} to send again</span>}</p><DocumentsLegend docs={docs} className="text-xs" /></div>}
    {children}
  </div>;
}
/** Everything sent back, first and on its own, each with what to fix. */
export const ClientAttention = ({ count, children }: { count: number; children: ReactNode }) => count ? <section aria-label="Needs a better copy" data-testid="client-attention" className="docs-in space-y-3"><div><h2 className="text-lg font-semibold">Let’s fix {count === 1 ? 'this one' : 'these'} first</h2><p className="text-sm leading-6 text-muted-foreground">Thanks for sending {count === 1 ? 'it' : 'them'}. We just need a better copy.</p></div>{children}</section> : null;
/** The same sections the broker works from, in the client's words: what is still to come, then what is done. */
export const ClientSection = ({ section, children }: { section: 'outstanding' | 'approved'; children: ReactNode }) => <section data-testid="client-section" data-section={section} className="space-y-3"><h2 className="text-lg font-semibold">{section === 'approved' ? 'All done' : 'Still to finish'}</h2>{children}</section>;
/** What to fix, kindly and exactly. */
export const ClientReason = ({ reason, testId }: { reason?: string | null; testId: string }) => <p className="rounded-lg bg-warning/10 px-3 py-2 text-sm leading-6 text-foreground" data-testid={testId}><span className="font-semibold">What to fix: </span>{reason || 'please send a clearer, complete copy.'}</p>;
