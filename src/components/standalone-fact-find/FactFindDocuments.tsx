import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Check, ExternalLink, FileText, Loader2, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { factFindCall, type FactFindAnswers, type FactFindTeamMember } from '@/lib/factFindApi';
import { TeamStatus } from './FactFindJoint';
import { BANKSTATEMENTS_BUTTON, ID_TYPES, MAX_FILES_PER_ITEM, PURPOSES, bankStatementsHref, isBankStatementItem, isManualMode, awaitingRequest, checklistFor, documentProgress, groupedChecklist, itemComplete, itemState, purposeLabel, supersededId, type DocItem, type DocState, type DocUpload } from '../../../supabase/functions/_shared/factFindDocuments';
import { brokerSummary, statusFromState } from '@/lib/brokerDocuments';
import { ClientAttention, ClientPill, ClientProgress, ClientReason, ClientSection, type ClientStatus } from '@/components/documents/ClientDocuments';
import { Tick } from '@/components/documents/DocumentCard';
import { useUploadCheck } from '@/components/documents/UploadCheck';
import { sampleUpload } from '@/lib/sampleUploads';
import { sampleDocuments } from '@/lib/factFindSamples';
import { sampleDemoRequest } from '@/lib/factFindRequest';
import { dealItemId } from '../../../supabase/functions/_shared/personDocuments';
import { extractFirstUrl, linkify } from '@/lib/extractUrl';
import { Heading } from './FactFindSteps';
import { Pipeline } from './FactFindLook';
const JOURNEY = ['Consent', 'About you', 'Address', 'Income', 'Dependants', 'Position', 'Review'] as const;
import { FactFindSummary } from './FactFindSummary';

export const EMPTY_DOCS: DocState = { purpose: null, id_type: null, uploads: [] };
const MAX_FILE_BYTES = 20 * 1024 * 1024; // same limit as the client portal
/** An older upload link, from the deal's own list, that names this person. It opens this same page on their documents only. */
export type Door = { portalToken: string; applicant: string; name?: string | null };
type Props = { demo: boolean; token?: string; door?: Door; answers: FactFindAnswers; /** Null while the fact find is not submitted yet: the broker asked for documents early. */ signed: { name: string | null; at: string } | null; /** Returns to the unfinished fact find. */ onBack?: () => void; business: string; initial: DocState; team: FactFindTeamMember[]; onPartnerLink?: () => Promise<string>; onDemoChange: (docs: DocState) => void; onRestartDemo: () => void };

/**
 * What a client sees once their fact find is submitted: a confirmation that it is complete and with the broker.
 * Documents are not part of the fact find — nothing is asked for here until the broker sends a manual request, which can be before completion;
 * only then does this page list the requested items. Records completed before that change keep their own checklist.
 */
export function FactFindDocuments({ demo, token, door, answers, signed, onBack, business, initial, team, onPartnerLink, onDemoChange, onRestartDemo }: Props) {
  const [partnerLink, setPartnerLink] = useState('');
  const [docs, setDocs] = useState<DocState>(initial);
  // A purpose question and an ID step belong only to the earlier automatic checklist; the broker-request flow goes straight to the list.
  const [view, setView] = useState<'purpose' | 'id' | 'list'>(demo || door || !signed || isManualMode(initial.mode) ? 'list' : !initial.purpose ? 'purpose' : !initial.id_type ? 'id' : 'list');
  const [busy, setBusy] = useState(''); const [error, setError] = useState(''); const [errorAt, setErrorAt] = useState('');
  const latest = useRef(docs); const check = useUploadCheck();
  // The test preview has no client or brokerage behind it, so it shows the signed-in broker's own BankStatements link, if any.
  const [demoBankLink, setDemoBankLink] = useState<string | null>(null);
  useEffect(() => {
    if (!demo) return; let live = true;
    void (async () => { const { data: auth } = await supabase.auth.getUser(); if (!auth.user) return; const { data } = await supabase.from('profiles').select('bankstatements_url').eq('user_id', auth.user.id).maybeSingle(); if (live) setDemoBankLink(bankStatementsHref((data as { bankstatements_url?: string | null } | null)?.bankstatements_url)); })().catch(() => undefined);
    return () => { live = false; };
  }, [demo]);
  const bankLink = demo ? demoBankLink : bankStatementsHref(docs.bank_link);
  const apply = (next: DocState) => { latest.current = next; setDocs(next); if (demo) onDemoChange(next); };
  const run = async (key: string, work: () => Promise<void>) => { setBusy(key); setError(''); try { await work(); } catch (e) { setError((e as Error).message); setErrorAt(key); } finally { setBusy(''); } };

  // The broker may take something off the list, or check it, while this page is open: read it again quietly, never over an upload.
  const working = useRef(false); working.current = !!busy;
  useEffect(() => {
    if (demo) return; let live = true;
    const refresh = async () => {
      if (document.visibilityState !== 'visible' || working.current) return; const before = latest.current;
      const next = (await factFindCall(door ? { action: 'portal_load', portal_token: door.portalToken, applicant: door.applicant } : { action: 'load', token }).catch(() => null))?.documents as DocState | null | undefined;
      if (live && next && !working.current && latest.current === before && JSON.stringify(next) !== JSON.stringify(before)) { latest.current = next; setDocs(next); }
    };
    const every = window.setInterval(() => void refresh(), 30_000); const back = () => void refresh();
    window.addEventListener('focus', back); document.addEventListener('visibilitychange', back);
    return () => { live = false; window.clearInterval(every); window.removeEventListener('focus', back); document.removeEventListener('visibilitychange', back); };
  }, [demo, token, door?.portalToken, door?.applicant]); // eslint-disable-line react-hooks/exhaustive-deps

  const link = door && { portal_token: door.portalToken, applicant: door.applicant };
  /** The client sent statements through the secure link, so there is nothing to upload here. */
  const done = (item: DocItem) => run(item.key, async () => {
    if (demo) apply({ ...latest.current, uploads: [...latest.current.uploads.filter(u => u.item !== item.key), { item: item.key, status: 'uploaded', files: [{ id: item.key, file_name: 'Sent through the secure link', test: true }] }] });
    else apply((await factFindCall(door ? { action: 'portal_done', ...link, item: item.key } : { action: 'doc_done', token, item: item.key })).documents);
  });
  const setup = (patch: { purpose?: string; id_type?: string }, next: 'id' | 'list') => run('setup', async () => {
    if (demo) apply({ ...latest.current, ...patch });
    else apply((await factFindCall(door ? { action: 'portal_setup', ...link, id_type: patch.id_type } : { action: 'doc_setup', token, ...patch })).documents);
    setView(next); window.scrollTo({ top: 0 });
  });
  const upload = (item: DocItem, files: File[]) => run(item.key, async () => {
    const fits = (file: File) => { if (file.size > MAX_FILE_BYTES) throw new Error(`“${file.name}” is too large. Each file can be up to 20MB.`); };
    for (const picked of files) {
      fits(picked); const ready = await check.review(picked, item); if (!ready) continue; const { file, checks } = ready; fits(file);
      const current = latest.current.uploads.find(u => u.item === item.key);
      if (item.multiple && (current?.files.length ?? 0) >= MAX_FILES_PER_ITEM) throw new Error(`You can add up to ${MAX_FILES_PER_ITEM} files here. Remove one first.`);
      if (demo) {
        const added = { id: crypto.randomUUID(), file_name: file.name, uploaded_at: new Date().toISOString(), test: true };
        const rest = latest.current.uploads.filter(u => u.item !== item.key);
        apply({ ...latest.current, uploads: [...rest, { item: item.key, status: 'uploaded', files: item.multiple ? [...(current?.files ?? []), added] : [added] }] });
      } else {
        const form = new FormData(); if (door) { form.append('portal_token', door.portalToken); form.append('applicant', door.applicant); } else form.append('token', token!); form.append('item', item.key); form.append('file', file); if (checks) form.append('checks', JSON.stringify(checks));
        // An upload that gets no answer is stopped after 3 minutes, so the buttons never stay locked.
        const stop = new AbortController(); const limit = setTimeout(() => stop.abort(), 180_000);
        let res: Response;
        try { res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/fact-find`, { method: 'POST', body: form, signal: stop.signal }); }
        catch { throw new Error(stop.signal.aborted ? `“${file.name}” took too long to upload. Please check your connection and try again.` : `We couldn’t upload “${file.name}”. Please check your connection and try again.`); }
        finally { clearTimeout(limit); }
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.documents) throw new Error(data?.error ?? 'Upload failed. Please try again.');
        apply(data.documents);
      }
    }
  });
  const remove = (item: DocItem, fileId: string) => run(item.key, async () => {
    if (demo) apply({ ...latest.current, uploads: latest.current.uploads.map(u => u.item === item.key ? { ...u, files: u.files.filter(f => f.id !== fileId) } : u).filter(u => u.files.length) });
    else apply((await factFindCall({ action: 'doc_remove', token, file_id: fileId })).documents);
  });

  // The test preview always follows the broker-request flow, as every new fact find does: nothing is asked for until a (sample) broker request.
  const mode = demo ? 'manual' : docs.mode;
  // One list: what the fact find asked for and what the deal asked for, whichever email or link brought them here.
  const waived = Object.fromEntries((docs.waived ?? []).map(key => [key, true]));
  // Something the broker no longer needs simply isn't on the list: no message, no gap in the count.
  const items = [...(docs.items ?? checklistFor({ purpose: docs.purpose, idType: docs.id_type, answers, mode, request: docs.request, uploads: docs.uploads }) ?? []), ...(docs.deal_items ?? [])].filter(item => !(item.key in waived));
  // Completed under the broker-request flow with nothing requested yet: the client is told it is complete, and nothing is asked for.
  const review = awaitingRequest({ mode, request: docs.request }) && !docs.deal_items?.length;
  const idItems = items.filter(i => i.group === 'id' && !i.placeholder); const chooseId = items.some(i => i.placeholder);
  // This applicant's own list, counted the way their broker sees it: uploaded and checked apart, waived items left out.
  const measure = (list: DocItem[]) => brokerSummary(list.filter(i => !i.optional).map(i => statusFromState(itemState(i.key, docs.uploads, { waived }))));
  const counts = measure(items); const sentBack = (item: DocItem) => docs.uploads.some(u => u.item === item.key && u.status === 'rejected');
  /** Checked by the broker, or not needed: nothing more for the client to do. */
  const settled = (item: DocItem) => docs.uploads.some(u => u.item === item.key && u.status === 'approved') || item.key in waived;
  const again = items.filter(i => !i.placeholder && sentBack(i));
  // One thing at a time: only the next document has the solid button, in the order the page lists them.
  const order = [...again, ...groupedChecklist(items.filter(i => !i.placeholder && !sentBack(i))).flatMap(group => group.items)]; const next = order.find(i => !i.optional && !(i.key in waived) && !itemComplete(i.key, docs.uploads))?.key;
  const name = door?.name ?? team.find(person => person.self)?.name;
  const progress = documentProgress(items, docs.uploads, waived); const oldId = supersededId(docs.id_type, docs.uploads);
  const oldIdNote = oldId && <p className="text-sm text-muted-foreground" data-testid="superseded-id-note">Your earlier {oldId.label.toLowerCase()} photo{oldId.files === 1 ? ' is' : 's are'} kept on file but no longer count{oldId.files === 1 ? 's' : ''} as your ID.</p>;
  const card = (item: DocItem) => <ItemCard key={item.key} item={item} next={item.key === next} business={business} bankLink={isBankStatementItem(item) ? bankLink ?? (dealItemId(item.key) ? bankStatementsHref(extractFirstUrl(item.hint)) : null) : null} upload={docs.uploads.find(u => u.item === item.key)} done={itemComplete(item.key, docs.uploads)} waived={item.key in waived} busy={busy === item.key} disabled={!!busy} error={errorAt === item.key ? error : ''} onUpload={files => void upload(item, files)} onRemove={door || dealItemId(item.key) ? undefined : id => void remove(item, id)} onDone={dealItemId(item.key) && /bankstatements/i.test(`${item.name} ${item.hint}`) ? () => void done(item) : undefined} />;
  const option = 'w-full min-h-16 px-5 rounded-xl border border-border bg-card text-left text-base font-medium transition-colors hover:bg-muted disabled:opacity-60 flex items-center justify-between gap-3';

  // Once there is a list, it comes first and the confirmation of the finished fact find waits below it.
  const listing = view === 'list' && !review;
  const aside = <>
      {signed && <div className="flex items-start gap-3 rounded-xl bg-success/5 border border-success/20 p-4 text-sm" data-testid="signed-confirmation">
        <span className="bg-success/10 text-success p-1.5 rounded-full shrink-0"><Check className="w-4 h-4" /></span>
        <div className="min-w-0"><p className="font-medium">{team.length > 1 ? 'Your part is complete' : 'Fact find completed'} and sent to {business}.</p><p className="text-muted-foreground break-words">{signed.name ? `Signed by ${signed.name}` : 'Submitted'} · {new Date(signed.at).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })} · answers locked</p></div>
      </div>}
      {signed && <TeamStatus team={team} />}
      {onPartnerLink && <div className="space-y-2"><Button variant="outline" className="h-12" onClick={() => void onPartnerLink().then(async url => { setPartnerLink(url); try { await navigator.clipboard.writeText(url); } catch { /* shown below to copy by hand */ } }).catch(e => { setError((e as Error).message); setErrorAt(''); })}>Copy your co-applicant’s link</Button>{partnerLink && <p className="text-xs text-muted-foreground break-all" data-testid="partner-link">{partnerLink}{demo && <> · <a className="underline" href="/fact-find/preview-partner">Open their test link</a></>}</p>}</div>}
  </>;

  return <main className="ff-paper min-h-dvh font-[Poppins,sans-serif] pb-16">
    {check.dialog}
    <section className="docs-calm max-w-xl mx-auto px-5 pt-6 space-y-7">
      {!signed && !door && <div className="rounded-xl border border-border bg-card p-4 space-y-3 text-sm" data-testid="documents-before-submit"><p className="font-medium">{business} has asked for some documents.</p><p className="text-muted-foreground">You can add them now. Your fact find isn’t finished yet — you can go back to it any time, and everything you’ve entered is saved.</p>{onBack && <Button className="h-12 w-full text-base" data-testid="back-to-fact-find" onClick={onBack}>Continue your fact find</Button>}</div>}
      {signed && !listing && <Pipeline stages={JOURNEY} current={JOURNEY.length} label="Your progress" />}
      {!listing && aside}
      {demo && <p className="text-xs text-warning border-l-2 border-warning pl-3">Test preview · uploads are simulated. No file leaves this device and nothing is saved to a client.</p>}

      {view === 'purpose' && <>
        <Heading eyebrow="Documents · last part" title="What are you looking to do?" hint="This only helps us ask for the right documents." />
        <div className="space-y-3" role="radiogroup" aria-label="What are you looking to do?">{PURPOSES.map(([key, label]) => <button key={key} type="button" role="radio" aria-checked={docs.purpose === key} disabled={!!busy} className={`${option} ${docs.purpose === key ? 'border-primary bg-primary/5' : ''}`} onClick={() => void setup({ purpose: key }, docs.id_type ? 'list' : 'id')}>{label}{docs.purpose === key && <Check className="w-5 h-5 text-primary" />}</button>)}</div>
      </>}

      {view === 'id' && <>
        <Heading eyebrow="Documents · your ID" title="Your photo ID." hint="Choose driver licence or passport. Clear phone photos are fine." />
        <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="Photo ID type">{ID_TYPES.map(([key, label]) => <button key={key} type="button" role="radio" aria-checked={docs.id_type === key} disabled={!!busy} className={`min-h-14 px-4 rounded-xl border text-base font-medium transition-colors ${docs.id_type === key ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted'}`} onClick={() => void setup({ id_type: key }, 'id')}>{label}</button>)}</div>
        {oldIdNote}
        {idItems.length > 0 && <div className="space-y-3">{idItems.map(card)}</div>}
        {docs.id_type && <Button className="w-full h-14 text-base" disabled={!!busy} onClick={() => { setView('list'); window.scrollTo({ top: 0 }); }}>{progress.idReceived ? 'Continue' : 'Continue — I’ll add this later'}</Button>}
      </>}

      {view === 'list' && <>
        {demo && !door && <div className="rounded-xl border border-dashed border-warning/60 bg-card p-4 space-y-3" data-testid="demo-request-switch" data-state={review ? 'before' : 'after'}>
          <p className="ff-eyebrow !text-warning">Test preview · broker’s side</p>
          <p className="text-sm text-muted-foreground">{review ? 'This is what a client sees after submitting, before you request documents. Nothing is asked for.' : 'Sample — after a broker request. The client sees only the items the broker chose (made-up selection), plus anything already added.'}</p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Test preview state">
            <Button type="button" variant={review ? 'default' : 'outline'} className="h-11" aria-pressed={review} data-testid="demo-before-request" disabled={!!busy} onClick={() => apply({ ...latest.current, mode: 'manual', request: null })}>Before request</Button>
            <Button type="button" variant={review ? 'outline' : 'default'} className="h-11" aria-pressed={!review} data-testid="demo-after-request" disabled={!!busy} onClick={() => apply({ ...latest.current, mode: 'manual', request: sampleDemoRequest(answers) })}>Sample: after broker request</Button>
            <Button type="button" variant="outline" className="h-11" data-testid="demo-sent-back" disabled={!!busy} onClick={() => apply(sampleDocuments(team.some(person => person.self && !person.primary) ? 'riley' : 'jordan'))}>Sample: some sent back</Button>
          </div>
          {!review && <div className="flex flex-wrap gap-2 border-t border-border pt-3" role="group" aria-label="Try the upload check with a made-up file"><p className="w-full text-sm text-muted-foreground">Try the upload check with a made-up file:</p>
            {(['blurry', 'clear', 'old_payslip', 'new_payslip'] as const).map(kind => { const pay = kind.endsWith('payslip'); const item = items.find(i => (pay ? i.key === 'payslip_recent' : i.key !== 'payslip_recent') && !i.placeholder && !settled(i)); return item && <Button key={kind} type="button" variant="outline" className="h-11" data-testid={`demo-${kind}`} disabled={!!busy} onClick={() => void sampleUpload(kind).then(file => upload(item, [file]))}>{{ blurry: 'Blurry photo', clear: 'Clear photo', old_payslip: 'Old payslip', new_payslip: 'This month’s payslip' }[kind]}</Button>; })}</div>}
        </div>}
        {review ? <><Heading eyebrow="All done" title="Thank you — your fact find is complete." hint={`${business} will review your answers and be in touch about the next steps.`} /><p className="rounded-xl border border-border bg-card p-4 text-sm font-medium" data-testid="documents-after-review">Nothing else is needed from you right now. If we need any documents, we’ll send you a separate request.</p></>
          : <ClientProgress name={name} docs={counts} business={business}>{!isManualMode(mode) && !door && !!signed && <p className="text-sm text-muted-foreground">{purposeLabel(docs.purpose)} · <button type="button" className="underline underline-offset-4 min-h-11" onClick={() => setView('purpose')}>Change</button></p>}</ClientProgress>}
        {!review && <ClientAttention count={again.length}>{again.map(card)}</ClientAttention>}
        {!review && chooseId && <div className="docs-card rounded-xl border border-border bg-card p-5 space-y-3" data-testid="choose-photo-id"><h3 className="text-base font-semibold">Photo ID</h3><p className="text-sm text-muted-foreground leading-6">Your broker has asked for photo ID. Choose driver licence or passport to add it.</p><Button type="button" variant="outline" className="w-full h-12 text-base" disabled={!!busy} onClick={() => { setView('id'); window.scrollTo({ top: 0 }); }}>Choose your photo ID</Button></div>}
        {(['outstanding', 'approved'] as const).map(section => { const own = groupedChecklist(items.filter(i => !i.placeholder && !sentBack(i) && settled(i) === (section === 'approved'))); return own.length > 0 && <ClientSection key={section} section={section}>{own.map(group => <div key={group.title} className="space-y-2" data-testid="doc-group" data-group={group.title}>
            <p className="text-[13px] font-semibold text-muted-foreground">{group.title === 'Identity' ? 'Your ID' : group.title}</p>
            {group.title === 'Identity' && group.items.some(i => i.group === 'id') && <><button type="button" className="text-sm underline underline-offset-4 min-h-11 text-left" onClick={() => setView('id')}>Use {docs.id_type === 'passport' ? 'driver licence' : 'passport'} instead</button>{oldIdNote}</>}
            {group.items.map(card)}
          </div>)}</ClientSection>; })}
        {listing && aside}
      </>}

      {error && !items.some(item => item.key === errorAt) && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {demo && !door && <Button variant="outline" onClick={onRestartDemo}>Start the test again</Button>}
      {!door && <details><summary className="cursor-pointer min-h-11 flex items-center text-sm text-primary underline underline-offset-4">View your answers</summary><div className="pt-4"><FactFindSummary answers={answers} /></div></details>}
    </section>
  </main>;
}

export function ItemCard({ next = true, item, upload, done, waived, busy, disabled, error, business, bankLink, onUpload, onRemove, onDone }: { /** The one document to do now, which gets the solid button. */ next?: boolean; item: DocItem; /** The brokerage's name, for the instructions. */ business: string; /** Set on bank-statement items when the brokerage has a BankStatements link: that link becomes the main action and uploading the fallback. */ bankLink?: string | null; upload?: DocUpload; done: boolean; waived?: boolean; busy: boolean; disabled: boolean; error: string; onUpload: (files: File[]) => void; /** Absent where a file, once sent, stays with the broker. */ onRemove?: (fileId: string) => void; /** “I’ve completed this via the link”, for statements sent through a secure site. */ onDone?: () => void }) {
  const input = useRef<HTMLInputElement>(null); const files = upload?.files ?? []; const locked = upload?.status === 'approved';
  // The upload control stays in view once it has been used, so files already added are never hidden.
  const [showUpload, setShowUpload] = useState(false); const uploadOpen = !bankLink || showUpload || files.length > 0;
  const flagged = upload?.status === 'rejected'; const arrived = !!upload?.external && !files.length && !flagged;
  const status: ClientStatus = waived && !done ? 'waived' : flagged ? 'again' : done ? locked ? 'checked' : 'uploaded' : item.optional ? 'optional' : 'todo';
  return <div className="docs-card rounded-xl border border-border bg-card p-4 space-y-3" data-testid={`doc-item-${item.key}`} data-complete={done} data-attention={flagged}>
    <div className="space-y-1.5"><div className="flex items-start justify-between gap-3"><h3 className="min-w-0 text-base font-semibold leading-6 break-words">{item.name}</h3>{status === 'checked' && <Tick label="Checked" />}</div><ClientPill status={status} /><p className={locked ? 'sr-only' : 'text-sm leading-5 text-muted-foreground whitespace-pre-wrap break-words empty:hidden'}>{linkify(item.hint)}</p></div>
    {waived && !done && <p className="text-sm text-muted-foreground" data-testid="doc-waived">Not needed — your broker has waived this one.</p>}
    {flagged && <ClientReason testId="doc-flagged" reason={upload.rejection_reason} />}
    {files.length > 0 && <ul className="space-y-2">{files.map(file => <li key={file.id} className="flex items-center gap-2 rounded-lg bg-card border border-border pl-3 pr-1 min-h-11 text-sm"><FileText className="w-4 h-4 text-muted-foreground shrink-0" /><span className="truncate flex-1">{file.file_name}</span>{file.test && <span className="text-[11px] rounded-full bg-warning/10 text-warning px-2 py-0.5 shrink-0">Test upload</span>}{!locked && onRemove && <Button type="button" variant="ghost" size="icon" className="h-11 w-11 shrink-0 text-muted-foreground" disabled={disabled} aria-label={`Remove ${file.file_name}`} onClick={() => onRemove(file.id)}><Trash2 className="w-4 h-4" /></Button>}</li>)}</ul>}
    <input ref={input} type="file" multiple={item.multiple} className="hidden" aria-label={`Upload ${item.name}`} onChange={e => { const list = Array.from(e.target.files ?? []); e.target.value = ''; if (list.length) onUpload(list); }} />
    {/* A problem with this document is shown on its own card, next to the button it relates to. */}
    {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
    {arrived && <p className="text-sm text-success" data-testid="bank-received">Received — your statements arrived through BankStatements.</p>}
    {bankLink && !locked && !arrived && <div className="space-y-3" data-testid="bank-link">
      <Button asChild variant={next ? 'default' : 'outline'} className="w-full min-h-12 h-auto py-3 text-base gap-2 whitespace-normal text-center"><a href={bankLink} target="_blank" rel="noopener noreferrer"><ExternalLink className="w-4 h-4 shrink-0" />{BANKSTATEMENTS_BUTTON}</a></Button>
      <p className="text-sm text-muted-foreground leading-6">Use this secure link so we get the right statements first time. You’ll sign in to your bank on BankStatements’ secure site and pick the accounts — your statements come straight to {business}. Once you’ve sent them, we’ll mark this received when they arrive.</p>
      {!uploadOpen && <button type="button" className="min-h-11 text-sm text-muted-foreground underline underline-offset-4" disabled={disabled} onClick={() => setShowUpload(true)}>or upload a PDF instead</button>}
    </div>}
    {locked ? <p className="text-sm text-success">Accepted by your broker.</p>
      : uploadOpen && !arrived && <>{bankLink && <p className="text-xs text-muted-foreground">Or upload a PDF instead:</p>}<Button type="button" variant={next && !bankLink ? 'default' : 'outline'} className="w-full h-12 text-base gap-2" disabled={disabled} onClick={() => input.current?.click()}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}{busy ? 'Working…' : !files.length ? 'Upload' : item.multiple ? 'Add another file' : 'Replace'}</Button></>}
    {onDone && !locked && !done && <Button type="button" variant="secondary" className="w-full h-12 text-base gap-2" disabled={disabled} onClick={onDone}><Check className="w-4 h-4" />I’ve completed this via the link</Button>}
  </div>;
}
