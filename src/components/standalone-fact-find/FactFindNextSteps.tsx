import { useState, type ReactNode } from 'react';
import { ArrowRight, Check, ListChecks, Loader2, Undo2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { findName, type FactFindRow } from '@/lib/factFindBroker';
import { NEXT_STEPS, TICK_NOTE, applyTick, currentStep, doneCount, halfDone, isTicked, selectedEarlier, skippedEarlier, tickBlocked, tickOf, untickBlocked, type NextStepKey, type NextStepTool } from '@/lib/factFindNextSteps';
import { toast } from 'sonner';

/** Saves one tick through the database function, which checks access and the step order and writes the audit entries. Sends nothing. */
export async function saveNextStep(findId: string, step: NextStepKey, done: boolean) {
  const { error } = await (supabase as any).rpc('fact_find_next_step', { _fact_find_id: findId, _step: step, _done: done });
  if (error) throw new Error(error.code === '42501' ? 'You don’t have access to this fact find.' : error.code === '22023' && error.message ? error.message : 'Could not save this step. Please try again.');
}
const when = (iso?: string) => iso ? new Date(iso).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' }) : '';

/**
 * The six internal steps after a client completes their fact find, in order, each with what to do, what "done"
 * means, buttons to the existing tools, and who ticked it and when. A tick is a record only: every email to the
 * client stays its own action with its own confirmation.
 */
export function NextStepsPanel({ find, sample, disabled, onOpen, onChanged, onSampleChange, assistant }: {
  find: FactFindRow; sample?: boolean; disabled?: boolean;
  /** Opens the existing tool for a step. Never sends anything by itself. */
  onOpen: (tool: NextStepTool) => void;
  onChanged: () => void | Promise<void>;
  /** Sample mode: apply the tick on this screen only. */
  onSampleChange?: (ticks: Record<string, { at: string; by_name?: string | null }>) => void;
  /** The assistant's button and status for a step, shown beside the step's own controls. */
  assistant?: (step: NextStepKey) => ReactNode;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const ticks = find.next_steps ?? {}; const current = currentStep(ticks); const count = doneCount(ticks); const half = halfDone(ticks); const selected = selectedEarlier(ticks);
  const requested = find.fact_find_applicants.some(applicant => Array.isArray(applicant.doc_request?.items));
  const tick = async (key: NextStepKey, done: boolean) => {
    const blocked = done ? tickBlocked(ticks, key) : untickBlocked(ticks, key);
    if (blocked) { toast.error(blocked); return; }
    if (sample) { onSampleChange?.(applyTick(ticks, key, done, 'Sample Broker')); toast.success(done ? 'Step ticked' : 'Step unticked', { description: 'Sample mode — nothing was saved or sent.' }); return; }
    setBusy(key);
    try { await saveNextStep(find.id, key, done); toast.success(done ? 'Step ticked' : 'Step unticked', { description: 'Recorded in the audit trail. Nothing was sent to the client.' }); await onChanged(); }
    catch (e) { toast.error((e as Error).message); await onChanged(); }
    finally { setBusy(null); }
  };
  return <section className="ff-card p-4 sm:p-5 space-y-4" aria-label="Next steps" data-testid="next-steps" data-done={count}>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <h2 className="text-lg font-semibold flex items-center gap-2"><ListChecks className="w-5 h-5 text-primary" />Next steps</h2>
      <span className="text-sm text-muted-foreground" data-testid="next-steps-count">{count} of {NEXT_STEPS.length} done{current ? ` · now: step ${current.number}` : ' · all done'}</span>
    </div>
    <p className="text-sm text-muted-foreground">{findName(find)} has completed the fact find. Work through these six steps in order. {TICK_NOTE}</p>
    <ol className="space-y-3">{NEXT_STEPS.map(step => {
      const done = isTicked(ticks, step.key); const tickInfo = tickOf(ticks, step.key); const active = current?.key === step.key; const blocked = done ? untickBlocked(ticks, step.key) : tickBlocked(ticks, step.key);
      const cannotOpen = (tool: NextStepTool) => tool === 'request_email' && !requested;
      return <li key={step.key} data-testid={`next-step-${step.key}`} data-state={done ? 'done' : active ? 'current' : 'later'} className={`rounded-lg border p-4 space-y-2 ${done ? 'border-success/40 bg-success/5' : active ? 'border-primary bg-card' : 'border-border bg-card'}`}>
        <div className="flex flex-wrap items-start gap-3">
          <span aria-hidden className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${done ? 'bg-success text-success-foreground' : active ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}>{done ? <Check className="w-4 h-4" /> : step.number}</span>
          <div className="min-w-0 flex-1 space-y-1">
            <h3 className="text-base font-semibold">Step {step.number} — {step.label}</h3>
            <p className="text-sm leading-6">{step.todo}</p>
            <p className="text-sm text-muted-foreground">{step.done}</p>
            {done && <p className="text-sm font-medium text-success" data-testid={`next-step-who-${step.key}`}>Ticked by {tickInfo?.by_name ?? 'a team member'} · {when(tickInfo?.at)}</p>}
            {step.key === 'mycrm_pack' && half && <p className="text-sm text-muted-foreground" data-testid="next-step-half">Already ticked on the earlier checklist: {half.ticked}, by {half.tick.by_name ?? 'a team member'} · {when(half.tick.at)}. Still to do: {half.missing}.</p>}
            {step.key === 'credit_check' && skippedEarlier(ticks, step.key) && <p className="text-sm text-muted-foreground" data-testid="next-step-skipped">Later steps on this file were ticked before the credit check step existed. Those ticks are kept; tick this one once the credit check is done.</p>}
            {step.key === 'send_request' && selected && <p className="text-sm text-muted-foreground" data-testid="next-step-selected">Documents were already selected on the earlier checklist, by {selected.by_name ?? 'a team member'} · {when(selected.at)}. This step is done once the request has been approved and sent.</p>}
            {step.tools.some(({ tool }) => cannotOpen(tool)) && !done && <p className="text-xs text-muted-foreground">The document request email opens on its own once a request is saved. Before that, use Review and send in Request documents.</p>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2 sm:pl-10">
          {step.tools.map(({ tool, label }) => <Button key={tool} type="button" variant="outline" className="h-11 sm:h-9 gap-1.5" disabled={disabled || cannotOpen(tool)} data-testid={`next-step-open-${step.key}-${tool}`} onClick={() => onOpen(tool)}>{label}<ArrowRight className="w-3.5 h-3.5" /></Button>)}
          {done
            ? <Button type="button" variant="ghost" className="h-11 sm:h-9 gap-1.5 text-muted-foreground" disabled={disabled || !!busy || !!blocked} title={blocked ?? 'Untick this step'} data-testid={`next-step-untick-${step.key}`} onClick={() => void tick(step.key, false)}>{busy === step.key ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Undo2 className="w-3.5 h-3.5" />}Untick</Button>
            : <Button type="button" className="h-11 sm:h-9 gap-1.5" disabled={disabled || !!busy || !!blocked} title={blocked ?? undefined} data-testid={`next-step-tick-${step.key}`} onClick={() => void tick(step.key, true)}>{busy === step.key ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}Mark step {step.number} done</Button>}
          {!done && blocked && <span className="self-center text-xs text-muted-foreground">{blocked}</span>}
          {assistant?.(step.key)}
        </div>
      </li>; })}</ol>
  </section>;
}
