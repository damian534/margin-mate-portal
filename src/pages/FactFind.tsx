import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Mail, Trash2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { AppHeader } from '@/components/AppHeader';
import { AppSideNav } from '@/components/AppSideNav';
import { Button } from '@/components/ui/button';
import { FACT_FIND_SELECT, JOURNEY_LABEL, applyStageMove, awaitingReview, journeyStage, type JourneyStage, auditTrail, dealFactFindState, awaitingDocuments, consentsOf, daysSince, applicantRequested, factFindPercent, findName, lastActivity, linkState, type FactFindApplicantRow, type FactFindRow } from '@/lib/factFindBroker';
import { purposeLabel } from '../../supabase/functions/_shared/factFindDocuments';
import { AddCoApplicant, CombinedPosition, FactFindApplicantPanel, FactFindStatusBadge, factFindOverview, useFactFindAutoRefresh } from '@/components/standalone-fact-find/FactFindApplicantPanel';
import { Pipeline } from '@/components/standalone-fact-find/FactFindLook';
import { FactFindStateBadge } from '@/components/standalone-fact-find/DealFactFindBadge';
import { DeleteFactFindDialog, StagePanel, deleteFactFind, saveStage } from '@/components/standalone-fact-find/FactFindStage';
import { RequestPanel, saveRequest, type RequestResult } from '@/components/standalone-fact-find/FactFindRequest';
import { applyRequest, requestToast, requestedLabels, type Selections } from '@/lib/factFindRequest';
import { ConnectEmailComposer } from '@/components/ConnectEmailComposer';
import type { ConnectEmailKind } from '../../supabase/functions/_shared/connectEmail';
import { sampleFactFinds } from '@/lib/factFindSamples';
import { toast } from 'sonner';

const shortDate = (iso?: string | null) => iso ? new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const ordered = (find: FactFindRow) => [...find.fact_find_applicants].sort((a, b) => a.display_order - b.display_order);
const BROKER_STAGES = ['Created', 'Link sent', 'Consent', 'Answers', 'Signed', 'Documents', 'Complete'] as const;
/** How far the whole fact find has got, for the pipeline pills. */
function brokerStage(find: FactFindRow) {
  const people = find.fact_find_applicants;
  // Signed with nothing requested yet: the broker's review comes before the documents step.
  if (people.length && people.every(a => a.signed_at)) return awaitingReview(find) ? 4 : awaitingDocuments(find) ? 5 : 6;
  if (people.some(a => consentsOf(a).length)) return 3;
  return people.some(applicantRequested) ? 2 : 1;
}

/**
 * A fact find's own page: answers, stage, document request, client emails, audit trail and delete. The list of fact
 * finds now lives on the Onboarding board, so this address without a fact find goes there.
 */
export default function FactFind() {
  const { effectiveBrokerId, isPreviewMode } = useAuth(); const queryClient = useQueryClient(); const navigate = useNavigate(); const [params] = useSearchParams();
  const [items, setItems] = useState<FactFindRow[]>([]);
  const [busy] = useState(false); const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState<FactFindRow | null>(null); const [removing, setRemoving] = useState(false);
  const [emailing, setEmailing] = useState<ConnectEmailKind | null>(null);
  const selected = params.get('id') ?? undefined;
  const board = `/admin?tab=onboarding${isPreviewMode ? '&preview=true' : ''}`; const toBoard = () => navigate(board);
  const load = async (quiet = false) => {
    // Sample mode shows made-up fact finds that live only on this screen: moves and deletions are never saved.
    if (isPreviewMode) { setItems(prev => prev.length ? prev : sampleFactFinds()); setLoading(false); return; }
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
    const name = findName(find); const done = () => { setItems(list => list.filter(item => item.id !== find.id)); setDeleting(null); toBoard(); };
    if (isPreviewMode) { done(); toast.success(`Fact find for ${name} deleted`, { description: 'Sample mode — nothing was saved.' }); return; }
    setRemoving(true);
    try {
      const result = await deleteFactFind(find); done(); refreshDeals();
      toast.success(`Fact find for ${name} deleted`, { description: `The client and deal were kept.${result?.files_left ? ' Some stored files could not be cleared and are no longer reachable.' : ''}` });
      await load(true);
    } catch (e) { toast.error(`${(e as Error).message || 'Could not delete this fact find.'} Nothing was deleted.`); }
    finally { setRemoving(false); }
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
    </div>
    <DeleteFactFindDialog find={deleting} busy={removing} onCancel={() => setDeleting(null)} onConfirm={find => void confirmDelete(find)} />
  </main></div></div>;
}
