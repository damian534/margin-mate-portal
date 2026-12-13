import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ChevronDown, ChevronRight, UserMinus } from 'lucide-react';
import { toast } from 'sonner';
import { formatMelbourne } from '../../../supabase/functions/_shared/workflowRules';
import { callBuilder, STEP_LABELS, type DraftStep } from './workflowApi';

interface Enrollment {
  id: string; lead_id: string; status: string; current_position: number; next_run_at: string; enrolled_at: string;
  finished_at: string | null; exit_reason: string | null; leads: { first_name: string | null; last_name: string | null } | null;
}
interface Log { id: string; step_type: string; step_position: number | null; status: string; detail: string | null; created_at: string }

const REASONS: Record<string, string> = {
  booked: 'Booked a call', booked_after_enrollment: 'Booked a call', booking_canceled: 'Call cancelled', opted_out: 'Unsubscribed or opted out',
  stage_moved_forward: 'Moved to another stage', removed_by_broker: 'Removed by a broker', rebooked: 'Booked a new time', email_failed: 'Email could not be sent',
};
const reasonLabel = (reason: string | null) => !reason ? '' : REASONS[reason] ?? (reason.startsWith('status_in:') ? `Moved to ${reason.slice(10)}` : reason.startsWith('condition:') ? 'Did not meet a condition' : reason);
const tone = (status: string) => status === 'active' ? 'default' : status === 'failed' ? 'destructive' : 'secondary';

function Logs({ enrollmentId }: { enrollmentId: string }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['workflow-logs', enrollmentId],
    queryFn: async () => {
      const { data, error } = await supabase.from('workflow_logs').select('id, step_type, step_position, status, detail, created_at')
        .eq('enrollment_id', enrollmentId).order('created_at');
      if (error) throw error;
      return data as Log[];
    },
  });
  if (isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (isError) return <p className="text-sm text-destructive">Could not load the step log.</p>;
  if (!data?.length) return <p className="text-sm text-muted-foreground">No steps have run yet.</p>;
  return (
    <ol className="space-y-2">
      {data.map(log => (
        <li key={log.id} className="grid grid-cols-[auto_1fr] gap-x-3 text-sm">
          <span className="text-muted-foreground whitespace-nowrap">{formatMelbourne(log.created_at)}</span>
          <span className="break-words">
            <span className="font-medium">{log.step_position !== null ? `${log.step_position + 1}. ` : ''}{STEP_LABELS[log.step_type as keyof typeof STEP_LABELS] ?? 'Workflow'}</span>
            {' · '}<span className={log.status === 'failed' ? 'text-destructive' : log.status === 'success' ? 'text-success' : 'text-muted-foreground'}>{log.status}</span>
            {log.detail ? ` · ${log.detail}` : ''}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function WorkflowActivity({ workflowId, steps, editable }: { workflowId: string; steps: DraftStep[]; editable: boolean }) {
  const client = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const { data, isLoading, isError } = useQuery({
    queryKey: ['workflow-enrollments', workflowId],
    queryFn: async () => {
      const { data, error } = await supabase.from('workflow_enrollments')
        .select('id, lead_id, status, current_position, next_run_at, enrolled_at, finished_at, exit_reason, leads(first_name, last_name)')
        .eq('workflow_id', workflowId).order('enrolled_at', { ascending: false }).limit(200);
      if (error) throw error;
      return data as unknown as Enrollment[];
    },
  });
  const remove = async (id: string) => {
    setBusy(id);
    try {
      await callBuilder({ action: 'remove_enrollment', enrollment_id: id });
      toast.success('Removed from the workflow');
      await Promise.all([client.invalidateQueries({ queryKey: ['workflow-enrollments', workflowId] }), client.invalidateQueries({ queryKey: ['workflow-logs', id] }), client.invalidateQueries({ queryKey: ['workflow-counts'] })]);
    } catch (error) { toast.error((error as Error).message); } finally { setBusy(null); }
  };
  if (isLoading) return <p className="text-muted-foreground py-8">Loading…</p>;
  if (isError) return <p className="text-destructive py-8">Could not load the activity.</p>;
  if (!data?.length) return <p className="text-muted-foreground py-8">No leads have entered this workflow yet.</p>;
  return (
    <ul className="divide-y divide-border border-y border-border">
      {data.map(e => {
        const step = steps[e.current_position];
        const name = [e.leads?.first_name, e.leads?.last_name].filter(Boolean).join(' ') || 'Lead';
        return (
          <li key={e.id} className="py-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <Button variant="ghost" size="sm" className="-ml-2 gap-1 font-medium" aria-expanded={open === e.id} onClick={() => setOpen(open === e.id ? null : e.id)}>
                {open === e.id ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}{name}
              </Button>
              <Badge variant={tone(e.status)} className="capitalize">{e.status}</Badge>
              <span className="text-sm text-muted-foreground min-w-0 flex-1 break-words">
                {e.status === 'active'
                  ? <>Step {Math.min(e.current_position + 1, Math.max(steps.length, 1))}{step ? ` · ${STEP_LABELS[step.type]}` : ''} · next run {formatMelbourne(e.next_run_at)}</>
                  : <>{reasonLabel(e.exit_reason) || 'Finished'}{e.finished_at ? ` · ${formatMelbourne(e.finished_at)}` : ''}</>}
              </span>
              {e.status === 'active' && editable && (
                <Button variant="outline" size="sm" disabled={busy === e.id} onClick={() => remove(e.id)}><UserMinus className="w-4 h-4 mr-2" />Remove from workflow</Button>
              )}
            </div>
            {open === e.id && <div className="mt-3 pl-6"><p className="text-xs text-muted-foreground mb-2">Entered {formatMelbourne(e.enrolled_at)}</p><Logs enrollmentId={e.id} /></div>}
          </li>
        );
      })}
    </ul>
  );
}
