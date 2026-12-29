import { useState } from 'react';
import { ClipboardCheck, ClipboardList, Loader2, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/useAuth';
import type { DealFactFindFile } from '@/hooks/useDealFactFind';
import { JOURNEY_LABEL, applyStageMove, auditTrail, awaitingDocuments, awaitingReview, applicantRequested, consentsOf, daysSince, dealFactFindState, findName, journeyStage, lastActivity, linkState, type FactFindRow, type JourneyStage } from '@/lib/factFindBroker';
import { purposeLabel } from '../../../supabase/functions/_shared/factFindDocuments';
import { SplitProgress } from '@/components/DealProgress';
import { dealDocuments } from '@/lib/dealProgress';
import { ConnectEmailComposer } from '@/components/ConnectEmailComposer';
import type { ConnectEmailKind } from '../../../supabase/functions/_shared/connectEmail';
import { factFindCall } from '@/lib/factFindApi';
import { entryText, lastClose, type CloseLead } from '@/lib/closeFile';
import type { DeleteOutcome } from '@/lib/deleteChoice';
import type { NextStepKey } from '@/lib/factFindNextSteps';
import { requestedLabels } from '@/lib/factFindRequest';
import { useDeleteChoice } from '@/components/standalone-fact-find/DeleteChoice';
import { AddCoApplicant, CombinedPosition, FactFindApplicantPanel, FactFindStatusBadge, factFindOverview } from './FactFindApplicantPanel';
import { FactFindStateBadge } from './DealFactFindBadge';
import { CloseOffSchedulePanel } from './FactFindCloseOffSchedule';
import { NextStepsPanel } from './FactFindNextSteps';
import { StagePanel, saveStage } from './FactFindStage';
import { Pipeline } from './FactFindLook';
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
 * The deal file's Fact Find tab: status and Fact find %, the five Next steps, each applicant's link and answers, the
 * PDF, stage, reminders, audit trail and delete. Requested documents live in the Documents tab only.
 */
export function DealFactFindTab({ file, sample, board, closeHistory, onOpenDocuments, onCallMode, onDealMoved, onDeleted }: {
  file: DealFactFindFile; sample: boolean;
  /** The dashboard the deal sits on, which decides whether the automatic timeline can run. */ board: string | null;
  closeHistory?: CloseLead['close_history'];
  /** Opens the Documents tab; `request` also opens its Request documents window. */ onOpenDocuments: (request?: boolean) => void;
  /** Opens the broker's own fact find form, filled in during a call. */ onCallMode?: () => void;
  /** The deal itself may have moved column with its fact find. */ onDealMoved?: () => void | Promise<void>;
  onDeleted: (find: FactFindRow, outcome: DeleteOutcome) => void | Promise<void>;
}) {
  const { user } = useAuth(); const [busy, setBusy] = useState(false); const [emailing, setEmailing] = useState<ConnectEmailKind | null>(null);
  const { find, loaded, error, load, changed, change, create } = file;
  const deletion = useDeleteChoice({ sample, onDeleted: async (gone, outcome) => {
    if (outcome.factFindDeleted) { if (sample) change(() => null); else if (!outcome.leadDeleted) await changed(); }
    else await changed();
    await onDeleted(gone, outcome);
  } });
  const callMode = onCallMode && <Button variant="outline" className="h-11 sm:h-10 gap-2" title="Fill in the fact find yourself while you are on the phone" onClick={onCallMode}><ClipboardList className="w-4 h-4" />Fact find (call mode)</Button>;

  if (error) return <div role="alert" className="text-sm text-destructive">{error}<Button variant="outline" className="ml-2" onClick={() => void load()}>Retry fact find</Button></div>;
  if (!loaded) return <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Loading fact find…</p>;
  if (!find) {
    const setUp = async () => { setBusy(true); try { await create(); await onDealMoved?.(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } };
    return <>{deletion.dialog}<section className="ff-card p-6 space-y-4" aria-label="Client fact find" data-testid="fact-find-empty">
      <div className="space-y-1"><h2 className="text-lg font-semibold flex items-center gap-2"><ClipboardCheck className="w-5 h-5 text-primary" />No fact find yet</h2>
        <p className="text-sm text-muted-foreground">Set up a fact find to get a personal link you can send to this client. Nothing is sent when you set it up.</p></div>
      <div className="flex flex-wrap gap-2"><Button className="h-11 sm:h-10 gap-2" disabled={busy || sample} onClick={() => void setUp()}><Plus className="w-4 h-4" />Set up fact find</Button>{callMode}</div>
    </section></>;
  }

  /** Shows the move at once, saves it, and reads the saved state back either way. */
  const moveStage = async (to: JourneyStage) => {
    if (journeyStage(find) === to) return;
    const name = findName(find);
    change(item => applyStageMove(item, to, sample ? 'Sample Broker' : 'you'));
    if (sample) { toast.success(`${name} moved to ${JOURNEY_LABEL[to]}`, { description: 'Sample mode — nothing was saved.' }); return; }
    try { const saved = await saveStage(find, to); toast.success(`${name} moved to ${JOURNEY_LABEL[to]}`, saved.dealMoved ? { description: 'The deal also moved to Pending Documents on the Onboarding board.' } : undefined); if (saved.dealMoved) await onDealMoved?.(); }
    catch (e) { change(() => find); toast.error((e as Error).message); }
    await changed();
  };
  const people = ordered(find); const primary = people[0]; const overview = factFindOverview(find); const closed = lastClose({ close_history: closeHistory });
  /** Opens the existing tool for one of the Next steps. Nothing here sends anything: each email keeps its own confirmation. */
  const openStep = (step: NextStepKey) => {
    if (step === 'review') document.getElementById('fact-find-answers')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    else if (step === 'mycrm') {
      if (sample) { toast.info('Sample mode — there is no PDF to download.'); return; }
      void (async () => { for (const applicant of people) { try { const result = await factFindCall({ action: 'pack', applicant_id: applicant.id }); const a = document.createElement('a'); a.href = result.url; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); } catch (e) { toast.error(`${applicant.name}: ${(e as Error).message}`); } } })();
    }
    else if (step === 'hello_pack') setEmailing('general');
    else if (step === 'select_documents') onOpenDocuments(true);
    else setEmailing('document_request');
  };
  const others = people.slice(1).some(applicant => requestedLabels(applicant, find.doc_purpose).length > 0);

  return <div className="space-y-5" data-testid="fact-find-detail">
    <header className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2"><h2 className="text-xl font-semibold break-words min-w-0">Fact find — {findName(find)}</h2><FactFindStatusBadge status={overview.status} /><FactFindStateBadge state={dealFactFindState(find)} />{overview.label && <span className="text-sm text-muted-foreground" data-testid="applicants-signed">{overview.label}</span>}</div>
          <p className="text-sm text-muted-foreground">{[purposeLabel(find.doc_purpose), daysSince(lastActivity(find)), `Created ${shortDate(find.created_at)}`].filter(Boolean).join(' · ')}</p>
        </div>{callMode}
      </div>
      {board === 'lost' && <p className="ff-card border-warning/60 px-3 py-2 text-sm" data-testid="file-closed-banner"><span className="font-semibold">This file is closed and sits on the Lost board.</span>{closed ? ` ${entryText(closed)}.` : ''} Old personal links no longer open the fact find.</p>}
      <SplitProgress only="fact_find" find={find} documents={dealDocuments(find)} className="max-w-sm" />
      <Pipeline stages={BROKER_STAGES} current={brokerStage(find)} label="Fact find progress" />
    </header>
    {overview.status === 'signed' && <NextStepsPanel find={find} sample={sample} disabled={busy} onOpen={openStep} onChanged={changed} onSampleChange={ticks => change(item => ({ ...item, next_steps: ticks }))} />}
    <CombinedPosition find={find} />
    <div id="fact-find-answers" className="scroll-mt-16 space-y-5">
      {people.map(applicant => <FactFindApplicantPanel key={applicant.id} applicant={applicant} enteredByName={people.find(other => other.id === applicant.entered_by_applicant_id)?.name} onChanged={changed} disabled={busy} readOnly={sample} />)}
    </div>
    <AddCoApplicant findId={find.id} disabled={busy || sample} onAdded={changed} />
    <StagePanel find={find} onMove={(_, to) => void moveStage(to)} disabled={busy} />
    {board !== 'lost' && <CloseOffSchedulePanel find={find} dealOpen={!!board && board !== 'settled' && board !== 'parked'} sample={sample} ownEmail={user?.email} disabled={busy} onChanged={changed} />}
    <section className="ff-card p-5 space-y-3" aria-label="Audit trail" data-testid="audit-trail">
      <h2 className="text-lg font-semibold">Audit trail</h2>
      <ol>{auditTrail(find).map((event, i) => <li key={`${event.at}-${i}`} data-kind={event.kind} className="flex flex-col sm:flex-row sm:gap-4 border-b border-border last:border-b-0 py-2.5 text-sm"><time className="text-muted-foreground tabular-nums sm:w-44 shrink-0" dateTime={event.at}>{new Date(event.at).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })}</time><span className="break-words min-w-0">{event.text}</span></li>)}</ol>
      <p className="text-xs text-muted-foreground">Read from the saved records. Files a client removed and invitations sent before 11 Dec 2026 (other than the latest) are not listed.</p>
    </section>
    <section className="ff-card p-5 space-y-3" aria-label="Delete">
      <h2 className="text-lg font-semibold">Delete</h2>
      <p className="text-sm text-muted-foreground">Delete the fact find only, the lead only, or both. You choose on the next step and see exactly what is removed and kept before anything is deleted.</p>
      <Button variant="outline" className="h-11 sm:h-10 gap-2 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive" data-testid="delete-fact-find" disabled={busy || deletion.busy} onClick={() => deletion.ask(find)}><Trash2 className="w-4 h-4" />Delete…</Button>
    </section>
    <ConnectEmailComposer open={!!emailing} onOpenChange={next => { if (!next) setEmailing(null); }} kind={emailing ?? 'general'} clientName={findName(find)} target={{ factFindId: find.id }}
      items={primary ? requestedLabels(primary, find.doc_purpose) : []}
      note={emailing === 'document_request' && others ? `This email lists ${primary?.name ?? 'the main applicant'}’s documents and carries their link. Co-applicants upload through their own link.` : undefined}
      sample={sample ? { clientEmail: primary?.email || 'sample.client@example.com', firstName: (primary?.name ?? '').split(' ')[0], brokerName: 'Sample Broker', linkAvailable: linkState(primary?.fact_find_links).state === 'active' } : null}
      onSent={() => void changed()} />
    {deletion.dialog}
  </div>;
}
