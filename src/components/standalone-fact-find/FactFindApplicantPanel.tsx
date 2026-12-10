import { useState } from 'react';
import { Copy, ExternalLink, Link2, PenLine, RefreshCw, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { factFindCall } from '@/lib/factFindApi';
import { STATUS_LABEL, STEP_TITLES, applicantStatus, type FactFindAnswers } from '../../../supabase/functions/_shared/factFindAnswers';
import { documentChecklist, documentProgress, purposeLabel, type DocUpload } from '../../../supabase/functions/_shared/factFindDocuments';
import { FactFindSummary } from './FactFindSummary';
import { toast } from 'sonner';

export type FactFindApplicantRow = {
  id: string; name: string; display_order: number; current_step: number; revision: number; answers: FactFindAnswers;
  signed_at: string | null; signature_name: string | null; declaration_text: string | null; signature_ip: string | null;
  doc_id_type?: string | null; document_requests?: { fact_find_item: string | null; status: string; document_request_files: { id: string }[] }[];
  fact_find_consents: { typed_name: string; accepted_at: string; ip: string | null; privacy_version: string; privacy_text: string; user_agent: string }[];
};
export type FactFindRow = { id: string; deal_id: string; status: string; progress_pct: number; doc_purpose?: string | null; fact_find_applicants: FactFindApplicantRow[] };
export const FACT_FIND_SELECT = '*,fact_find_applicants(*,fact_find_consents(*),document_requests(fact_find_item,status,document_request_files(id)))';

/** Document completion for one applicant, or null until they have signed and said what they are looking to do. */
export function applicantDocuments(applicant: FactFindApplicantRow, purpose?: string | null) {
  if (!applicant.signed_at) return null;
  const items = documentChecklist(purpose, applicant.doc_id_type, applicant.answers);
  if (!items) return null;
  const uploads: DocUpload[] = (applicant.document_requests ?? []).map(row => ({ item: row.fact_find_item, status: row.status, files: row.document_request_files ?? [] }));
  return documentProgress(items, uploads);
}
/** One-line summary for lists: documents and ID across every applicant on the fact find. */
export function factFindDocumentsLine(find: FactFindRow) {
  const all = find.fact_find_applicants.map(a => applicantDocuments(a, find.doc_purpose)).filter(Boolean) as NonNullable<ReturnType<typeof applicantDocuments>>[];
  if (!all.length) return find.fact_find_applicants.some(a => a.signed_at) ? 'Documents not started · ID not received' : '';
  const total = all.reduce((n, p) => n + p.total, 0); const complete = all.reduce((n, p) => n + p.complete, 0);
  return `Documents ${complete} of ${total} · ID ${all.every(p => p.idReceived) ? 'received' : 'not received'}`;
}

export function FactFindStatusBadge({ status }: { status: string }) {
  const tone = status === 'signed' || status === 'submitted' ? 'bg-success/10 text-success' : status === 'in_progress' ? 'bg-warning/10 text-warning' : 'bg-muted text-muted-foreground';
  return <span data-testid="fact-find-status" className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${tone}`}>{STATUS_LABEL[status] ?? status}</span>;
}

/** One applicant's status, personal link controls and (in full mode) their consent, signature and answers. */
export function FactFindApplicantPanel({ applicant, purpose, compact = false, disabled = false }: { applicant: FactFindApplicantRow; purpose?: string | null; compact?: boolean; disabled?: boolean }) {
  const [link, setLink] = useState(''); const [busy, setBusy] = useState(false);
  const consents = Array.isArray(applicant.fact_find_consents) ? applicant.fact_find_consents : applicant.fact_find_consents ? [applicant.fact_find_consents as never] : [];
  const status = applicantStatus({ ...applicant, consented: consents.length > 0 });
  const documents = applicantDocuments(applicant, purpose);
  const mint = async (replace: boolean) => {
    if (replace && !window.confirm(`Create a new link for ${applicant.name}? Any link you sent them before will stop working.`)) return;
    setBusy(true);
    try {
      const result = await factFindCall({ action: 'link', applicant_id: applicant.id, replace });
      const url = `${window.location.origin}/fact-find/${result.token}`; setLink(url);
      try { await navigator.clipboard.writeText(url); toast.success(replace ? 'New link copied. Old links no longer work.' : 'Link copied'); }
      catch { toast.success('Link ready — copy it below'); }
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return <article className={compact ? 'space-y-3' : 'border-b border-border pb-6 space-y-4'}>
    <div className="flex justify-between gap-3 items-center flex-wrap">
      <div className="min-w-0"><p className="text-xs text-muted-foreground">{applicant.display_order === 0 ? 'Primary applicant' : 'Co-applicant'}</p><div className="flex items-center gap-2 flex-wrap"><h2 className={compact ? 'text-sm font-semibold' : 'text-lg font-semibold'}>{applicant.name}</h2><FactFindStatusBadge status={status} />{status === 'in_progress' && <span className="text-xs text-muted-foreground">Up to: {STEP_TITLES[applicant.current_step] ?? ''}</span>}</div></div>
      <div className="flex gap-2 flex-wrap">
        <Button variant="outline" size={compact ? 'sm' : 'default'} disabled={busy || disabled} onClick={() => void mint(false)}><Link2 className="w-4 h-4 mr-2"/>Copy personal link</Button>
        <Button variant="ghost" size={compact ? 'sm' : 'default'} disabled={busy || disabled} title="Cancel old links and create a new one" onClick={() => void mint(true)}><RefreshCw className="w-4 h-4 mr-2"/>New link</Button>
      </div>
    </div>
    {link && <div className="flex gap-2"><Input readOnly aria-label={`Personal link for ${applicant.name}`} value={link} onFocus={e => e.target.select()}/><Button variant="outline" size="icon" title="Copy link" onClick={() => void navigator.clipboard.writeText(link).then(() => toast.success('Link copied'))}><Copy className="w-4 h-4"/></Button><Button variant="outline" size="icon" title="Open link" onClick={() => window.open(link, '_blank', 'noopener,noreferrer')}><ExternalLink className="w-4 h-4"/></Button></div>}
    {applicant.signed_at && <div className="space-y-2 text-sm bg-success/5 border-l-2 border-success p-4" data-testid="signature-evidence"><p className="font-medium flex gap-2 items-center"><PenLine className="w-4 h-4 text-success"/>Signed — answers locked</p><dl className="grid grid-cols-[110px_minmax(0,1fr)] gap-2"><dt className="text-muted-foreground">Signed name</dt><dd className="break-words">{applicant.signature_name}</dd><dt className="text-muted-foreground">Date and time</dt><dd>{new Date(applicant.signed_at).toLocaleString('en-AU')}</dd><dt className="text-muted-foreground">Declaration</dt><dd>Accepted{!compact && applicant.declaration_text ? ` — “${applicant.declaration_text}”` : ''}</dd>{!compact && <><dt className="text-muted-foreground">IP address</dt><dd>{applicant.signature_ip || 'Not available'}</dd></>}</dl></div>}
    <dl className="grid grid-cols-[110px_minmax(0,1fr)] gap-x-2 gap-y-1.5 text-sm" data-testid="document-status">
      <dt className="text-muted-foreground">Documents</dt><dd>{documents ? <><span className={documents.complete === documents.total ? 'font-medium text-success' : 'font-medium'}>{documents.complete} of {documents.total} complete</span>{purpose ? <span className="text-muted-foreground"> · {purposeLabel(purpose)}</span> : null}</> : <span className="text-muted-foreground">{applicant.signed_at ? 'Not started' : 'Starts after signing'}</span>}</dd>
      <dt className="text-muted-foreground">ID received</dt><dd className={documents?.idReceived ? 'font-medium text-success' : ''}>{documents?.idReceived ? 'Yes' : 'No'}</dd>
      {documents && documents.missing.length > 0 && <><dt className="text-muted-foreground">Missing</dt><dd className="break-words">{documents.missing.join(', ')}</dd></>}
    </dl>
    {!compact && (consents.length ? consents.map(consent => <div key={consent.accepted_at} className="space-y-2 text-sm bg-success/5 border-l-2 border-success p-4"><p className="font-medium flex gap-2 items-center"><ShieldCheck className="w-4 h-4 text-success"/>Privacy & credit consent recorded</p><dl className="grid grid-cols-[110px_minmax(0,1fr)] gap-2"><dt className="text-muted-foreground">Signed name</dt><dd className="break-words">{consent.typed_name}</dd><dt className="text-muted-foreground">Accepted</dt><dd>{new Date(consent.accepted_at).toLocaleString('en-AU')}</dd><dt className="text-muted-foreground">IP address</dt><dd>{consent.ip || 'Not available'}</dd><dt className="text-muted-foreground">Version</dt><dd>{consent.privacy_version}</dd></dl><details><summary className="cursor-pointer py-2">Accepted wording & device</summary><p className="whitespace-pre-wrap leading-6">{consent.privacy_text}</p><p className="text-xs text-muted-foreground break-words mt-3">{consent.user_agent}</p></details></div>) : <p className="text-sm text-muted-foreground">Consent not yet recorded. Each applicant must accept using their own name.</p>)}
    {!compact && status !== 'not_started' && <details open={status === 'signed'}><summary className="cursor-pointer py-2 text-sm font-medium">{status === 'signed' ? 'Signed answers' : 'Answers so far (not yet signed)'}</summary><div className="max-w-xl pt-2"><FactFindSummary answers={applicant.answers ?? {}} /></div></details>}
  </article>;
}
