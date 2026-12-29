import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Mail, Trash2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { AppHeader } from '@/components/AppHeader';
import { AppSideNav } from '@/components/AppSideNav';
import { Button } from '@/components/ui/button';
import { FACT_FIND_SELECT, JOURNEY_LABEL, applyStageMove, awaitingReview, journeyStage, type JourneyStage, auditTrail, dealFactFindState, awaitingDocuments, consentsOf, daysSince, applicantRequested, findName, lastActivity, linkState, type FactFindApplicantRow, type FactFindRow } from '@/lib/factFindBroker';
import { purposeLabel } from '../../supabase/functions/_shared/factFindDocuments';
import { AddCoApplicant, CombinedPosition, FactFindApplicantPanel, FactFindStatusBadge, factFindOverview, useFactFindAutoRefresh } from '@/components/standalone-fact-find/FactFindApplicantPanel';
import { BrokerDocuments } from '@/components/standalone-fact-find/BrokerDocuments';
import { SplitProgress, useRequestedDealDocs } from '@/components/DealProgress';
import { dealDocuments } from '@/lib/dealProgress';
import { Pipeline } from '@/components/standalone-fact-find/FactFindLook';
import { FactFindStateBadge } from '@/components/standalone-fact-find/DealFactFindBadge';
import { StagePanel, saveStage } from '@/components/standalone-fact-find/FactFindStage';
import { useDeleteChoice } from '@/components/standalone-fact-find/DeleteChoice';
import { CloseFileButton, ReopenFileButton, useCloseFile } from '@/components/CloseFile';
import { CloseOffButton, useCloseOff } from '@/components/CloseOff';
import { activeLinkCount, applyEntry, closeOffAllowed, entryText, lastClose, prettyStage, reopenStage, withLinksRevoked, type CloseEntry, type CloseLead, type CloseTarget } from '@/lib/closeFile';
import { getDealDashboard, getStatusDashboard, stageDashboard } from '@/lib/crmDashboardGroups';
import { useLeadStatuses } from '@/hooks/useLeadStatuses';
import { useWipStatuses } from '@/hooks/useWipStatuses';
import { sampleOnboardingDealId, sampleOnboardingLeads } from '@/lib/leadSamples';
import { RequestPanel, saveRequest, type RequestResult } from '@/components/standalone-fact-find/FactFindRequest';
import { NextStepsPanel } from '@/components/standalone-fact-find/FactFindNextSteps';
import { CloseOffSchedulePanel } from '@/components/standalone-fact-find/FactFindCloseOffSchedule';
import { factFindCall } from '@/lib/factFindApi';
import type { NextStepKey } from '@/lib/factFindNextSteps';
import { applyRequest, requestToast, requestedLabels, type Selections } from '@/lib/factFindRequest';
import { ConnectEmailComposer } from '@/components/ConnectEmailComposer';
import type { ConnectEmailKind } from '../../supabase/functions/_shared/connectEmail';
import { sampleFactFinds } from '@/lib/factFindSamples';
import { toast } from 'sonner';

const shortDate = (iso?: string | null) => iso ? new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const ordered = (find: FactFindRow) => [...find.fact_find_applicants].sort((a, b) => a.display_order - b.display_order);
const BROKER_STAGES = ['Created', 'Link sent', 'Consent', 'Answers', 'Completed', 'Documents', 'Complete'] as const;
/** How far the whole fact find has got, for the pipeline pills. */
function brokerStage(find: FactFindRow) {
  const people = find.fact_find_applicants;
  // Completed with nothing requested yet: the broker's review comes before the documents step.
  if (people.length && people.every(a => a.signed_at)) return awaitingReview(find) ? 4 : awaitingDocuments(find) ? 5 : 6;
  if (people.some(a => consentsOf(a).length)) return 3;
  return people.some(applicantRequested) ? 2 : 1;
}

/**
 * A fact find's own page: answers, stage, document request, client emails, audit trail and delete. The list of fact
 * finds now lives on the Onboarding board, so this address without a fact find goes there.
 */
export default function FactFind() {
  const { effectiveBrokerId, isPreviewMode, user } = useAuth(); const queryClient = useQueryClient(); const navigate = useNavigate(); const [params] = useSearchParams();
  const [items, setItems] = useState<FactFindRow[]>([]);
  const [busy] = useState(false); const [loading, setLoading] = useState(true);
  const [emailing, setEmailing] = useState<ConnectEmailKind | null>(null); const [requestSignal, setRequestSignal] = useState(0);
  const selected = params.get('id') ?? undefined;
  const board = `/admin?tab=onboarding${isPreviewMode ? '&preview=true' : ''}`; const toBoard = () => navigate(board);
  const load = async (quiet = false) => {
    // Sample mode shows made-up fact finds that live only on this screen: moves and deletions are never saved.
    if (isPreviewMode) { setItems(prev => prev.length ? prev : sampleFactFinds().map(find => { const deal = sampleOnboardingLeads().find(lead => lead.id === sampleOnboardingDealId(find.id)); return { ...find, leads: { ...find.leads!, status: deal?.status ?? 'in_progress', wip_status: deal?.wip_status ?? 'pending_fact_find', close_history: [] } }; })); setLoading(false); return; }
    if (!effectiveBrokerId) { setLoading(false); return; }
    const finds = await supabase.from('fact_finds').select(FACT_FIND_SELECT).order('created_at', { ascending: false });
    // A failed background refresh keeps what is on screen rather than emptying the list.
    if (finds.error) { if (!quiet) toast.error('Could not load this fact find. Please try again.'); setLoading(false); if (quiet) return; }
    setItems((finds.data ?? []) as unknown as FactFindRow[]);
    setLoading(false);
  };
  useEffect(() => { void load(); }, [effectiveBrokerId, isPreviewMode]); // eslint-disable-line react-hooks/exhaustive-deps
  useFactFindAutoRefresh(() => load(true), !!effectiveBrokerId && !isPreviewMode);
  const current = items.find(item => item.id === selected);
  const dealDocs = useRequestedDealDocs(current?.deal_id ?? '', !!current && !isPreviewMode);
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
  /** The same three-option delete dialog as the board's bins. Anything deleted returns to the Onboarding board. */
  const deletion = useDeleteChoice({ sample: isPreviewMode, onDeleted: async (find, outcome) => {
    if (!outcome.factFindDeleted && !outcome.leadDeleted) { await load(true); return; }
    setItems(list => list.filter(item => item.id !== find.id));
    if (!isPreviewMode) refreshDeals();
    // Sample mode saves nothing, so the board is told what to leave out.
    navigate(board, isPreviewMode ? { state: { sampleDeleted: { findId: find.id, lead: outcome.leadDeleted } } } : undefined);
  } });

  // Close file / Reopen: the same dialog as the board and the deal view. The fact find stays open on this page.
  const { statuses } = useLeadStatuses(); const { statuses: wipStatuses } = useWipStatuses();
  const lostStatus = statuses.find(s => stageDashboard(s.name, statuses) === 'lost')?.name ?? 'lost';
  const onboardingStages = wipStatuses.filter(s => getStatusDashboard(s.name, wipStatuses, 'wip') === 'onboarding');
  const onOnboarding = (name: string) => getStatusDashboard(name, wipStatuses, 'wip') === 'onboarding';
  const dealOf = (find: FactFindRow): CloseLead => ({ id: find.deal_id, status: find.leads?.status ?? '', wip_status: find.leads?.wip_status ?? null, close_history: find.leads?.close_history ?? [] });
  const onFileChanged = async (leadId: string, entry: CloseEntry) => {
    // Sample mode saves nothing: show the move, and the cancelled links, on this screen only.
    if (isPreviewMode) { setItems(list => list.map(item => { if (item.deal_id !== leadId) return item; const deal = applyEntry(dealOf(item), entry, lostStatus); const next = { ...item, leads: { ...item.leads!, status: deal.status, wip_status: deal.wip_status, close_history: deal.close_history } }; return entry.kind === 'closed' ? withLinksRevoked(next, entry.at) : next; })); return; }
    refreshDeals(); await load(true);
  };
  const closeFile = useCloseFile({ sample: isPreviewMode, lostStatus, onChanged: onFileChanged });
  // Manual close-off: emails the client the saved Close-off final wording, then closes the file the same way.
  const closeOff = useCloseOff({ sample: isPreviewMode, lostStatus, onChanged: onFileChanged });
  const closeTarget = (find: FactFindRow): CloseTarget => ({ lead: dealOf(find), name: findName(find), stageLabel: wipStatuses.find(s => s.name === find.leads?.wip_status)?.label ?? (find.leads?.wip_status ? prettyStage(find.leads.wip_status) : find.leads?.status ? (statuses.find(s => s.name === find.leads!.status)?.label ?? prettyStage(find.leads.status)) : null), hasFactFind: true, links: activeLinkCount(find) });
  const fileBoard = current?.leads?.status ? getDealDashboard(dealOf(current), statuses, wipStatuses) : null; const closed = current ? lastClose(current.leads) : null;

  /** Opens the existing tool for one of the Next steps. Nothing here sends anything: each email keeps its own confirmation. */
  const openStep = (find: FactFindRow, step: NextStepKey) => {
    if (step === 'review') document.getElementById('fact-find-answers')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    else if (step === 'mycrm') {
      if (isPreviewMode) { toast.info('Sample mode — there is no PDF to download.'); return; }
      void (async () => { for (const applicant of ordered(find)) { try { const result = await factFindCall({ action: 'pack', applicant_id: applicant.id }); const a = document.createElement('a'); a.href = result.url; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); } catch (e) { toast.error(`${applicant.name}: ${(e as Error).message}`); } } })();
    }
    else if (step === 'hello_pack') setEmailing('general');
    else if (step === 'select_documents') setRequestSignal(value => value + 1);
    else setEmailing('document_request');
  };
  // The merged Onboarding board replaced the separate Fact Finds list.
  if (!selected) return <Navigate to={board} replace />;
  return <div className="min-h-screen bg-background"><AppHeader/><div className="flex"><div className="hidden lg:block"><AppSideNav/></div><main className="ff-paper min-w-0 flex-1 min-h-screen px-4 py-6 md:p-8">
    <div className="max-w-4xl space-y-6" data-testid="fact-find-detail">
      <Button variant="ghost" className="h-11 gap-2 -ml-3" data-testid="back-to-onboarding" onClick={toBoard}><ArrowLeft className="w-4 h-4" />Onboarding</Button>
      {!current ? <p className="text-muted-foreground">{loading ? 'Loading…' : 'This fact find could not be found.'}</p> : <>
        <header className="space-y-4">
          <p className="ff-eyebrow">Fact find</p>
          <div className="flex flex-wrap items-center gap-3"><h1 className="text-3xl leading-tight break-words min-w-0">{findName(current)}</h1><FactFindStatusBadge status={factFindOverview(current).status} /><FactFindStateBadge state={dealFactFindState(current)} className="!text-xs !px-2" />{factFindOverview(current).label && <span className="text-sm text-muted-foreground" data-testid="applicants-signed">{factFindOverview(current).label}</span>}</div>
          <p className="text-sm text-muted-foreground">{[purposeLabel(current.doc_purpose), daysSince(lastActivity(current)), `Created ${shortDate(current.created_at)}`].filter(Boolean).join(' · ')}</p>
          {fileBoard === 'lost' && <p className="ff-card border-warning/60 px-3 py-2 text-sm" data-testid="file-closed-banner"><span className="font-semibold">This file is closed and sits on the Lost board.</span>{closed ? ` ${entryText(closed)}.` : ''} Old personal links no longer open the fact find.</p>}
          <Button variant="outline" className="h-11 sm:h-10 gap-2" data-testid="email-client" onClick={() => setEmailing('general')}><Mail className="w-4 h-4" />Send email</Button>
          <SplitProgress find={current} documents={dealDocuments(current, dealDocs)} className="max-w-xl" />
          <Pipeline stages={BROKER_STAGES} current={brokerStage(current)} label="Fact find progress" />
        </header>
        {factFindOverview(current).status === 'signed' && <NextStepsPanel find={current} sample={isPreviewMode} disabled={busy} onOpen={step => openStep(current, step)} onChanged={() => load(true)}
          onSampleChange={ticks => setItems(list => list.map(item => item.id === current.id ? { ...item, next_steps: ticks } : item))} />}
        {fileBoard !== 'lost' && <CloseOffSchedulePanel find={current} dealOpen={fileBoard !== 'settled' && fileBoard !== 'parked'} sample={isPreviewMode} ownEmail={user?.email} disabled={busy} onChanged={() => load(true)} />}
        <StagePanel find={current} onMove={(find, to) => void moveStage(find, to)} disabled={busy} />
        <RequestPanel find={current} onConfirm={requestDocuments} disabled={busy} openSignal={requestSignal} composer={{ target: { factFindId: current.id }, onSent: () => void load(true),
          sample: isPreviewMode ? { clientEmail: ordered(current)[0]?.email || 'sample.client@example.com', firstName: (ordered(current)[0]?.name ?? '').split(' ')[0], brokerName: 'Sample Broker', linkAvailable: linkState(ordered(current)[0]?.fact_find_links).state === 'active' } : null }} />
        <CombinedPosition find={current} />
        <div id="fact-find-answers" className="scroll-mt-24" />
        {ordered(current).map(applicant => <FactFindApplicantPanel key={applicant.id} applicant={applicant} purpose={current.doc_purpose} enteredByName={current.fact_find_applicants.find(other => other.id === applicant.entered_by_applicant_id)?.name} onChanged={reload} disabled={busy} readOnly={isPreviewMode}
          documents={<BrokerDocuments find={current} applicant={applicant} onChanged={() => load(true)} onSample={isPreviewMode ? change => setItems(list => list.map(item => item.id === current.id ? change(item) : item)) : undefined} />} />)}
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
        {fileBoard === 'onboarding' && <section className="ff-card p-5 space-y-3" aria-label="Close file" data-testid="file-section">
          <h2 className="text-lg font-semibold">Close file</h2>
          <p className="text-sm text-muted-foreground">Moves this deal to the Lost board and cancels the client’s personal fact-find link. Nothing is deleted: the fact find, answers, documents, notes, tasks and timeline are all kept, and nothing is sent to the client. It can be reopened from the Lost board.</p>
          <CloseFileButton name={findName(current)} disabled={busy || closeFile.busy || closeOff.busy} className="h-11 sm:h-10" onClick={() => closeFile.askClose(closeTarget(current))} />
          <p className="text-sm text-muted-foreground border-t pt-3" data-testid="close-off-help"><span className="font-semibold text-foreground">Or send the close-off email first.</span> Emails the client the saved “Close-off final” wording from Settings › Reminders, then closes the file with the reason “Closed off, no response”. You see the email and confirm before anything is sent, and it works whether that reminder is On or Off.</p>
          <CloseOffButton name={findName(current)} disabled={busy || closeFile.busy || closeOff.busy} className="h-11 sm:h-10" onClick={() => closeOff.ask(closeTarget(current))} />
        </section>}
        {fileBoard !== 'onboarding' && closeOffAllowed(fileBoard) && <section className="ff-card p-5 space-y-3" aria-label="Close off file" data-testid="file-section">
          <h2 className="text-lg font-semibold">Close off file</h2>
          <p className="text-sm text-muted-foreground" data-testid="close-off-help">Emails the client the saved “Close-off final” wording from Settings › Reminders, then moves the file to the Lost board with the reason “Closed off, no response” and cancels their personal links. Nothing is deleted. You see the email and confirm before anything is sent.</p>
          <CloseOffButton name={findName(current)} disabled={busy || closeFile.busy || closeOff.busy} className="h-11 sm:h-10" onClick={() => closeOff.ask({ ...closeTarget(current), onboarding: false })} />
        </section>}
        {fileBoard === 'lost' && <section className="ff-card p-5 space-y-3" aria-label="Reopen file" data-testid="file-section">
          <h2 className="text-lg font-semibold">Reopen file</h2>
          <p className="text-sm text-muted-foreground">Moves this deal from Lost back to Onboarding ({reopenStage(dealOf(current), onboardingStages, onOnboarding).label}). Cancelled personal links stay cancelled — use “New link” above when the client needs one. Nothing is sent to the client.</p>
          <ReopenFileButton name={findName(current)} disabled={busy || closeFile.busy} className="h-11 sm:h-10" onClick={() => closeFile.askReopen({ lead: dealOf(current), name: findName(current), stage: reopenStage(dealOf(current), onboardingStages, onOnboarding) })} />
        </section>}
        <section className="ff-card p-5 space-y-3" aria-label="Delete">
          <h2 className="text-lg font-semibold">Delete</h2>
          <p className="text-sm text-muted-foreground">Delete the fact find only, the lead only, or both. You choose on the next step and see exactly what is removed and kept before anything is deleted.</p>
          <Button variant="outline" className="h-11 sm:h-10 gap-2 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive" data-testid="delete-fact-find" disabled={busy || deletion.busy} onClick={() => deletion.ask(current)}><Trash2 className="w-4 h-4" />Delete…</Button>
        </section>
      </>}
    </div>
    {deletion.dialog}{closeFile.dialog}{closeOff.dialog}
  </main></div></div>;
}
