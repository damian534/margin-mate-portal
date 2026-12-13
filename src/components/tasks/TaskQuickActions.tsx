import { createContext, useContext, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { AlarmClock, ArrowRightLeft, Check, CheckCircle2, Loader2, Zap } from 'lucide-react';
import { snoozeTarget, type SnoozeOption } from '@/lib/taskTriage';

export interface WorkflowOption { id: string; name: string; active: boolean; broker_id?: string | null }
export interface StageOption { name: string; label: string; color: string }
export interface QuickActionTask {
  id: string;
  lead_id: string | null;
  lead_name?: string;
  lead_broker_id?: string | null;
  lead_wip_status?: string | null;
  due_date: string | null;
  completed: boolean;
}

export interface TaskActions {
  workflows: WorkflowOption[];
  isEnrolled: (workflowId: string, leadId: string) => boolean;
  stages: StageOption[];
  stageLabel: (name: string) => string;
  enrol: (task: QuickActionTask, workflow: WorkflowOption, alsoComplete: boolean) => Promise<void>;
  snooze: (task: QuickActionTask, option: SnoozeOption) => void;
  moveStage: (task: QuickActionTask, stage: StageOption) => Promise<void>;
  complete: (task: QuickActionTask) => void;
}

export const TaskActionsContext = createContext<TaskActions | null>(null);

const SNOOZE_OPTIONS: { value: SnoozeOption; label: string }[] = [
  { value: 'plus_1_day', label: '+1 day' },
  { value: 'plus_3_days', label: '+3 days' },
  { value: 'next_monday', label: 'Next Monday' },
];
const dayFormat = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', weekday: 'short', day: 'numeric', month: 'short' });
export const formatTaskDay = (iso: string) => dayFormat.format(new Date(iso));

/** The list of workflows a task's client can be sent to. Used by the row button and by the "Send to workflow" toast action. */
export function WorkflowPickList({ task, onDone }: { task: QuickActionTask; onDone?: () => void }) {
  const actions = useContext(TaskActionsContext);
  const [alsoComplete, setAlsoComplete] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const options = useMemo(() => (actions?.workflows ?? [])
    .filter(w => !w.broker_id || !task.lead_broker_id || w.broker_id === task.lead_broker_id)
    .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name)), [actions?.workflows, task.lead_broker_id]);
  if (!actions || !task.lead_id) return null;
  const leadId = task.lead_id;

  const pick = async (workflow: WorkflowOption) => {
    if (busyId) return;
    setBusyId(workflow.id);
    try { await actions.enrol(task, workflow, alsoComplete && !task.completed); onDone?.(); } finally { setBusyId(null); }
  };

  return (
    <div>
      <Command>
        <CommandInput placeholder="Search workflows..." />
        <CommandList>
          <CommandEmpty>No workflows found.</CommandEmpty>
          <CommandGroup heading={task.lead_name ? `Send ${task.lead_name} to` : 'Send to workflow'}>
            {options.map(workflow => {
              const enrolled = actions.isEnrolled(workflow.id, leadId);
              return (
                <CommandItem key={workflow.id} value={workflow.name} disabled={enrolled || !workflow.active || !!busyId}
                  onSelect={() => pick(workflow)} className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 min-w-0">
                    {busyId === workflow.id ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : <Zap className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />}
                    <span className="truncate">{workflow.name}</span>
                  </span>
                  {enrolled
                    ? <Badge variant="secondary" className="shrink-0 text-[10px]">Already enrolled</Badge>
                    : workflow.active
                      ? <Badge variant="outline" className="shrink-0 text-[10px] border-emerald-200 bg-emerald-50 text-emerald-700">Active</Badge>
                      : <Badge variant="outline" className="shrink-0 text-[10px] text-muted-foreground">Off</Badge>}
                </CommandItem>
              );
            })}
          </CommandGroup>
        </CommandList>
      </Command>
      {options.length > 0 && options.every(w => !w.active) && (
        <p className="px-3 pt-2 text-xs text-muted-foreground">Every workflow is switched off. Switch one on in Workflows to send leads to it.</p>
      )}
      {!task.completed && (
        <label className="flex items-center gap-2 border-t px-3 py-2.5 mt-2 text-xs cursor-pointer">
          <Checkbox checked={alsoComplete} onCheckedChange={v => setAlsoComplete(v === true)} />
          Also mark task complete
        </label>
      )}
    </div>
  );
}

/** Inline actions for one task: send to workflow, snooze, move stage and complete. Renders nothing outside the Tasks section. */
export function TaskQuickActions({ task, className = '' }: { task: QuickActionTask; className?: string }) {
  const actions = useContext(TaskActionsContext);
  const [workflowOpen, setWorkflowOpen] = useState(false);
  const [stageOpen, setStageOpen] = useState(false);
  const [moving, setMoving] = useState(false);
  if (!actions) return null;
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const iconButton = 'h-7 w-7 text-muted-foreground hover:text-foreground';

  return (
    <div className={`flex items-center gap-0.5 ${className}`} onClick={stop}>
      {task.lead_id && (
        <Popover open={workflowOpen} onOpenChange={setWorkflowOpen}>
          <PopoverTrigger asChild>
            <Button type="button" variant="ghost" size="icon" className={iconButton} title="Send to workflow" aria-label="Send to workflow"><Zap className="w-4 h-4" /></Button>
          </PopoverTrigger>
          <PopoverContent className="w-80 p-0" align="end" onClick={stop}>
            <WorkflowPickList task={task} onDone={() => setWorkflowOpen(false)} />
          </PopoverContent>
        </Popover>
      )}
      {!task.completed && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="icon" className={iconButton} title="Snooze" aria-label="Snooze"><AlarmClock className="w-4 h-4" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onClick={stop}>
            <DropdownMenuLabel className="text-xs">Snooze until</DropdownMenuLabel>
            {SNOOZE_OPTIONS.map(option => (
              <DropdownMenuItem key={option.value} onSelect={() => actions.snooze(task, option.value)} className="flex items-center justify-between gap-6">
                <span>{option.label}</span>
                <span className="text-xs text-muted-foreground">{formatTaskDay(snoozeTarget(option.value, task.due_date))}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {task.lead_id && actions.stages.length > 0 && (
        <Popover open={stageOpen} onOpenChange={setStageOpen}>
          <PopoverTrigger asChild>
            <Button type="button" variant="ghost" size="icon" className={iconButton} title="Move stage" aria-label="Move stage" disabled={moving}>
              {moving ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRightLeft className="w-4 h-4" />}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-60 p-1.5" align="end" onClick={stop}>
            <p className="px-2 py-1.5 text-xs text-muted-foreground">
              {task.lead_wip_status ? <>Now in <span className="font-medium text-foreground">{actions.stageLabel(task.lead_wip_status)}</span>. Move to:</> : 'Move this client to:'}
            </p>
            {actions.stages.map(stage => {
              const current = task.lead_wip_status === stage.name;
              return (
                <button key={stage.name} type="button" disabled={current || moving}
                  onClick={async () => { setStageOpen(false); setMoving(true); try { await actions.moveStage(task, stage); } finally { setMoving(false); } }}
                  className="w-full flex items-center gap-2 rounded-sm px-2 py-1.5 text-sm text-left hover:bg-accent disabled:opacity-60 disabled:hover:bg-transparent">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: stage.color }} />
                  <span className="flex-1 truncate">{stage.label}</span>
                  {current && <Check className="w-3.5 h-3.5" />}
                </button>
              );
            })}
          </PopoverContent>
        </Popover>
      )}
      {!task.completed && (
        <Button type="button" variant="ghost" size="icon" className={`${iconButton} hover:text-emerald-600`} title="Complete task" aria-label="Complete task" onClick={() => actions.complete(task)}>
          <CheckCircle2 className="w-4 h-4" />
        </Button>
      )}
    </div>
  );
}
