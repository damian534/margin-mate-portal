import { useState } from 'react';
import { Bot, Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { FactFindRow } from '@/lib/factFindBroker';
import { NOT_CONNECTED, STATUS_WORDS, WAITING_CONSENT, askAssistant, askBlocked, assistantStepOn, decideRequest, isActive, latestRequest, proposedDocuments, waitingForConsent, withDecision, withSampleRequest, type AssistantStatus, type Decision, type ProposedDocuments } from '@/lib/factFindAssistant';
import { currentStep, isTicked, type NextStepKey } from '@/lib/factFindNextSteps';
import { isApproverEmail } from '../../../supabase/functions/_shared/assistantAccount';
import { toast } from 'sonner';

const TONE: Record<AssistantStatus, string> = { requested: 'bg-muted text-foreground border-border', in_progress: 'bg-primary/10 text-primary border-primary/30', waiting_client: 'bg-warning/15 text-foreground border-warning/50', needs_damian: 'bg-warning/15 text-foreground border-warning/50', done: 'bg-success/10 text-success border-success/30', failed: 'bg-destructive/10 text-destructive border-destructive/30' };
const when = (iso: string) => new Date(iso).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' });

/**
 * The assistant's part of one Next step: the Ask Assistant button beside the step's own controls, how the request is
 * going, and any draft it left for Damian. Asking never ticks a step, requests a document or sends anything to the client.
 */
export function StepAssistant({ find, step: panelStep, email, closed, sample, disabled, onChanged, onSample, onUseList, onOpenDocuments }: {
  find: FactFindRow; step: NextStepKey; /** The signed-in email, only to show who may ask; the server checks it for itself. */ email?: string | null; closed: boolean; sample?: boolean; disabled?: boolean;
  onChanged: () => void | Promise<void>; /** Sample mode: apply a change on this screen only. */ onSample: (change: (find: FactFindRow) => FactFindRow) => void;
  /** Opens the Request documents window with the proposed items ticked, unsaved. */ onUseList: (proposal: ProposedDocuments[]) => void; onOpenDocuments: () => void;
}) {
  const [busy, setBusy] = useState(false); const [notice, setNotice] = useState('');
  const step = assistantStepOn(panelStep);
  if (!step) return null;
  const request = latestRequest(find, step); const active = isActive(request); const ticked = isTicked(find.next_steps, panelStep);
  const approver = sample || isApproverEmail(email);
  const blocked = askBlocked(find, step, { email: sample ? 'damian@margin.com.au' : email, closed });
  const now = currentStep(find.next_steps)?.key === panelStep; const proposal = step === 'select_documents' ? proposedDocuments(find) : null;
  const reviews = step === 'review_documents' && active ? request?.proposal?.reviews ?? [] : [];
  const ask = async () => {
    setNotice('');
    if (sample) { onSample(current => withSampleRequest(current, step)); toast.success('Assistant asked', { description: 'Sample mode — nothing was saved or sent.' }); return; }
    setBusy(true);
    try { await askAssistant(find.id, step); toast.success('Assistant asked', { description: 'Its progress shows on this step. Nothing was sent to the client.' }); }
    catch (e) { const error = e as Error & { code?: string }; if (error.code === 'not_connected') { setNotice(`${NOT_CONNECTED}. Nothing was sent.`); toast.info(NOT_CONNECTED, { description: 'Nothing was sent.' }); } else toast.error(error.message); }
    finally { await onChanged(); setBusy(false); }
  };
  const decide = async (decision: Decision, then?: () => void) => {
    if (!request) return;
    if (sample) { onSample(current => withDecision(current, request.id, decision)); then?.(); return; }
    setBusy(true);
    try { await decideRequest(request.id, decision); then?.(); } catch (e) { toast.error((e as Error).message); }
    finally { await onChanged(); setBusy(false); }
  };
  const spinner = <Loader2 className="w-3.5 h-3.5 animate-spin" />; const small = 'h-11 sm:h-8 gap-1.5 text-xs';
  return <>
    {!ticked && <Button type="button" variant="outline" className="h-11 sm:h-9 gap-1.5 border-primary/40 text-primary hover:text-primary" disabled={disabled || busy || !!blocked} title={blocked ?? undefined} data-testid={`ask-assistant-${step}`} onClick={() => void ask()}>{busy ? spinner : <Bot className="w-3.5 h-3.5" />}{request && !active ? 'Ask Assistant again' : 'Ask Assistant'}</Button>}
    {!ticked && now && blocked && !active && <span className="self-center text-xs text-muted-foreground">{blocked}</span>}
    <div className="basis-full space-y-2 empty:hidden">
      {step === 'credit_check' && waitingForConsent(find) && <p className="text-sm font-medium" data-testid="waiting-consent">{WAITING_CONSENT}<span className="block text-xs font-normal text-muted-foreground">The client accepts it from the Hello Pack in MyCRM. Connect can’t see that, so check MyCRM before running the Veda check.</span></p>}
      {notice && <p role="status" className="text-sm text-muted-foreground" data-testid={`assistant-notice-${step}`}>{notice}</p>}
      {request && <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm" data-testid={`assistant-status-${step}`} data-status={request.status}>
        <span className="text-muted-foreground">Assistant</span><span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${TONE[request.status]}`}>{STATUS_WORDS[request.status]}</span>
        {request.reason && <span className="min-w-0 break-words">{request.reason}</span>}<span className="text-xs text-muted-foreground">{when(request.updated_at)}</span>
        {active && approver && <Button type="button" variant="ghost" className="h-11 sm:h-7 gap-1 px-2 text-xs text-muted-foreground" disabled={disabled || busy} data-testid={`assistant-cancel-${step}`} onClick={() => void decide('cancel')}><X className="w-3 h-3" />Cancel request</Button>}
      </div>}
      {proposal && <div className="rounded-lg border border-warning/50 bg-warning/5 p-3 space-y-2" data-testid="assistant-draft-list">
        <p className="text-sm font-semibold">{proposal.approved ? 'Approved draft list — not requested until you save it' : 'Draft list for Damian to approve — nothing has been requested'}</p>
        {proposal.people.map(person => <div key={person.id} className="text-sm">{find.fact_find_applicants.length > 1 && <p className="font-medium">{person.name}</p>}<ul className="list-disc pl-5">{person.documents.map(name => <li key={name}>{name}</li>)}</ul></div>)}
        {approver && !closed && <div className="flex flex-wrap gap-2">
          <Button type="button" className={small} disabled={disabled || busy} data-testid="assistant-use-list" onClick={() => { const open = () => onUseList(proposal.request.proposal!.applicants!); if (proposal.approved) open(); else void decide('approve', open); }}>{busy && spinner}{proposal.approved ? 'Open this list again' : 'Approve and open Request documents'}</Button>
          {!proposal.approved && <Button type="button" variant="outline" className={small} disabled={disabled || busy} data-testid="assistant-dismiss-list" onClick={() => void decide('dismiss')}>Dismiss</Button>}
        </div>}
      </div>}
      {reviews.length > 0 && <div className="rounded-lg border border-warning/50 bg-warning/5 p-3 space-y-2" data-testid="assistant-reviews">
        <p className="text-sm font-semibold">Recommendations only — Damian decides each one</p>
        <ul className="space-y-1 text-sm">{reviews.map(review => <li key={review.document_request_id}><span className="font-medium">{review.name}</span>: {review.recommend === 'checked' ? 'recommends Checked OK' : 'suggests declining'}{review.reason ? ` — “${review.reason}”` : ''}</li>)}</ul>
        <Button type="button" variant="outline" className={small} onClick={onOpenDocuments}>Decide on the Documents tab</Button>
      </div>}
    </div>
  </>;
}
