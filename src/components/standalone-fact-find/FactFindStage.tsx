import { ArrowRight, Loader2, Trash2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { factFindCall } from '@/lib/factFindApi';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { JOURNEY_LABEL, JOURNEY_STAGES, deletionSummary, derivedStage, findName, journeyStage, nextStage, type FactFindRow, type JourneyStage } from '@/lib/factFindBroker';

/** Saves a manual stage move through the database function, which checks access and writes the audit entries. Sends nothing to the client. */
export async function saveStage(find: FactFindRow, to: JourneyStage) {
  const { data, error } = await supabase.rpc('fact_find_set_stage', { _fact_find_id: find.id, _stage: to, _from: journeyStage(find), _basis: derivedStage(find) });
  if (error) throw new Error(error.code === '42501' ? 'You don’t have access to move this fact find.' : 'Could not move this fact find. Please try again.');
  // The deal follows to Pending Documents only when it was in an earlier Onboarding column.
  return { dealMoved: !!(data as { deal_moved?: boolean } | null)?.deal_moved };
}
/** Deletes the fact find and its checklist items in one all-or-nothing step; the client and deal are kept. */
export const deleteFactFind = (find: FactFindRow) => factFindCall({ action: 'delete', fact_find_id: find.id }) as Promise<{ ok: boolean; items: number; files: number; links: number; files_left: number }>;

const STAGE_TONE: Record<JourneyStage, string> = { pending_fact_find: 'bg-muted text-foreground border-border', fact_find_completed: 'bg-warning/15 text-foreground border-warning/50', documents_requested: 'bg-primary/10 text-primary border-primary/30', documents_complete: 'bg-success/10 text-success border-success/30' };
export const StageChip = ({ stage }: { stage: JourneyStage }) => <span data-testid="journey-stage" data-stage={stage} className={`inline-flex items-center shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${STAGE_TONE[stage]}`}>{JOURNEY_LABEL[stage]}</span>;

/** Stage selector used on rows, cards and the detail view; works with keyboard and touch. */
export function StageSelect({ find, onMove, disabled, className = '' }: { find: FactFindRow; onMove: (find: FactFindRow, to: JourneyStage) => void; disabled?: boolean; className?: string }) {
  const stage = journeyStage(find);
  return <Select value={stage} disabled={disabled} onValueChange={value => { if (value !== stage) onMove(find, value as JourneyStage); }}>
    <SelectTrigger aria-label={`Stage for ${findName(find)}`} data-testid="stage-select" className={`bg-card ${className}`}><SelectValue /></SelectTrigger>
    <SelectContent className="ff-paper">{JOURNEY_STAGES.map(option => <SelectItem key={option} value={option}>{JOURNEY_LABEL[option]}</SelectItem>)}</SelectContent>
  </Select>;
}
/** Detail view: the current stage, a one-press move to the next one, and the selector for any other stage. */
export function StagePanel({ find, onMove, disabled }: { find: FactFindRow; onMove: (find: FactFindRow, to: JourneyStage) => void; disabled?: boolean }) {
  const stage = journeyStage(find); const next = nextStage(stage); const manual = find.stage === stage; const last = (find.stage_history ?? []).at(-1);
  // A confirmed document request also moves the stage; that move is recorded with the request rather than as a stage move.
  const request = (find.request_history ?? []).filter(entry => entry.stage_to === stage).at(-1); const byRequest = manual && !!request && (!last || request.at >= last.at);
  return <section className="ff-card p-4 space-y-3" aria-label="Stage" data-testid="stage-panel">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2"><h2 className="ff-eyebrow">Stage</h2><StageChip stage={stage} />
      <span className="text-xs text-muted-foreground">{byRequest ? `Moved when documents were requested${request?.by_name ? ` by ${request.by_name}` : ''}` : manual && last?.auto && last.to === stage ? 'Moved automatically when the fact find was signed — ready for your review' : manual ? `Set by ${last?.by_name ?? 'a team member'}${find.stage_set_at ? ` on ${new Date(find.stage_set_at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}` : 'Worked out from signatures and documents'}</span></div>
    <div className="flex flex-wrap items-center gap-2">
      {next && <Button className="h-11 sm:h-10 gap-2" disabled={disabled} data-testid="stage-next" onClick={() => onMove(find, next)}>Move to {JOURNEY_LABEL[next]}<ArrowRight className="w-4 h-4" /></Button>}
      <StageSelect find={find} onMove={onMove} disabled={disabled} className="h-11 sm:h-10 w-full sm:w-56" />
    </div>
    <p className="text-xs text-muted-foreground">Moving a stage is recorded in the audit trail and on the deal’s timeline. Nothing is sent to the client and no workflow is started. When a client signs, the fact find lands at Fact find completed for your review; use Request documents below to choose what to ask for. Reaching Documents requested also moves the deal to Pending Documents on the Onboarding board when it is still in an earlier Onboarding column; moving back never moves the deal.</p>
  </section>;
}

/** Confirmation that names the client and spells out what goes and what stays. */
export function DeleteFactFindDialog({ find, busy, onCancel, onConfirm }: { find: FactFindRow | null; busy: boolean; onCancel: () => void; onConfirm: (find: FactFindRow) => void }) {
  const summary = find ? deletionSummary(find) : null; const name = find ? findName(find) : '';
  return <AlertDialog open={!!find} onOpenChange={open => { if (!open && !busy) onCancel(); }}>
    <AlertDialogContent className="ff-paper sm:max-w-md" data-testid="delete-fact-find-dialog">
      <AlertDialogHeader><AlertDialogTitle>Delete the fact find for {name}?</AlertDialogTitle>
        <AlertDialogDescription asChild><div className="space-y-3 text-sm text-muted-foreground">
          <p><span className="font-semibold text-destructive">This cannot be undone.</span> Deleting removes {name}’s fact find and its document checklist items for good:</p>
          <ul className="list-disc pl-5 space-y-1" data-testid="delete-removes">
            <li>answers, consent and signature records for {summary?.applicants ?? 0} applicant{summary?.applicants === 1 ? '' : 's'}</li>
            <li>{summary?.links ?? 0} personal link{summary?.links === 1 ? '' : 's'} — any link already sent stops working</li>
            <li>{summary?.items ?? 0} document checklist item{summary?.items === 1 ? '' : 's'}{summary?.files ? `, including ${summary.files} uploaded file${summary.files === 1 ? '' : 's'}` : ''}</li>
          </ul>
          <p data-testid="delete-keeps">The client and deal record for {name} are <span className="font-semibold text-foreground">not</span> deleted. Their contact details, notes, tasks and other deal documents stay as they are.</p>
        </div></AlertDialogDescription></AlertDialogHeader>
      <AlertDialogFooter className="gap-2"><Button variant="ghost" className="h-11 sm:h-10" disabled={busy} onClick={onCancel}>Cancel</Button>
        <Button variant="destructive" className="h-11 sm:h-10 gap-2" disabled={busy || !find} data-testid="confirm-delete-fact-find" onClick={() => { if (find) onConfirm(find); }}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}Delete fact find</Button></AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
