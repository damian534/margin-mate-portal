import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { brandForWorkflow, cleanAttachments, type ExitCondition, type StepType, type TriggerType } from '../../../supabase/functions/_shared/workflowRules';

export interface DraftStep { key: string; id?: string; type: StepType; config: Record<string, unknown> }
export interface Draft {
  id?: string; name: string; description: string; active: boolean; trigger_type: TriggerType;
  trigger_config: Record<string, unknown>; entry_filter: Record<string, string>; exit_conditions: ExitCondition[];
  allow_reentry: boolean; steps: DraftStep[];
}
export interface Option { name: string; label: string }

/** Calls the builder function and returns its answer, with the function's own error message on failure. */
export async function callBuilder<T = Record<string, unknown>>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('workflow-builder', { body });
  if (error) {
    let message = error.message;
    if (error instanceof FunctionsHttpError) message = (await error.context.json().catch(() => null))?.error ?? message;
    throw new Error(message);
  }
  if (!data?.ok) throw new Error(data?.error ?? 'That did not work. Please try again.');
  return data as T;
}

export const TRIGGER_LABELS: Record<TriggerType, string> = {
  lead_created: 'New lead created', stage_changed: 'Stage changed', booking_created: 'Call booked',
  booking_canceled: 'Call cancelled or missed', inactivity: 'Lead gone quiet',
};
export const STEP_LABELS: Record<StepType, string> = {
  wait: 'Wait', email: 'Send email', condition: 'Condition', set_stage: 'Set stage', create_task: 'Create task',
};
export const EXIT_LABELS: Record<ExitCondition['type'], string> = {
  booked: 'The lead has a call booked',
  booked_after_enrollment: 'The lead books a call after entering',
  booking_canceled: 'The call is cancelled or no longer booked',
  status_in: 'The lead moves to one of these statuses',
  stage_moved_forward: 'Someone moves the lead to another stage',
  opted_out: 'The lead unsubscribes',
};

export const newKey = () => (globalThis.crypto?.randomUUID?.() ?? `k${Date.now()}${Math.random()}`);

export function defaultConfig(type: StepType, workflowName = ''): Record<string, unknown> {
  switch (type) {
    case 'wait': return { amount: 1, unit: 'days' };
    case 'email': return { subject: '', body: `Hi {{first_name}},\n\n\n\n{{broker_name}}\n${brandForWorkflow(workflowName).brand_name}` };
    case 'condition': return { check: 'not_booked', on_false: 'exit' };
    case 'set_stage': return { field: 'status', value: '' };
    case 'create_task': return { title: '', description: '', due_in_hours: 2, assign_to: 'lead_owner' };
  }
}

export function stepSummary(step: Pick<DraftStep, 'type' | 'config'>, label: (name: string) => string): string {
  const c = step.config;
  switch (step.type) {
    case 'wait': {
      if (c.relative_to === 'call_time') {
        const minutes = Math.abs(Number(c.offset_minutes) || 0);
        const amount = minutes % 1440 === 0 && minutes ? `${minutes / 1440} day${minutes === 1440 ? '' : 's'}` : minutes % 60 === 0 && minutes ? `${minutes / 60} hour${minutes === 60 ? '' : 's'}` : `${minutes} minutes`;
        return `Until ${amount} before the call${c.skip_next_if_past ? ' (skip the next step if that has passed)' : ''}`;
      }
      const amount = Number(c.amount) || 0;
      return `${amount} ${String(c.unit ?? 'minutes').replace(/s$/, '')}${amount === 1 ? '' : 's'}`;
    }
    case 'email': {
      const files = cleanAttachments(c.attachments).length;
      return String(c.subject || 'No subject yet') + (files ? ` · ${files} PDF attached` : '');
    }
    case 'condition': {
      const check = c.check === 'booked' ? 'has a call booked' : c.check === 'status_in' ? `is in ${(c.values as string[] ?? []).map(label).join(', ') || '…'}` : 'has not booked a call';
      return `Only if the lead ${check}; otherwise ${c.on_false === 'continue' ? 'skip the next step' : 'leave the workflow'}`;
    }
    case 'set_stage': return c.value ? `Move to ${label(String(c.value))}${c.clear_meeting_booked ? ' and clear Meeting Booked' : ''}` : 'Choose a stage';
    case 'create_task': return c.title ? `"${String(c.title)}" due in ${Number(c.due_in_hours) || 0}h, for the lead owner` : 'Add a task title';
  }
}
