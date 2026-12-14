import { useEffect, useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { SAMPLE_TASKS } from '@/lib/sample-data';
import { TasksKanban } from '@/components/TasksKanban';
import { TasksDayStripView } from '@/components/TasksDayStripView';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { toast } from 'sonner';
import { format, isPast, isToday, isTomorrow } from 'date-fns';
import { Plus, Calendar, User, AlertTriangle, List, Columns, ChevronsUpDown, Check, UserPlus, CalendarDays, Search, X } from 'lucide-react';
import { useWipStatuses } from '@/hooks/useWipStatuses';
import { TaskActionsContext, TaskQuickActions, WorkflowPickList, formatTaskDay, type QuickActionTask, type StageOption, type TaskActions, type WorkflowOption } from '@/components/tasks/TaskQuickActions';
import { dueBucket, filterTasks, followUpDue, isDueTomorrow, matchesTriage, snoozeTarget, taskSegment, triageCounts, type SnoozeOption, type TaskSegment, type TriageFilter } from '@/lib/taskTriage';
import { AssigneePicker, AssigneeBadge, AssigneeFilter } from '@/components/AssigneePicker';
import { usePersistedState } from '@/hooks/usePersistedState';

type DueFilter = 'all' | 'overdue' | 'today' | 'tomorrow' | 'later' | 'no_date';

interface Task {
  id: string;
  lead_id: string | null;
  title: string;
  description: string | null;
  due_date: string | null;
  completed: boolean;
  completed_at: string | null;
  created_at: string;
  lead_name?: string;
  assigned_to?: string | null;
  sort_order?: number | null;
  lead_source?: string | null;
  lead_wip_status?: string | null;
  lead_broker_id?: string | null;
}

interface TasksPanelProps {
  leads: Array<{ id: string; first_name: string; last_name: string }>;
  onOpenLead?: (leadId: string, taskId?: string) => void;
  /** Moves a client to another stage through the CRM's own stage handler, so boards stay in step. */
  onMoveLeadStage?: (leadId: string, wipStatus: string) => Promise<void> | void;
  /** Called after a task is saved, so dashboards can refresh their task highlights. */
  onTasksChanged?: () => void;
}

function getTaskDueCategory(task: Task): DueFilter {
  if (!task.due_date) return 'no_date';
  const d = new Date(task.due_date);
  if (isToday(d)) return 'today';
  if (isTomorrow(d)) return 'tomorrow';
  if (isPast(d)) return 'overdue';
  return 'later';
}

const TRIAGE_CHIPS: { value: TriageFilter; label: string; tone: string }[] = [
  { value: 'all', label: 'All open', tone: '' },
  { value: 'overdue', label: 'Overdue', tone: 'text-destructive' },
  { value: 'today', label: 'Due Today', tone: 'text-amber-700' },
  { value: 'tomorrow', label: 'Tomorrow', tone: '' },
  { value: 'upcoming', label: 'Upcoming', tone: '' },
  { value: 'no_date', label: 'No Date', tone: '' },
  { value: 'completed', label: 'Completed', tone: 'text-emerald-700' },
];
const SEGMENTS: { value: TaskSegment | 'all'; label: string }[] = [
  { value: 'all', label: 'All' }, { value: 'acquire', label: 'Acquire' }, { value: 'mortgage', label: 'Mortgage' },
];
const PREVIEW_WORKFLOWS: WorkflowOption[] = [
  { id: 'preview-workflow-1', name: 'Margin Acquire — No Show', active: true },
  { id: 'preview-workflow-2', name: "Margin Acquire — Didn't Book Call", active: false },
];
const PREVIEW_STAGES: StageOption[] = [
  { name: 'meeting_booked', label: 'Meeting Booked', color: '#3b82f6' }, { name: 'no_show', label: 'No Show', color: '#ef4444' },
  { name: 'terms_sent', label: 'Terms Sent', color: '#0ea5e9' }, { name: 'pipeline', label: 'Pipeline', color: '#8b5cf6' },
  { name: 'rework', label: 'Rework', color: '#f59e0b' },
];
const EMPTY_TRIAGE = 'No tasks match these filters';

export function TasksPanel({ leads, onOpenLead, onMoveLeadStage, onTasksChanged }: TasksPanelProps) {
  const { user, isPreviewMode } = useAuth();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCompleted, setShowCompleted] = useState(false);
  const [viewMode, setViewMode] = usePersistedState<'list' | 'kanban' | 'day'>('crm.tasks.viewMode', 'day');
  const [dueFilter, setDueFilter] = usePersistedState<TriageFilter>('crm.tasks.triage', 'all');
  const [segment, setSegment] = usePersistedState<TaskSegment | 'all'>('crm.tasks.segment', 'all');
  const [search, setSearch] = useState('');
  const [clientFilter, setClientFilter] = useState('');
  const [clientFilterOpen, setClientFilterOpen] = useState(false);
  const [workflowTask, setWorkflowTask] = useState<Task | null>(null);
  const [previewEnrolled, setPreviewEnrolled] = useState<string[]>([]);
  const { statuses: wipStatuses } = useWipStatuses();
  const [assigneeFilter, setAssigneeFilter] = usePersistedState<string[]>('crm.tasks.assigneeFilterMulti', []);
  const [dialogOpen, setDialogOpen] = useState(false);

  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newLeadId, setNewLeadId] = useState('');
  const [newDueDate, setNewDueDate] = useState('');
  const [newAssignee, setNewAssignee] = useState<string | null>(user?.id ?? null);
  const [leadSearchOpen, setLeadSearchOpen] = useState(false);
  const [customClientName, setCustomClientName] = useState('');
  const [useCustomClient, setUseCustomClient] = useState(false);

  useEffect(() => {
    if (isPreviewMode) {
      setTasks(SAMPLE_TASKS as Task[]);
      setLoading(false);
      return;
    }
    fetchTasks();
  }, [isPreviewMode]);

  const fetchTasks = async () => {
    const { data } = await supabase
      .from('tasks')
      .select('*, leads(first_name, last_name, source, wip_status, broker_id)')
      .order('sort_order', { ascending: true, nullsFirst: false })
      .order('due_date', { ascending: true, nullsFirst: false });
    const mapped = (data || []).map((t: any) => ({
      ...t,
    lead_name: t.leads ? `${t.leads.first_name} ${t.leads.last_name}` : (t.lead_id ? 'Unknown' : 'Personal task'),
      lead_source: t.leads?.source ?? null,
      lead_wip_status: t.leads?.wip_status ?? null,
      lead_broker_id: t.leads?.broker_id ?? null,
    }));
    setTasks(mapped);
    setLoading(false);
  };

  const reorderTasks = async (orderedIds: string[]) => {
    setTasks(prev => prev.map(t => {
      const idx = orderedIds.indexOf(t.id);
      return idx >= 0 ? { ...t, sort_order: (idx + 1) * 10 } : t;
    }));
    if (isPreviewMode) return;
    await Promise.all(
      orderedIds.map((id, idx) =>
        supabase.from('tasks').update({ sort_order: (idx + 1) * 10 }).eq('id', id)
      )
    );
  };

  // Workflows this person can see, and which clients are already running in each.
  const { data: workflowData, refetch: refetchWorkflows } = useQuery({
    queryKey: ['task-workflows', user?.id],
    enabled: !isPreviewMode && !!user,
    queryFn: async () => {
      const [w, e] = await Promise.all([
        supabase.from('workflows').select('id, name, active, broker_id').order('name'),
        supabase.from('workflow_enrollments').select('workflow_id, lead_id').eq('status', 'active'),
      ]);
      if (w.error) throw w.error;
      if (e.error) throw e.error;
      return { workflows: (w.data ?? []) as WorkflowOption[], enrolled: (e.data ?? []).map(r => `${r.workflow_id}:${r.lead_id}`) };
    },
  });
  const enrolledKeys = useMemo(() => new Set(isPreviewMode ? previewEnrolled : workflowData?.enrolled ?? []), [isPreviewMode, previewEnrolled, workflowData]);
  const leadStages = useMemo<StageOption[]>(() => {
    const fromBoard = wipStatuses.filter(s => s.dashboard === 'leads').map(s => ({ name: s.name, label: s.label, color: s.color }));
    return fromBoard.length || !isPreviewMode ? fromBoard : PREVIEW_STAGES;
  }, [wipStatuses, isPreviewMode]);

  const setCompleted = async (task: Pick<Task, 'id'>, completed: boolean, quiet = false) => {
    const current = tasks.find(t => t.id === task.id);
    if (!current) return;
    const completed_at = completed ? new Date().toISOString() : null;
    if (!isPreviewMode) {
      const { error } = await supabase.from('tasks').update({ completed, completed_at }).eq('id', current.id);
      if (error) { toast.error('Could not update the task'); return; }
    }
    setTasks(prev => prev.map(t => t.id === current.id ? { ...t, completed, completed_at } : t));
    if (!isPreviewMode) onTasksChanged?.();
    if (quiet) return;
    if (!completed) { toast.success('Task reopened'); return; }
    const id = toast.success('Task completed', {
      duration: 8000,
      description: (
        <div className="space-y-2">
          {current.lead_id && <p>{current.lead_name}</p>}
          <div className="flex flex-wrap gap-2">
            {current.lead_id && (
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => { toast.dismiss(id); setWorkflowTask({ ...current, completed: true }); }}>Send to workflow</Button>
            )}
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => { toast.dismiss(id); addFollowUp(current); }}>Add follow-up (+2 days)</Button>
          </div>
        </div>
      ),
    });
  };
  const toggleComplete = (task: Task) => setCompleted(task, !task.completed);

  /** A copy of the task for the same client and assignee, due in two days. */
  const addFollowUp = async (task: Task) => {
    const due_date = followUpDue();
    if (isPreviewMode) {
      setTasks(prev => [{ ...task, id: `preview-${Date.now()}`, due_date, completed: false, completed_at: null, created_at: new Date().toISOString(), sort_order: null }, ...prev]);
      toast.success(`Follow-up added for ${formatTaskDay(due_date)} (preview)`);
      return;
    }
    const { error } = await supabase.from('tasks').insert({
      lead_id: task.lead_id, title: task.title, description: task.description, due_date, created_by: user!.id, assigned_to: task.assigned_to ?? null,
    });
    if (error) { toast.error('Could not add the follow-up'); return; }
    toast.success(`Follow-up added for ${formatTaskDay(due_date)}`);
    await fetchTasks();
    onTasksChanged?.();
  };

  const snooze = async (task: QuickActionTask, option: SnoozeOption) => {
    const due_date = snoozeTarget(option, task.due_date);
    if (!isPreviewMode) {
      const { error } = await supabase.from('tasks').update({ due_date }).eq('id', task.id);
      if (error) { toast.error('Could not move the task'); return; }
    }
    setTasks(prev => prev.map(t => t.id === task.id ? { ...t, due_date } : t));
    if (!isPreviewMode) onTasksChanged?.();
    toast.success(`Moved to ${formatTaskDay(due_date)}${isPreviewMode ? ' (preview)' : ''}`);
  };

  const enrol = async (task: QuickActionTask, workflow: WorkflowOption, alsoComplete: boolean) => {
    if (!task.lead_id) return;
    const who = task.lead_name || 'Client';
    if (isPreviewMode) {
      setPreviewEnrolled(prev => [...prev, `${workflow.id}:${task.lead_id}`]);
      toast.success(`${who} sent to ${workflow.name} (preview)`);
    } else {
      const { data, error } = await supabase.rpc('enroll_lead_in_workflow', { _workflow_id: workflow.id, _lead_id: task.lead_id });
      if (error) { toast.error(error.message || 'Could not send to the workflow'); return; }
      const result = (data ?? {}) as { enrolled?: boolean; reason?: string; message?: string };
      if (result.enrolled) toast.success(`${who} sent to ${workflow.name}`);
      else if (result.reason === 'already_active') toast.info(result.message ?? 'Already in this workflow');
      else { toast.error(result.message ?? 'Could not send to the workflow'); await refetchWorkflows(); return; }
      await refetchWorkflows();
    }
    if (alsoComplete) await setCompleted(task, true, true);
  };

  const moveStage = async (task: QuickActionTask, stage: StageOption) => {
    if (!task.lead_id) return;
    if (onMoveLeadStage) await onMoveLeadStage(task.lead_id, stage.name);
    else if (!isPreviewMode) {
      const { error } = await supabase.from('leads').update({ wip_status: stage.name }).eq('id', task.lead_id);
      if (error) { toast.error('Could not move the client'); return; }
      toast.success(`Moved to ${stage.label}`);
    }
    if (isPreviewMode) { setTasks(prev => prev.map(t => t.lead_id === task.lead_id ? { ...t, lead_wip_status: stage.name } : t)); return; }
    // Read back what was saved; the stage change may also have started a workflow.
    await Promise.all([fetchTasks(), refetchWorkflows()]);
  };

  const taskActions: TaskActions = {
    workflows: isPreviewMode ? PREVIEW_WORKFLOWS : workflowData?.workflows ?? [],
    isEnrolled: (workflowId, leadId) => enrolledKeys.has(`${workflowId}:${leadId}`),
    stages: leadStages,
    stageLabel: name => wipStatuses.find(s => s.name === name)?.label ?? leadStages.find(s => s.name === name)?.label ?? name.replace(/_/g, ' '),
    enrol, snooze, moveStage,
    complete: task => setCompleted(task, true),
  };

  const createTask = async () => {
    if (!newTitle.trim()) return;
    
    let leadId: string | null = newLeadId || null;
    let leadName = '';

    if (useCustomClient) {
      if (!customClientName.trim()) { toast.error('Enter a client name'); return; }
      const parts = customClientName.trim().split(/\s+/);
      const firstName = parts[0];
      const lastName = parts.slice(1).join(' ') || 'Unknown';

      if (isPreviewMode) {
        leadId = `preview-lead-${Date.now()}`;
        leadName = customClientName.trim();
      } else {
        // Create a new lead for this client
        const { data: newLead, error: leadError } = await supabase.from('leads').insert({
          first_name: firstName,
          last_name: lastName,
          opportunity_name: `${firstName} ${lastName}`.trim(),
          broker_id: user!.id,
          status: 'new',
          assigned_to: newAssignee,
        } as any).select('id').single();
        if (leadError || !newLead) { toast.error('Failed to create client'); return; }
        leadId = newLead.id;
        leadName = customClientName.trim();
      }
    } else {
      if (leadId) {
        const lead = leads.find(l => l.id === leadId);
        leadName = lead ? `${lead.first_name} ${lead.last_name}` : 'Unknown';
      } else {
        leadName = 'Personal task';
      }
    }

    if (isPreviewMode) {
      const fakeTask: Task = {
        id: `preview-${Date.now()}`,
        lead_id: leadId ?? null,
        title: newTitle.trim(),
        description: newDesc.trim() || null,
        due_date: newDueDate ? new Date(newDueDate).toISOString() : null,
        completed: false,
        completed_at: null,
        created_at: new Date().toISOString(),
        lead_name: leadName,
        assigned_to: newAssignee,
      };
      setTasks(prev => [fakeTask, ...prev]);
      toast.success('Task created (preview)');
    } else {
      const { error } = await supabase.from('tasks').insert({
        lead_id: leadId,
        title: newTitle.trim(),
        description: newDesc.trim() || null,
        due_date: newDueDate ? new Date(newDueDate).toISOString() : null,
        created_by: user!.id,
        assigned_to: newAssignee,
      });
      if (error) { toast.error('Failed to create task'); return; }
      toast.success('Task created');
      fetchTasks();
    }
    setNewTitle(''); setNewDesc(''); setNewLeadId(''); setNewDueDate('');
    setCustomClientName(''); setUseCustomClient(false);
    setNewAssignee(user?.id ?? null);
    setDialogOpen(false);
  };

  // Everything except the due-date chip, so the chip counts stay live as the other filters change.
  const filtered = useMemo(
    () => filterTasks(tasks, { search, assignees: assigneeFilter, clientId: clientFilter || null, segment }),
    [tasks, search, assigneeFilter, clientFilter, segment],
  );
  const dueCounts = useMemo(() => triageCounts(filtered), [filtered]);
  const clients = useMemo(() => {
    const seen = new Map<string, string>();
    tasks.forEach(t => { if (t.lead_id && !seen.has(t.lead_id)) seen.set(t.lead_id, t.lead_name || 'Unknown'); });
    return [...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [tasks]);

  const displayed = useMemo(() => {
    if (dueFilter === 'completed') return filtered.filter(t => t.completed);
    // Completed tasks join any chip when the Completed box is ticked.
    return filtered.filter(t => t.completed ? showCompleted : matchesTriage(t, dueFilter));
  }, [filtered, showCompleted, dueFilter]);
  const viewTasks = dueFilter === 'completed' ? displayed : displayed.filter(t => !t.completed);
  const filtersOn = !!search || !!clientFilter || segment !== 'all' || assigneeFilter.length > 0;

  if (loading) return <p className="text-muted-foreground text-center py-12">Loading tasks...</p>;

  return (
    <TaskActionsContext.Provider value={taskActions}>
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-3">
          <h2 className="text-lg font-semibold">Follow-up Tasks</h2>
          {dueCounts.overdue > 0 && (
            <span className="flex items-center gap-1 text-xs font-medium text-destructive bg-destructive/10 px-2 py-1 rounded-full">
              <AlertTriangle className="w-3 h-3" /> {dueCounts.overdue} overdue
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 max-w-full">
          <AssigneeFilter value={assigneeFilter} onChange={setAssigneeFilter} className="w-44 h-8 text-xs" />
          {/* View toggle */}
          <div className="flex items-center border rounded-md">
            <Button variant={viewMode === 'list' ? 'secondary' : 'ghost'} size="sm" className="h-8 px-2" onClick={() => setViewMode('list')} aria-label="List view" title="List view">
              <List className="w-4 h-4" />
            </Button>
            <Button variant={viewMode === 'kanban' ? 'secondary' : 'ghost'} size="sm" className="h-8 px-2" onClick={() => setViewMode('kanban')} aria-label="Board view" title="Board view">
              <Columns className="w-4 h-4" />
            </Button>
            <Button variant={viewMode === 'day' ? 'secondary' : 'ghost'} size="sm" className="h-8 px-2" onClick={() => setViewMode('day')} aria-label="Day view" title="My Day + week strip">
              <CalendarDays className="w-4 h-4" />
            </Button>
          </div>
          <label className="flex items-center gap-2 text-sm text-muted-foreground cursor-pointer">
            <Checkbox checked={showCompleted} onCheckedChange={(v) => setShowCompleted(v === true)} />
            Completed
          </label>
          <Dialog open={dialogOpen} onOpenChange={(o) => { setDialogOpen(o); if (o && !newAssignee) setNewAssignee(user?.id ?? null); }}>
            <DialogTrigger asChild>
              <Button size="sm"><Plus className="w-4 h-4 mr-1" /> New Task</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>Create Follow-up Task</DialogTitle></DialogHeader>
              <div className="space-y-4 pt-2">
                <div>
                  <Label>Lead (optional)</Label>
                  {useCustomClient ? (
                    <div className="space-y-2">
                      <Input
                        value={customClientName}
                        onChange={e => setCustomClientName(e.target.value)}
                        placeholder="Enter client name (e.g. John Smith)"
                        autoFocus
                      />
                      <Button variant="ghost" size="sm" className="text-xs h-7" onClick={() => { setUseCustomClient(false); setCustomClientName(''); }}>
                        ← Select existing lead instead
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <Popover open={leadSearchOpen} onOpenChange={setLeadSearchOpen}>
                        <PopoverTrigger asChild>
                          <Button variant="outline" role="combobox" className="w-full justify-between font-normal">
                            {newLeadId ? (() => { const l = leads.find(x => x.id === newLeadId); return l ? `${l.first_name} ${l.last_name}` : 'Select a lead...'; })() : 'No client — personal task'}
                            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
                          <Command>
                            <CommandInput placeholder="Search by name..." />
                            <CommandList>
                              <CommandEmpty>No leads found.</CommandEmpty>
                              <CommandGroup>
                                {newLeadId && (
                                  <CommandItem value="__clear__" onSelect={() => { setNewLeadId(''); setLeadSearchOpen(false); }}>
                                    <Check className="mr-2 h-4 w-4 opacity-0" />
                                    <span className="text-muted-foreground">Clear — no client</span>
                                  </CommandItem>
                                )}
                                {leads.map(l => (
                                  <CommandItem
                                    key={l.id}
                                    value={`${l.first_name} ${l.last_name}`}
                                    onSelect={() => { setNewLeadId(l.id); setLeadSearchOpen(false); }}
                                  >
                                    <Check className={`mr-2 h-4 w-4 ${newLeadId === l.id ? 'opacity-100' : 'opacity-0'}`} />
                                    {l.first_name} {l.last_name}
                                  </CommandItem>
                                ))}
                              </CommandGroup>
                            </CommandList>
                          </Command>
                        </PopoverContent>
                      </Popover>
                      <Button variant="ghost" size="sm" className="text-xs h-7 gap-1" onClick={() => { setUseCustomClient(true); setNewLeadId(''); }}>
                        <UserPlus className="w-3 h-3" /> Add new client
                      </Button>
                    </div>
                  )}
                </div>
                <div><Label>Task Title *</Label><Input value={newTitle} onChange={e => setNewTitle(e.target.value)} placeholder="e.g. Call back after 5pm" /></div>
                <div><Label>Description</Label><Textarea value={newDesc} onChange={e => setNewDesc(e.target.value)} placeholder="Optional details..." rows={2} /></div>
                <div><Label>Due Date</Label><Input type="date" value={newDueDate} onChange={e => setNewDueDate(e.target.value)} /></div>
                <div>
                  <Label>Assign To</Label>
                  <AssigneePicker value={newAssignee} onChange={setNewAssignee} />
                </div>
                <Button onClick={createTask} disabled={!newTitle.trim() || (useCustomClient && !customClientName.trim())} className="w-full">Create Task</Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* Triage bar: due-date chips with live counts, then search and filters */}
      <div className="flex items-center gap-1.5 flex-wrap" role="group" aria-label="Filter tasks by due date">
        {TRIAGE_CHIPS.map(chip => {
          const count = dueCounts[chip.value];
          const isActive = dueFilter === chip.value;
          return (
            <Button
              key={chip.value}
              variant={isActive ? 'secondary' : 'outline'}
              size="sm"
              aria-pressed={isActive}
              className={`h-8 text-xs gap-1.5 rounded-full ${!isActive && count > 0 ? chip.tone : ''}`}
              onClick={() => setDueFilter(chip.value)}
            >
              {chip.label}
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${
                isActive ? 'bg-background text-foreground' :
                chip.value === 'overdue' && count > 0 ? 'bg-destructive/10 text-destructive' :
                'bg-muted text-muted-foreground'
              }`}>
                {count}
              </span>
            </Button>
          );
        })}
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search tasks or clients..." aria-label="Search tasks" className="h-8 pl-8 text-xs" />
        </div>
        <Popover open={clientFilterOpen} onOpenChange={setClientFilterOpen}>
          <PopoverTrigger asChild>
            <Button variant="outline" role="combobox" aria-label="Filter by client" className="h-8 w-48 justify-between font-normal text-xs">
              <span className="inline-flex items-center gap-2 truncate"><User className="w-4 h-4 shrink-0" /><span className="truncate">{clients.find(c => c.id === clientFilter)?.name ?? 'All clients'}</span></span>
              <ChevronsUpDown className="w-3.5 h-3.5 opacity-50 shrink-0" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-64 p-0" align="start">
            <Command>
              <CommandInput placeholder="Search clients..." />
              <CommandList>
                <CommandEmpty>No clients with tasks.</CommandEmpty>
                <CommandGroup>
                  <CommandItem value="__all__ all clients" onSelect={() => { setClientFilter(''); setClientFilterOpen(false); }}>
                    <Check className={`mr-2 h-4 w-4 ${clientFilter ? 'opacity-0' : 'opacity-100'}`} />All clients
                  </CommandItem>
                  {clients.map(c => (
                    <CommandItem key={c.id} value={`${c.name} ${c.id}`} onSelect={() => { setClientFilter(c.id); setClientFilterOpen(false); }}>
                      <Check className={`mr-2 h-4 w-4 ${clientFilter === c.id ? 'opacity-100' : 'opacity-0'}`} />{c.name}
                    </CommandItem>
                  ))}
                </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
        <div className="flex items-center border rounded-md" role="group" aria-label="Acquire or Mortgage">
          {SEGMENTS.map(option => (
            <Button key={option.value} variant={segment === option.value ? 'secondary' : 'ghost'} size="sm" aria-pressed={segment === option.value}
              className="h-8 px-3 text-xs" onClick={() => setSegment(option.value)}>{option.label}</Button>
          ))}
        </div>
        {filtersOn && (
          <Button variant="ghost" size="sm" className="h-8 text-xs text-muted-foreground" onClick={() => { setSearch(''); setClientFilter(''); setSegment('all'); setAssigneeFilter([]); }}>
            <X className="w-3.5 h-3.5 mr-1" />Clear filters
          </Button>
        )}
      </div>

      {/* View */}
      {viewMode === 'day' ? (
        <TasksDayStripView tasks={viewTasks} onToggleComplete={toggleComplete} onOpenLead={onOpenLead} onReorder={reorderTasks} onTaskUpdated={() => { fetchTasks(); onTasksChanged?.(); }} />
      ) : viewMode === 'kanban' ? (
        <TasksKanban tasks={viewTasks} onToggleComplete={toggleComplete} onOpenLead={onOpenLead} />
      ) : (
        <>
          {displayed.length === 0 ? (
            <p className="text-muted-foreground text-center py-12">
              {filtersOn ? EMPTY_TRIAGE : dueFilter === 'all' ? 'No tasks yet — create one to get started' : `No ${TRIAGE_CHIPS.find(c => c.value === dueFilter)?.label.toLowerCase()} tasks`}
            </p>
          ) : (
            <div className="space-y-2">
              {displayed.map(task => {
                const bucket = dueBucket(task);
                const isOverdue = bucket === 'overdue';
                const isDueToday = bucket === 'today';
                const acquire = !!task.lead_id && taskSegment(task.lead_source) === 'acquire';
                return (
                  <Card key={task.id} className={`transition-opacity cursor-pointer hover:bg-muted/50 ${task.completed ? 'opacity-60' : ''} ${isOverdue ? 'border-destructive/50' : ''}`}
                    onClick={() => task.lead_id && onOpenLead?.(task.lead_id)}>
                    <CardContent className="py-3 px-4 flex items-start gap-3">
                      <div onClick={(e) => e.stopPropagation()}>
                        <Checkbox checked={task.completed} onCheckedChange={() => toggleComplete(task)} className="mt-1" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className={`font-medium text-sm ${task.completed ? 'line-through text-muted-foreground' : ''}`}>{task.title}</p>
                        {task.description && <p className="text-xs text-muted-foreground mt-0.5">{task.description}</p>}
                        <div className="flex items-center gap-3 mt-1.5 flex-wrap">
                          <span className="flex items-center gap-1 text-xs text-muted-foreground"><User className="w-3 h-3" /> {task.lead_name}</span>
                          {task.due_date && (
                            <span className={`flex items-center gap-1 text-xs ${isOverdue ? 'text-destructive font-medium' : isDueToday ? 'text-primary font-medium' : 'text-muted-foreground'}`}>
                              <Calendar className="w-3 h-3" />
                              {isOverdue ? 'Overdue — ' : isDueToday ? 'Today — ' : isDueTomorrow(task) ? 'Tomorrow — ' : ''}
                              {format(new Date(task.due_date), 'dd MMM')}
                            </span>
                          )}
                          {acquire && <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground border rounded px-1.5 py-0.5">Acquire</span>}
                          {task.lead_wip_status && <span className="text-xs text-muted-foreground">{taskActions.stageLabel(task.lead_wip_status)}</span>}
                        </div>
                      </div>
                      <TaskQuickActions task={task} />
                      <AssigneeBadge userId={task.assigned_to ?? null} />
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Opened from the "Send to workflow" action on the completed-task message */}
      <Dialog open={!!workflowTask} onOpenChange={o => { if (!o) setWorkflowTask(null); }}>
        <DialogContent className="max-w-md p-0 gap-0">
          <DialogHeader className="px-4 pt-4 pb-2"><DialogTitle className="text-base">Send to workflow</DialogTitle></DialogHeader>
          {workflowTask && <WorkflowPickList task={workflowTask} onDone={() => setWorkflowTask(null)} />}
        </DialogContent>
      </Dialog>
    </div>
    </TaskActionsContext.Provider>
  );
}

export { getTaskDueCategory };
export type { Task as TaskItem, DueFilter };
