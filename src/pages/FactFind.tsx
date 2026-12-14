import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ChevronRight, ClipboardCheck, Columns3, Copy, ExternalLink, Link2, List, Mail, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { AppHeader } from '@/components/AppHeader';
import { AppSideNav } from '@/components/AppSideNav';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FACT_FIND_SELECT, JOURNEY_LABEL, applyStageMove, awaitingReview, journeyStage, type JourneyStage, auditTrail, dealFactFindState, awaitingDocuments, consentsOf, daysSince, applicantRequested, factFindPercent, findName, lastActivity, linkState, type FactFindApplicantRow, type FactFindRow } from '@/lib/factFindBroker';
import { STATUS_LABEL, applicantStatus } from '../../supabase/functions/_shared/factFindAnswers';
import { purposeLabel } from '../../supabase/functions/_shared/factFindDocuments';
import { AddCoApplicant, CombinedPosition, FactFindApplicantPanel, FactFindStatusBadge, factFindOverview, mintLink, sendInvitation, useFactFindAutoRefresh } from '@/components/standalone-fact-find/FactFindApplicantPanel';
import { Pipeline } from '@/components/standalone-fact-find/FactFindLook';
import { WaitingOn } from '@/components/standalone-fact-find/FactFindWaitingOn';
import { NewFactFindDialog, type FactFindDealOption } from '@/components/standalone-fact-find/NewFactFindDialog';
import { FactFindStateBadge } from '@/components/standalone-fact-find/DealFactFindBadge';
import { DeleteFactFindDialog, FactFindKanban, StageChip, StagePanel, StageSelect, deleteFactFind, saveStage } from '@/components/standalone-fact-find/FactFindStage';
import { RequestPanel, saveRequest, type RequestResult } from '@/components/standalone-fact-find/FactFindRequest';
import { applyRequest, requestToast, requestedLabels, type Selections } from '@/lib/factFindRequest';
import { ConnectEmailComposer } from '@/components/ConnectEmailComposer';
import type { ConnectEmailKind } from '../../supabase/functions/_shared/connectEmail';
import { sampleFactFinds } from '@/lib/factFindSamples';
import { toast } from 'sonner';

const FILTERS = [['all', 'Total live'], ['not_started', 'Not started'], ['in_progress', 'In progress'], ['signed', 'Signed'], ['awaiting_documents', 'Awaiting documents']] as const;
type Filter = typeof FILTERS[number][0];
const shortDate = (iso?: string | null) => iso ? new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const ordered = (find: FactFindRow) => [...find.fact_find_applicants].sort((a, b) => a.display_order - b.display_order);
/** Which summary count a fact find falls under; "awaiting review" by a co-applicant is still in progress. */
const bucket = (find: FactFindRow) => { const status = factFindOverview(find).status; return status === 'signed' ? 'signed' : status === 'not_started' ? 'not_started' : 'in_progress'; };
const matches = (find: FactFindRow, filter: Filter) => filter === 'all' || (filter === 'awaiting_documents' ? awaitingDocuments(find) : bucket(find) === filter);
const BROKER_STAGES = ['Created', 'Link sent', 'Consent', 'Answers', 'Signed', 'Documents', 'Complete'] as const;
/** How far the whole fact find has got, for the pipeline pills. */
function brokerStage(find: FactFindRow) {
  const people = find.fact_find_applicants;
  // Signed with nothing requested yet: the broker's review comes before the documents step.
  if (people.length && people.every(a => a.signed_at)) return awaitingReview(find) ? 4 : awaitingDocuments(find) ? 5 : 6;
  if (people.some(a => consentsOf(a).length)) return 3;
  return people.some(applicantRequested) ? 2 : 1;
}

/** One applicant on a compact ledger row: role, status, link state, documents and the link/invitation actions. */
function ApplicantLine({ applicant, purpose, solo, disabled, onChanged, children }: { applicant: FactFindApplicantRow; purpose?: string | null; /** The only applicant, so their name and status already show on the row. */ solo: boolean; disabled: boolean; onChanged: () => Promise<void>; /** Extra action shown beside the link buttons. */ children?: ReactNode }) {
  const [busy, setBusy] = useState(false); const [link, setLink] = useState('');
  const status = applicantStatus({ ...applicant, consented: consentsOf(applicant).length > 0 }); const state = linkState(applicant.fact_find_links);
  const act = async (work: () => Promise<unknown>) => { setBusy(true); try { await work(); } finally { setBusy(false); } };
  const mint = (replace: boolean) => act(async () => { const url = await mintLink(applicant, replace); if (url) { setLink(url); await onChanged(); } });
  const action = 'h-9 sm:h-7 gap-1 px-2 text-xs';
  return <div className="space-y-1.5" data-testid="applicant-line">
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
      {!solo && <><span className="font-semibold break-words min-w-0">{applicant.name}</span><span className="text-muted-foreground">{applicant.display_order === 0 ? 'Primary' : 'Co-applicant'}</span><FactFindStatusBadge status={status} />{applicant.signed_at && <span className="text-muted-foreground">{shortDate(applicant.signed_at)}</span>}</>}
      <span data-testid="row-link-state" data-state={state.state} className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${state.state === 'active' ? 'bg-card border-border text-foreground' : state.state === 'none' ? 'bg-muted border-border text-muted-foreground' : 'bg-destructive/10 border-destructive/30 text-destructive'}`}><Link2 className="w-3 h-3" aria-hidden />Link: {state.label}{state.state === 'active' ? (applicant.invited_at ? ' · sent' : ' · not sent') : ''}</span>
      <WaitingOn applicant={applicant} purpose={purpose} limit={3} dense />
    </div>
    <div className="flex flex-wrap items-center gap-1.5">
      <Button variant="outline" size="sm" className={action} disabled={busy || disabled} onClick={() => void mint(false)}><Copy className="w-3 h-3" />Copy link</Button>
      <Button variant="outline" size="sm" className={action} disabled={busy || disabled} onClick={() => void mint(true)}><RefreshCw className="w-3 h-3" />New link</Button>
      <Button variant="outline" size="sm" className={action} disabled={busy || disabled} onClick={() => void act(() => sendInvitation(applicant, onChanged))}><Mail className="w-3 h-3" />{applicant.invited_at ? 'Send invitation again' : 'Send invitation'}</Button>
      {children}
    </div>
    {link && <Input readOnly className="h-9 text-xs" aria-label={`Personal link for ${applicant.name}`} value={link} onFocus={e => e.target.select()} />}
  </div>;
}

export default function FactFind() {
  const { effectiveBrokerId, isPreviewMode } = useAuth(); const queryClient = useQueryClient(); const navigate = useNavigate(); const [params, setParams] = useSearchParams();
  const [items, setItems] = useState<FactFindRow[]>([]); const [leads, setLeads] = useState<FactFindDealOption[]>([]); const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState(''); const [filter, setFilter] = useState<Filter>('all'); const [busy, setBusy] = useState(false); const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState<FactFindRow | null>(null); const [removing, setRemoving] = useState(false);
  const [emailing, setEmailing] = useState<ConnectEmailKind | null>(null);
  const selected = params.get('id') ?? undefined;
  // The view is part of the address and remembered for next time; the list stays the default.
  const view: 'list' | 'kanban' = (params.get('view') ?? (typeof localStorage !== 'undefined' ? localStorage.getItem('ff-view') : null)) === 'kanban' ? 'kanban' : 'list';
  const setView = (next: 'list' | 'kanban') => { try { localStorage.setItem('ff-view', next); } catch { /* private browsing */ } setParams(prev => { const copy = new URLSearchParams(prev); copy.set('view', next); return copy; }); };
  const open = (id?: string) => { const next = new URLSearchParams(params); if (id) next.set('id', id); else next.delete('id'); setParams(next); window.scrollTo({ top: 0 }); };
  const load = async (quiet = false) => {
    // Sample mode shows made-up fact finds that live only on this screen: moves and deletions are never saved.
    if (isPreviewMode) { setItems(prev => prev.length ? prev : sampleFactFinds()); setLoading(false); return; }
    if (!effectiveBrokerId) { setLoading(false); return; }
    const [finds, clients] = await Promise.all([supabase.from('fact_finds').select(FACT_FIND_SELECT).order('created_at', { ascending: false }), supabase.from('leads').select('id,first_name,last_name,email,opportunity_name').order('first_name')]);
    // A failed background refresh keeps what is on screen rather than emptying the list.
    if (finds.error || clients.error) { if (!quiet) toast.error('Could not load Fact Finds. Please try again.'); setLoading(false); if (quiet) return; }
    setItems((finds.data ?? []) as unknown as FactFindRow[]); setLeads(clients.data ?? []);
    setLoading(false);
  };
  useEffect(() => { void load(); }, [effectiveBrokerId, isPreviewMode]); // eslint-disable-line react-hooks/exhaustive-deps
  useFactFindAutoRefresh(() => load(true), !!effectiveBrokerId && !isPreviewMode);
  const run = async (action: () => Promise<void>) => { setBusy(true); try { await action(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } };
  const counts = useMemo(() => Object.fromEntries(FILTERS.map(([key]) => [key, items.filter(item => matches(item, key)).length])) as Record<Filter, number>, [items]);
  const text = query.trim().toLowerCase();
  const visible = items.filter(item => matches(item, filter) && (!text || findName(item).toLowerCase().includes(text) || item.fact_find_applicants.some(a => a.name.toLowerCase().includes(text))));
  const current = items.find(item => item.id === selected);
  const reload = () => load();
  const refreshDeals = () => void queryClient.invalidateQueries({ queryKey: ['deal-fact-find-states'] });
  /** One stage-move path for the selector, the detail buttons and the board: shows the move at once, saves it, and puts it back if the save fails. */
  const moveStage = async (find: FactFindRow, to: JourneyStage) => {
    if (journeyStage(find) === to) return;
    const name = findName(find); const before = items;
    setItems(list => list.map(item => item.id === find.id ? applyStageMove(item, to, isPreviewMode ? 'Sample Broker' : 'you') : item));
    if (isPreviewMode) { toast.success(`${name} moved to ${JOURNEY_LABEL[to]}`, { description: 'Sample mode — nothing was saved.' }); return; }
    try { const saved = await saveStage(find, to); toast.success(`${name} moved to ${JOURNEY_LABEL[to]}`, saved.dealMoved ? { description: 'The deal also moved to Pending Documents on the Onboarding board.' } : undefined); refreshDeals(); await load(true); }
    catch (e) { setItems(before); toast.error((e as Error).message); await load(true); }
  };
  /** Confirms a document request. Sample mode applies it on this screen only; otherwise the database function saves it, moves the stage and the deal, and records it. Nothing is sent. */
  const requestDocuments = async (find: FactFindRow, selections: Selections): Promise<RequestResult | null> => {
    if (isPreviewMode) {
      const applied = applyRequest(find, selections, 'Sample Broker');
      if (applied.changed) setItems(list => list.map(item => item.id === find.id ? applied.find : item));
      toast.success(applied.changed ? requestToast(find, applied) : 'Nothing changed — this is the same request', { description: 'Sample mode — nothing was saved or sent.' });
      return { changed: applied.changed, first: applied.first, stageMoved: applied.stageMoved, dealMoved: false };
    }
    try {
      const saved = await saveRequest(find, selections);
      toast.success(saved.changed ? requestToast(find, saved) : 'Nothing changed — this is the same request', saved.dealMoved ? { description: 'The deal also moved to Pending Documents on the Onboarding board.' } : undefined);
      refreshDeals(); await load(true); return saved;
    } catch (e) { toast.error((e as Error).message); await load(true); return null; }
  };
  const confirmDelete = async (find: FactFindRow) => {
    const name = findName(find); const done = () => { setItems(list => list.filter(item => item.id !== find.id)); setDeleting(null); if (selected === find.id) open(); };
    if (isPreviewMode) { done(); toast.success(`Fact find for ${name} deleted`, { description: 'Sample mode — nothing was saved.' }); return; }
    setRemoving(true);
    try {
      const result = await deleteFactFind(find); done(); refreshDeals();
      toast.success(`Fact find for ${name} deleted`, { description: `The client and deal were kept.${result?.files_left ? ' Some stored files could not be cleared and are no longer reachable.' : ''}` });
      await load(true);
    } catch (e) { toast.error(`${(e as Error).message || 'Could not delete this fact find.'} Nothing was deleted.`); }
    finally { setRemoving(false); }
  };
  const withFactFind = useMemo(() => new Set(items.map(item => item.deal_id)), [items]);

  return <div className="min-h-screen bg-background"><AppHeader/><div className="flex"><div className="hidden lg:block"><AppSideNav/></div><main className="ff-paper min-w-0 flex-1 min-h-screen px-4 py-6 md:p-8">
    {selected ? <div className="max-w-4xl space-y-6" data-testid="fact-find-detail">
      <Button variant="ghost" className="h-11 gap-2 -ml-3" onClick={() => open()}><ArrowLeft className="w-4 h-4" />All fact finds</Button>
      {!current ? <p className="text-muted-foreground">{loading ? 'Loading…' : 'This fact find could not be found.'}</p> : <>
        <header className="space-y-4">
          <p className="ff-eyebrow">Fact find</p>
          <div className="flex flex-wrap items-center gap-3"><h1 className="text-3xl leading-tight break-words min-w-0">{findName(current)}</h1><FactFindStatusBadge status={factFindOverview(current).status} /><FactFindStateBadge state={dealFactFindState(current)} className="!text-xs !px-2" />{factFindOverview(current).label && <span className="text-sm text-muted-foreground" data-testid="applicants-signed">{factFindOverview(current).label}</span>}</div>
          <p className="text-sm text-muted-foreground">{[purposeLabel(current.doc_purpose), `${factFindPercent(current)}% complete`, daysSince(lastActivity(current)), `Created ${shortDate(current.created_at)}`].filter(Boolean).join(' · ')}</p>
          <Button variant="outline" className="h-11 sm:h-10 gap-2" data-testid="email-client" onClick={() => setEmailing('general')}><Mail className="w-4 h-4" />Send email</Button>
          <Pipeline stages={BROKER_STAGES} current={brokerStage(current)} label="Fact find progress" />
        </header>
        <StagePanel find={current} onMove={(find, to) => void moveStage(find, to)} disabled={busy} />
        <RequestPanel find={current} onConfirm={requestDocuments} onEmail={() => setEmailing('document_request')} disabled={busy} />
        <CombinedPosition find={current} />
        {ordered(current).map(applicant => <FactFindApplicantPanel key={applicant.id} applicant={applicant} purpose={current.doc_purpose} enteredByName={current.fact_find_applicants.find(other => other.id === applicant.entered_by_applicant_id)?.name} onChanged={reload} disabled={busy} readOnly={isPreviewMode} />)}
        <AddCoApplicant findId={current.id} disabled={busy || isPreviewMode} onAdded={reload} />
        <section className="ff-card p-5 space-y-3" aria-label="Audit trail" data-testid="audit-trail">
          <h2 className="text-lg font-semibold">Audit trail</h2>
          <ol>{auditTrail(current).map((event, i) => <li key={`${event.at}-${i}`} data-kind={event.kind} className="flex flex-col sm:flex-row sm:gap-4 border-b border-border last:border-b-0 py-2.5 text-sm"><time className="text-muted-foreground tabular-nums sm:w-44 shrink-0" dateTime={event.at}>{new Date(event.at).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })}</time><span className="break-words min-w-0">{event.text}</span></li>)}</ol>
          <p className="text-xs text-muted-foreground">Read from the saved records. Files a client removed and invitations sent before 11 Dec 2026 (other than the latest) are not listed.</p>
        </section>
        {(() => { const primary = ordered(current)[0]; const others = ordered(current).slice(1).some(applicant => requestedLabels(applicant, current.doc_purpose).length > 0);
          return <ConnectEmailComposer open={!!emailing} onOpenChange={next => { if (!next) setEmailing(null); }} kind={emailing ?? 'general'} clientName={findName(current)} target={{ factFindId: current.id }}
            items={primary ? requestedLabels(primary, current.doc_purpose) : []}
            note={emailing === 'document_request' && others ? `This email lists ${primary?.name ?? 'the main applicant'}’s documents and carries their link. Co-applicants upload through their own link.` : undefined}
            sample={isPreviewMode ? { clientEmail: primary?.email || 'sample.client@example.com', firstName: (primary?.name ?? '').split(' ')[0], brokerName: 'Sample Broker', linkAvailable: linkState(primary?.fact_find_links).state === 'active' } : null}
            onSent={() => void load(true)} />; })()}
        <section className="ff-card p-5 space-y-3" aria-label="Delete fact find">
          <h2 className="text-lg font-semibold">Delete this fact find</h2>
          <p className="text-sm text-muted-foreground">Removes the fact find and its document checklist items for good. The client and deal record are kept.</p>
          <Button variant="outline" className="h-11 sm:h-10 gap-2 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive" data-testid="delete-fact-find" disabled={busy || removing} onClick={() => setDeleting(current)}><Trash2 className="w-4 h-4" />Delete fact find</Button>
        </section>
      </>}
    </div> : <div className="space-y-6 max-w-5xl">
      <header className="flex justify-between items-start flex-wrap gap-4"><div className="space-y-2"><p className="ff-eyebrow">Broker</p><h1 className="text-3xl flex gap-3 items-center"><ClipboardCheck className="w-7 h-7 text-primary"/>Fact Finds</h1><p className="text-sm text-muted-foreground">Every live fact find: status, documents, what you’re waiting on and each client’s personal link.</p></div><div className="flex gap-2 flex-wrap"><Button className="h-11" disabled={isPreviewMode} onClick={() => setCreating(true)}><Plus className="w-4 h-4 mr-2"/>New fact find</Button><Button variant="outline" className="h-11" onClick={() => navigate('/fact-find/preview')}><ExternalLink className="w-4 h-4 mr-2"/>Client preview</Button><Button variant="ghost" size="icon" className="h-11 w-11" title="Refresh fact finds" aria-label="Refresh fact finds" onClick={() => void load()}><RefreshCw className="w-4 h-4"/></Button></div></header>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2" role="group" aria-label="Filter by status">{FILTERS.map(([key, label]) => <button key={key} type="button" aria-pressed={filter === key} data-testid={`count-${key}`} onClick={() => setFilter(key)} className={`ff-card min-h-[72px] p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${filter === key ? '!border-foreground shadow-[inset_0_-3px_0_hsl(var(--primary))]' : 'hover:bg-muted'} ${key === 'all' ? 'col-span-2 sm:col-span-1' : ''}`}><span className="ff-head block text-2xl font-bold tabular-nums">{counts[key]}</span><span className="block text-xs text-muted-foreground">{label}</span></button>)}</div>
      {isPreviewMode && <p className="ff-card px-3 py-2 text-xs text-muted-foreground" data-testid="sample-banner">Sample mode — these are made-up fact finds. Moving a stage or deleting here changes this screen only; nothing is saved or sent.</p>}
      <div className="flex justify-end"><div role="group" aria-label="View" className="inline-flex rounded-lg border border-border bg-card p-0.5">{([['list', 'List', List], ['kanban', 'Kanban', Columns3]] as const).map(([key, label, Icon]) => <button key={key} type="button" aria-pressed={view === key} data-testid={`view-${key}`} onClick={() => setView(key)} className={`inline-flex h-10 sm:h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${view === key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}><Icon className="w-3.5 h-3.5" aria-hidden />{label}</button>)}</div></div>
      <div className="relative"><Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden /><Input className="h-11 pl-9" aria-label="Search by client name" placeholder="Search by client name…" value={query} onChange={e => setQuery(e.target.value)} /></div>
      {view === 'kanban' ? (loading ? <p className="text-muted-foreground">Loading…</p> : <>
        {!visible.length && <p className="text-sm text-muted-foreground" data-testid="no-fact-finds">{items.length ? 'No fact finds match this search or filter.' : 'No fact finds yet. Press New fact find to create the first one.'}</p>}
        <FactFindKanban finds={visible} onOpen={open} onMove={(find, to) => void moveStage(find, to)} onDelete={setDeleting} disabled={busy} />
      </>) : <section className="ff-card divide-y divide-border" aria-label="Fact finds">
        {loading ? <p className="p-5 text-muted-foreground">Loading…</p> : !visible.length ? <p className="p-5 text-muted-foreground" data-testid="no-fact-finds">{items.length ? 'No fact finds match this search or filter.' : 'No fact finds yet. Press New fact find to create the first one.'}</p>
          : visible.map(item => { const overview = factFindOverview(item); const pct = factFindPercent(item); const people = ordered(item); const signedAt = overview.status === 'signed' ? people.map(a => a.signed_at ?? '').sort().at(-1) : null;
            return <article key={item.id} data-testid="fact-find-row" className="px-3 py-2.5 sm:px-4 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <h2 className="text-sm font-semibold break-words min-w-0"><button type="button" className="inline-flex items-center min-h-9 sm:min-h-0 text-left hover:underline underline-offset-4" onClick={() => open(item.id)}>{findName(item)}</button></h2>
                  <FactFindStatusBadge status={overview.status} /><StageChip stage={journeyStage(item)} />{signedAt && <span className="text-xs text-muted-foreground">Signed {shortDate(signedAt)}</span>}{overview.label && <span className="text-xs text-muted-foreground">{overview.label}</span>}
                  <span className="text-xs text-muted-foreground" data-testid="row-meta">{[purposeLabel(item.doc_purpose), `${pct}% complete`, daysSince(lastActivity(item)), `Created ${shortDate(item.created_at)}`].filter(Boolean).join(' · ')}</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <StageSelect find={item} onMove={(find, to) => void moveStage(find, to)} disabled={busy} className="h-9 sm:h-7 w-[11.5rem] text-xs" />
                  <Button variant="outline" size="sm" className="h-9 sm:h-7 shrink-0 gap-0.5 px-2 text-xs" onClick={() => open(item.id)}>Open<ChevronRight className="w-3.5 h-3.5" /></Button>
                  <Button variant="ghost" size="icon" className="h-9 w-9 sm:h-7 sm:w-7 shrink-0 text-muted-foreground hover:text-destructive" disabled={busy} aria-label={`Delete fact find for ${findName(item)}`} title="Delete fact find" onClick={() => setDeleting(item)}><Trash2 className="w-3.5 h-3.5" /></Button>
                </div>
              </div>
              <div className="h-1 rounded-full bg-muted overflow-hidden" role="progressbar" aria-label={`${findName(item)} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><div className="h-full bg-primary transition-all" style={{ width: `${pct}%` }} /></div>
              {people.map((applicant, i) => <ApplicantLine key={applicant.id} applicant={applicant} purpose={item.doc_purpose} solo={people.length === 1} disabled={busy || isPreviewMode} onChanged={reload}>{i === people.length - 1 && <AddCoApplicant findId={item.id} dense disabled={busy || isPreviewMode} onAdded={reload} />}</ApplicantLine>)}
            </article>; })}
      </section>}
      <NewFactFindDialog open={creating} onOpenChange={setCreating} deals={leads} withFactFind={withFactFind} onChanged={reload} onOpenFind={open} />
    </div>}
    <DeleteFactFindDialog find={deleting} busy={removing} onCancel={() => setDeleting(null)} onConfirm={find => void confirmDelete(find)} />
  </main></div></div>;
}
