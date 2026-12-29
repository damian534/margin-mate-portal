import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Copy, Download, ExternalLink, Link2, Mail, MessageSquare, PenLine, RefreshCw, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { factFindCall } from '@/lib/factFindApi';
import { STATUS_LABEL, STEP_TITLES, applicantStatus, combinedTotals, dealProgress, type FactFindAnswers } from '../../../supabase/functions/_shared/factFindAnswers';
import { FACT_FIND_CHANGED, supersededId } from '../../../supabase/functions/_shared/factFindDocuments';
import { applicantDocuments, applicantUploads, consentsOf, linkState, type FactFindApplicantRow, type FactFindRow } from '@/lib/factFindBroker';
import { WaitingOn } from './FactFindWaitingOn';
import { FactFindSummary, money } from './FactFindSummary';
import { PartnerFlag } from './FactFindJoint';
import { toast } from 'sonner';

/** Keeps broker fact-find status current without a manual refresh: reloads on returning to the tab and every 20 seconds while it is showing. */
export function useFactFindAutoRefresh(load: () => void | Promise<void>, enabled = true) {
  const latest = useRef(load); latest.current = load;
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => { if (document.visibilityState === 'visible') void latest.current(); };
    const every = window.setInterval(refresh, 20_000);
    window.addEventListener('focus', refresh); document.addEventListener('visibilitychange', refresh); window.addEventListener(FACT_FIND_CHANGED, refresh);
    return () => { window.clearInterval(every); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); window.removeEventListener(FACT_FIND_CHANGED, refresh); };
  }, [enabled]);
}
export { FACT_FIND_SELECT, applicantDocuments, type FactFindApplicantRow, type FactFindRow } from '@/lib/factFindBroker';
/** Overall status for the deal: completed only when every applicant has personally submitted their fact find. */
export function factFindOverview(find: FactFindRow) {
  return dealProgress(find.fact_find_applicants.map(applicant => ({ ...applicant, consented: consentsOf(applicant).length > 0 })));
}
/** Combined assets and debts across applicants; each lists only what the others have not. */
export function CombinedPosition({ find }: { find: FactFindRow }) {
  if (find.fact_find_applicants.length < 2) return null;
  const totals = combinedTotals(find.fact_find_applicants.map(applicant => applicant.answers ?? {}));
  return <p className="text-sm text-muted-foreground" data-testid="combined-position">Combined position across {find.fact_find_applicants.length} applicants: assets {money(totals.assets)} · debts {money(totals.liabilities)} · net <span className="font-medium text-foreground">{money(totals.net)}</span></p>;
}
/** Broker form to add a co-applicant to a fact find and copy their personal link. */
export function AddCoApplicant({ findId, disabled, dense = false, onAdded }: { findId: string; disabled?: boolean; /** Smaller button for the compact list. */ dense?: boolean; onAdded: () => void | Promise<void> }) {
  const [open, setOpen] = useState(false); const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [phone, setPhone] = useState(''); const [busy, setBusy] = useState(false); const [link, setLink] = useState('');
  const add = async () => {
    setBusy(true);
    try {
      const result = await factFindCall({ action: 'add_applicant', fact_find_id: findId, name, email, phone });
      const url = `${window.location.origin}/fact-find/${result.token}`; setLink(url); setName(''); setEmail(''); setPhone(''); setOpen(false);
      try { await navigator.clipboard.writeText(url); toast.success('Co-applicant added — their link is copied'); } catch { toast.success('Co-applicant added — copy their link below'); }
      await onAdded();
    } catch (e) { toast.error((e as Error).message === 'Please check your answers.' ? 'Enter their full name, a valid email and mobile.' : (e as Error).message); } finally { setBusy(false); }
  };
  return <div className={dense ? (open || link ? 'basis-full space-y-2' : 'contents') : 'space-y-3'}>
    {!open && <Button variant={dense ? 'ghost' : 'outline'} size="sm" className={dense ? 'h-9 sm:h-7 gap-1 px-2 text-xs' : 'h-11 sm:h-9 gap-2'} disabled={disabled} onClick={() => setOpen(true)}><UserPlus className="h-3.5 w-3.5" />Add co-applicant</Button>}
    {open && <div className="grid sm:grid-cols-3 gap-2 max-w-2xl"><Input aria-label="Co-applicant full name" placeholder="Full name" maxLength={200} value={name} onChange={e => setName(e.target.value)} /><Input aria-label="Co-applicant email" type="email" placeholder="Email" maxLength={254} value={email} onChange={e => setEmail(e.target.value)} /><Input aria-label="Co-applicant mobile" type="tel" placeholder="Mobile" maxLength={30} value={phone} onChange={e => setPhone(e.target.value)} /><div className="flex gap-2 sm:col-span-3"><Button size="sm" disabled={busy || name.trim().length < 2 || !email.trim() || phone.replace(/\D/g, '').length < 8} onClick={() => void add()}>Add and copy their link</Button><Button size="sm" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button></div></div>}
    {link && <div className="flex gap-2 max-w-2xl"><Input readOnly aria-label="New co-applicant personal link" value={link} onFocus={e => e.target.select()} /><Button variant="outline" size="icon" title="Copy link" onClick={() => void navigator.clipboard.writeText(link).then(() => toast.success('Link copied'))}><Copy className="w-4 h-4" /></Button></div>}
  </div>;
}
/** One-line summary for lists: documents and ID across every applicant on the fact find. */
export function factFindDocumentsLine(find: FactFindRow) {
  const all = find.fact_find_applicants.map(a => applicantDocuments(a, find.doc_purpose)).filter(Boolean) as NonNullable<ReturnType<typeof applicantDocuments>>[];
  const waiting = find.fact_find_applicants.length - all.length;
  if (!all.length) return find.fact_find_applicants.some(a => a.signed_at) ? 'Documents not requested yet' : '';
  const total = all.reduce((n, p) => n + p.total, 0); const complete = all.reduce((n, p) => n + p.complete, 0);
  return `Documents ${complete} of ${total}${waiting ? ` (${waiting} applicant${waiting > 1 ? 's' : ''} yet to start)` : ''} · ID ${!waiting && all.every(p => p.idReceived) ? 'received' : 'not received'}`;
}

export function FactFindStatusBadge({ status }: { status: string }) {
  const tone = status === 'signed' || status === 'submitted' ? 'bg-success/10 text-success' : status === 'in_progress' || status === 'awaiting_review' ? 'bg-warning/10 text-warning' : 'bg-muted text-muted-foreground';
  return <span data-testid="fact-find-status" className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${tone}`}>{STATUS_LABEL[status] ?? status}</span>;
}

/** Emails the applicant their personal link. The address is resolved on the server from the deal or the co-applicant's saved email. */
export async function sendInvitation(applicant: FactFindApplicantRow, onChanged?: () => void | Promise<void>) {
  if (!window.confirm(`Email ${applicant.name} their personal fact-find link? It goes to the email saved ${applicant.display_order === 0 ? 'on the deal' : 'for this co-applicant'}.`)) return;
  try { const result = await factFindCall({ action: 'invite', applicant_id: applicant.id }); toast.success(`Invitation sent to ${result.sent_to}`); await onChanged?.(); }
  catch (e) { toast.error((e as Error).message); }
}
/** Creates a personal link and copies it; `replace` cancels every earlier link first. Returns the link, or null if nothing was made. */
export async function mintLink(applicant: FactFindApplicantRow, replace: boolean) {
  if (replace && !window.confirm(`Create a new link for ${applicant.name}? Any link you sent them before will stop working.`)) return null;
  try {
    const result = await factFindCall({ action: 'link', applicant_id: applicant.id, replace });
    const url = `${window.location.origin}/fact-find/${result.token}`;
    try { await navigator.clipboard.writeText(url); toast.success(replace ? 'New link copied. Old links no longer work.' : 'Link copied'); }
    catch { toast.success('Link ready — copy it below'); }
    return url;
  } catch (e) { toast.error((e as Error).message); return null; }
}
/** One applicant's status, personal link controls and (in full mode) their consent, signature and answers. */
export function FactFindApplicantPanel({ applicant, purpose, enteredByName, onChanged, compact = false, disabled: off = false, readOnly = false, documents }: { applicant: FactFindApplicantRow; purpose?: string | null; enteredByName?: string; onChanged?: () => void | Promise<void>; compact?: boolean; disabled?: boolean; /** Sample records: nothing can be sent, issued or reviewed. */ readOnly?: boolean; /** The broker's document view; without it only what is outstanding is named. */ documents?: ReactNode }) {
  const disabled = off || readOnly;
  const [link, setLink] = useState(''); const [sms, setSms] = useState(''); const [busy, setBusy] = useState(false);
  const consents = consentsOf(applicant); const entered = !!applicant.entered_by_applicant_id && !!applicant.partner_entered_at;
  const status = applicantStatus({ ...applicant, consented: consents.length > 0 });
  const oldId = supersededId(applicant.doc_id_type, applicantUploads(applicant));
  const invite = async () => { setBusy(true); await sendInvitation(applicant, onChanged); setBusy(false); };
  const copySms = async () => {
    setBusy(true);
    try {
      const result = await factFindCall({ action: 'link', applicant_id: applicant.id });
      const url = `${window.location.origin}/fact-find/${result.token}`;
      const text = `Hi ${applicant.name.trim().split(' ')[0]}, it’s ${result.business || 'your broker'}. Here’s your personal link to complete your fact find and upload your ID and documents: ${url} Your progress saves automatically.`;
      setSms(text);
      try { await navigator.clipboard.writeText(text); toast.success('SMS text copied'); } catch { toast.success('SMS text ready — copy it below'); }
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const downloadPack = async () => {
    setBusy(true);
    try { const result = await factFindCall({ action: 'pack', applicant_id: applicant.id }); const a = document.createElement('a'); a.href = result.url; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!window.confirm(`Remove ${applicant.name} from this fact find? Their link will stop working.`)) return;
    setBusy(true);
    try { await factFindCall({ action: 'remove_applicant', applicant_id: applicant.id }); toast.success('Co-applicant removed'); await onChanged?.(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const mint = async (replace: boolean) => { setBusy(true); const url = await mintLink(applicant, replace); if (url) { setLink(url); await onChanged?.(); } setBusy(false); };
  return <article data-testid="applicant-row" className={compact ? 'space-y-3 border-t border-border pt-3 first:border-t-0 first:pt-0' : 'ff-card p-5 space-y-4'}>
    <div className="flex justify-between gap-3 items-center flex-wrap">
      <div className="min-w-0"><p className="text-xs text-muted-foreground">{applicant.display_order === 0 ? 'Primary applicant' : 'Co-applicant'}</p><div className="flex items-center gap-2 flex-wrap"><h2 className={compact ? 'text-sm font-semibold' : 'text-lg font-semibold'}>{applicant.name}</h2><FactFindStatusBadge status={status} />{applicant.signed_at && <span className="text-xs text-muted-foreground">{new Date(applicant.signed_at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })}</span>}{(status === 'in_progress' || (status === 'awaiting_review' && consents.length > 0)) && <span className="text-xs text-muted-foreground">Up to: {STEP_TITLES[applicant.current_step] ?? ''}</span>}</div></div>
      <div className="flex gap-2 flex-wrap">
        <Button size={compact ? 'sm' : 'default'} className={compact ? undefined : 'h-11 sm:h-10'} disabled={busy || disabled} onClick={() => void invite()}><Mail className="w-4 h-4 mr-2"/>{applicant.invited_at ? 'Send invitation again' : 'Send invitation'}</Button>
        <Button variant="outline" size={compact ? 'sm' : 'default'} className={compact ? undefined : 'h-11 sm:h-10'} disabled={busy || disabled} onClick={() => void copySms()}><MessageSquare className="w-4 h-4 mr-2"/>Copy SMS text</Button>
        <Button variant="outline" size={compact ? 'sm' : 'default'} className={compact ? undefined : 'h-11 sm:h-10'} disabled={busy || disabled} onClick={() => void mint(false)}><Link2 className="w-4 h-4 mr-2"/>Copy personal link</Button>
        {/* A real link, so it opens in a new tab like any other. Links are never stored, so without one on screen it goes through a broker-only page that issues one and lands on the client's page. */}
        {!disabled && <Button asChild variant="outline" size={compact ? 'sm' : 'default'} className={compact ? undefined : 'h-11 sm:h-10'}><a data-testid="open-client-view" href={link || `/fact-find/open/${applicant.id}`} target="_blank" rel="noopener" title="See exactly what this client sees"><ExternalLink className="w-4 h-4 mr-2"/>Open client view</a></Button>}
        <Button variant="ghost" size={compact ? 'sm' : 'default'} className={compact ? undefined : 'h-11 sm:h-10'} disabled={busy || disabled} title="Cancel old links and create a new one" onClick={() => void mint(true)}><RefreshCw className="w-4 h-4 mr-2"/>New link</Button>
        {applicant.display_order > 0 && !applicant.signed_at && onChanged && <Button variant="ghost" size={compact ? 'sm' : 'default'} className={compact ? undefined : 'h-11 sm:h-10'} disabled={busy || disabled} title="Remove this co-applicant (only before they start)" aria-label={`Remove ${applicant.name}`} onClick={() => void remove()}><Trash2 className="w-4 h-4"/></Button>}
      </div>
    </div>
    {link && <div className="flex gap-2"><Input readOnly aria-label={`Personal link for ${applicant.name}`} value={link} onFocus={e => e.target.select()}/><Button variant="outline" size="icon" title="Copy link" onClick={() => void navigator.clipboard.writeText(link).then(() => toast.success('Link copied'))}><Copy className="w-4 h-4"/></Button><Button variant="outline" size="icon" title="Open link" onClick={() => window.open(link, '_blank', 'noopener,noreferrer')}><ExternalLink className="w-4 h-4"/></Button></div>}
    {sms && <div className="flex gap-2"><textarea readOnly aria-label={`SMS text for ${applicant.name}`} rows={3} className="flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm" value={sms} onFocus={e => e.target.select()} /><Button variant="outline" size="icon" title="Copy SMS text" onClick={() => void navigator.clipboard.writeText(sms).then(() => toast.success('SMS text copied'))}><Copy className="w-4 h-4"/></Button></div>}
    <p className="text-xs text-muted-foreground" data-testid="invitation-status">{applicant.invited_at ? `Invitation emailed ${new Date(applicant.invited_at).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })} to ${applicant.invited_to}` : 'No invitation emailed yet.'}</p>
    {applicant.signed_at && <Button variant="outline" size="sm" className="h-11 sm:h-9 gap-2" disabled={busy || readOnly} onClick={() => void downloadPack()}><Download className="w-4 h-4"/>Download answers (PDF)</Button>}
    {applicant.signed_at && !applicant.signature_name && <div className="space-y-2 text-sm bg-success/5 border-l-2 border-success p-4" data-testid="submission-evidence"><p className="font-medium flex gap-2 items-center"><PenLine className="w-4 h-4 text-success"/>Fact find completed — answers locked</p><dl className="grid grid-cols-[110px_minmax(0,1fr)] gap-2"><dt className="text-muted-foreground">Submitted</dt><dd>{new Date(applicant.signed_at).toLocaleString('en-AU')}</dd><dt className="text-muted-foreground">Signature</dt><dd>None — the fact find is submitted without a signature. Consent is recorded below.</dd>{!compact && <><dt className="text-muted-foreground">IP address</dt><dd>{applicant.signature_ip || 'Not available'}</dd></>}</dl></div>}
    {applicant.signed_at && applicant.signature_name && <div className="space-y-2 text-sm bg-success/5 border-l-2 border-success p-4" data-testid="signature-evidence"><p className="font-medium flex gap-2 items-center"><PenLine className="w-4 h-4 text-success"/>Signed — answers locked</p><dl className="grid grid-cols-[110px_minmax(0,1fr)] gap-2"><dt className="text-muted-foreground">Signed name</dt><dd className="break-words">{applicant.signature_name}</dd><dt className="text-muted-foreground">Date and time</dt><dd>{new Date(applicant.signed_at).toLocaleString('en-AU')}</dd><dt className="text-muted-foreground">Declaration</dt><dd>Accepted{!compact && applicant.declaration_text ? ` — “${applicant.declaration_text}”` : ''}</dd>{!compact && <><dt className="text-muted-foreground">IP address</dt><dd>{applicant.signature_ip || 'Not available'}</dd></>}</dl></div>}
    {entered && (applicant.signed_at ? <p className="text-xs text-muted-foreground">Details were first entered by {enteredByName ?? 'their partner'}, then personally reviewed and {applicant.signature_name ? 'signed' : 'submitted'} by {applicant.name}.</p> : <div className="space-y-1"><PartnerFlag by={enteredByName} /><p className="text-xs text-muted-foreground">{consents.length ? `${applicant.name} has opened their link and is reviewing.` : `${applicant.name} hasn’t opened their link yet. Not completed — only they can submit it.`}</p></div>)}
    <p className="text-xs text-muted-foreground" data-testid="link-state">Personal link: {linkState(applicant.fact_find_links).label}</p>
    <div data-testid="document-status" className="space-y-2">
      {documents ?? <WaitingOn applicant={applicant} purpose={purpose} />}
      {oldId && <p className="text-xs text-muted-foreground" data-testid="superseded-id">Superseded ID: {oldId.label} — {oldId.files} file{oldId.files === 1 ? '' : 's'} kept, not counted</p>}
    </div>
    {!compact && (consents.length ? consents.map(consent => <div key={consent.accepted_at} className="space-y-2 text-sm bg-success/5 border-l-2 border-success p-4"><p className="font-medium flex gap-2 items-center"><ShieldCheck className="w-4 h-4 text-success"/>Consent recorded</p><dl className="grid grid-cols-[110px_minmax(0,1fr)] gap-2"><dt className="text-muted-foreground">Name typed</dt><dd className="break-words">{consent.typed_name}</dd><dt className="text-muted-foreground">Accepted</dt><dd>{new Date(consent.accepted_at).toLocaleString('en-AU')}</dd><dt className="text-muted-foreground">IP address</dt><dd>{consent.ip || 'Not available'}</dd><dt className="text-muted-foreground">Version</dt><dd>{consent.privacy_version}</dd></dl><details><summary className="cursor-pointer py-2">Accepted wording & device</summary><p className="whitespace-pre-wrap leading-6">{consent.privacy_text}</p><p className="text-xs text-muted-foreground break-words mt-3">{consent.user_agent}</p></details></div>) : <p className="text-sm text-muted-foreground">Consent not yet recorded. Each applicant must accept using their own name.</p>)}
    {!compact && status !== 'not_started' && <details open={status === 'signed'}><summary className="cursor-pointer py-2 text-sm font-medium">{status === 'signed' ? (applicant.signature_name ? 'Signed answers' : 'Submitted answers') : status === 'awaiting_review' ? 'Answers entered by partner (not yet reviewed by them)' : 'Answers so far (not yet submitted)'}</summary><div className="max-w-xl pt-2"><FactFindSummary answers={applicant.answers ?? {}} flag={entered && !applicant.signed_at ? <PartnerFlag by={enteredByName} /> : undefined} /></div></details>}
  </article>;
}
