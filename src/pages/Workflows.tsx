import { Fragment, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useLeadStatuses } from '@/hooks/useLeadStatuses';
import { useWipStatuses } from '@/hooks/useWipStatuses';
import { AppHeader } from '@/components/AppHeader';
import { AppSideNav } from '@/components/AppSideNav';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { ArrowDown, ArrowUp, CheckSquare, Clock, FlaskConical, GitBranch, LogOut, Mail, Pencil, Plus, Save, Trash2, Workflow, Zap, Flag } from 'lucide-react';
import { toast } from 'sonner';
import {
  EXIT_TYPES, formatMelbourne, STEP_TYPES, stepProblems, TRIGGER_TYPES, type DryRunRow, type ExitCondition, type StepType, type TriggerType,
} from '../../supabase/functions/_shared/workflowRules';
import { callBuilder, defaultConfig, EXIT_LABELS, newKey, STEP_LABELS, stepSummary, TRIGGER_LABELS, type Draft, type DraftStep, type Option } from '@/components/workflows/workflowApi';
import { StatusPicker, StepEditor } from '@/components/workflows/StepEditor';
import { WorkflowActivity } from '@/components/workflows/WorkflowActivity';

const STEP_ICONS: Record<StepType, typeof Mail> = { wait: Clock, email: Mail, condition: GitBranch, set_stage: Flag, create_task: CheckSquare };
type Row = Record<string, unknown>;
type Counts = Record<string, { active: number; completed: number; exited: number }>;

const toDraft = (w: Row): Draft => ({
  id: w.id as string, name: w.name as string, description: (w.description as string) ?? '', active: !!w.active,
  trigger_type: w.trigger_type as TriggerType, trigger_config: (w.trigger_config as Row) ?? {}, entry_filter: (w.entry_filter as Record<string, string>) ?? {},
  exit_conditions: (w.exit_conditions as ExitCondition[]) ?? [], allow_reentry: !!w.allow_reentry,
  steps: [...((w.workflow_steps as Row[]) ?? [])].sort((a, b) => Number(a.position) - Number(b.position))
    .map(s => ({ key: s.id as string, id: s.id as string, type: s.type as StepType, config: (s.config as Row) ?? {} })),
});
const blank = (): Draft => ({
  name: 'New workflow', description: '', active: false, trigger_type: 'lead_created', trigger_config: {}, entry_filter: {},
  exit_conditions: [{ type: 'opted_out' }], allow_reentry: false, steps: [],
});
const comparable = (d: Draft | null) => d ? JSON.stringify({ ...d, active: undefined, steps: d.steps.map(s => [s.id, s.type, s.config]) }) : '';

function AddStep({ onAdd, disabled }: { onAdd: (type: StepType) => void; disabled: boolean }) {
  return (
    <div className="flex flex-col items-center">
      <div className="w-px h-4 bg-border" />
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="outline" size="icon" className="h-7 w-7 rounded-full" disabled={disabled} aria-label="Add a step here"><Plus className="w-4 h-4" /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="center">
          {STEP_TYPES.map(type => { const Icon = STEP_ICONS[type]; return <DropdownMenuItem key={type} onClick={() => onAdd(type)}><Icon className="w-4 h-4 mr-2" />{STEP_LABELS[type]}</DropdownMenuItem>; })}
        </DropdownMenuContent>
      </DropdownMenu>
      <div className="w-px h-4 bg-border" />
    </div>
  );
}

export default function Workflows() {
  const { effectiveBrokerId, isPreviewMode, role } = useAuth();
  const editable = !isPreviewMode && ['broker', 'super_admin'].includes(role ?? '');
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('workflow');
  const tab = params.get('tab') === 'activity' ? 'activity' : 'builder';
  const { statuses } = useLeadStatuses();
  const { statuses: wipList } = useWipStatuses();
  const statusOptions: Option[] = useMemo(() => statuses.map(s => ({ name: s.name, label: s.label })), [statuses]);
  const wipOptions: Option[] = useMemo(() => wipList.map(s => ({ name: s.name, label: s.label })), [wipList]);
  const label = (name: string) => [...statusOptions, ...wipOptions].find(o => o.name === name)?.label ?? name;

  const list = useQuery({
    queryKey: ['workflows', effectiveBrokerId], enabled: !!effectiveBrokerId && !isPreviewMode,
    queryFn: async () => {
      const { data, error } = await supabase.from('workflows').select('*, workflow_steps(*)').eq('broker_id', effectiveBrokerId!).order('name');
      if (error) throw error;
      return (data as unknown as Row[]).map(toDraft);
    },
  });
  const counts = useQuery({
    queryKey: ['workflow-counts', effectiveBrokerId], enabled: !!effectiveBrokerId && !isPreviewMode,
    queryFn: async () => {
      const { data, error } = await supabase.from('workflow_enrollments').select('workflow_id, status').eq('broker_id', effectiveBrokerId!).limit(5000);
      if (error) throw error;
      const result: Counts = {};
      for (const row of data) {
        const entry = result[row.workflow_id] ??= { active: 0, completed: 0, exited: 0 };
        if (row.status === 'active') entry.active++; else if (row.status === 'completed') entry.completed++; else entry.exited++;
      }
      return result;
    },
  });
  const leads = useQuery({
    queryKey: ['workflow-leads', effectiveBrokerId], enabled: !!effectiveBrokerId && !isPreviewMode,
    queryFn: async () => {
      const { data, error } = await supabase.from('leads').select('id, first_name, last_name').eq('broker_id', effectiveBrokerId!).order('created_at', { ascending: false }).limit(100);
      if (error) throw error;
      return data;
    },
  });

  const [draft, setDraft] = useState<Draft | null>(null);
  const [saved, setSaved] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmOn, setConfirmOn] = useState(false);
  const [leadId, setLeadId] = useState('');
  const [rows, setRows] = useState<{ blocked: string | null; rows: DryRunRow[] } | null>(null);
  const dirty = comparable(draft) !== saved;

  // Load the chosen workflow into the editor; a new unsaved one has no id in the address.
  useEffect(() => {
    if (!selectedId) return;
    const found = list.data?.find(w => w.id === selectedId);
    if (found && draft?.id !== found.id) { setDraft(found); setSaved(comparable(found)); setEditing(null); setRows(null); }
  }, [selectedId, list.data, draft?.id]);

  const select = (id: string | null, nextTab = 'builder') => {
    if (dirty && !window.confirm('Discard your unsaved changes?')) return;
    if (!id) { const fresh = blank(); setDraft(fresh); setSaved(''); setEditing(null); setRows(null); }
    setParams(previous => { const next = new URLSearchParams(previous); if (id) next.set('workflow', id); else next.delete('workflow'); next.set('tab', nextTab); return next; });
  };
  const patch = (change: Partial<Draft>) => setDraft(d => d ? { ...d, ...change } : d);
  const setSteps = (steps: DraftStep[]) => patch({ steps });
  const addStep = (index: number, type: StepType) => {
    if (!draft) return;
    const step = { key: newKey(), type, config: defaultConfig(type, draft.name) };
    setSteps([...draft.steps.slice(0, index), step, ...draft.steps.slice(index)]);
    setEditing(step.key);
  };
  const move = (index: number, by: number) => {
    if (!draft) return;
    const steps = [...draft.steps];
    const [step] = steps.splice(index, 1);
    steps.splice(index + by, 0, step);
    setSteps(steps);
  };
  const refresh = () => Promise.all([client.invalidateQueries({ queryKey: ['workflows', effectiveBrokerId] }), client.invalidateQueries({ queryKey: ['workflow-counts', effectiveBrokerId] })]);

  const save = async () => {
    if (!draft || !effectiveBrokerId || !editable) return;
    if (!draft.name.trim()) { toast.error('Give the workflow a name'); return; }
    const problems = stepProblems(draft.steps);
    if (problems.length) { toast.error(problems[0]); return; }
    setBusy(true);
    try {
      const result = await callBuilder<{ id: string }>({
        action: 'save', id: draft.id, broker_id: effectiveBrokerId, name: draft.name, description: draft.description, trigger_type: draft.trigger_type,
        trigger_config: draft.trigger_config, entry_filter: draft.entry_filter, exit_conditions: draft.exit_conditions, allow_reentry: draft.allow_reentry,
        steps: draft.steps.map(s => ({ id: s.id, type: s.type, config: s.config })),
      });
      setDraft(null); setSaved('');
      await refresh();
      setParams(previous => { const next = new URLSearchParams(previous); next.set('workflow', result.id); return next; });
      toast.success('Workflow saved');
    } catch (error) { toast.error((error as Error).message); } finally { setBusy(false); }
  };
  const setActive = async (active: boolean) => {
    if (!draft?.id) return;
    setBusy(true);
    try {
      await callBuilder({ action: 'set_active', workflow_id: draft.id, active });
      patch({ active });
      await refresh();
      toast.success(active ? 'Workflow switched on' : 'Workflow paused');
    } catch (error) { toast.error((error as Error).message); } finally { setBusy(false); setConfirmOn(false); }
  };
  const remove = async () => {
    if (!draft?.id || !window.confirm('Delete this workflow?')) return;
    setBusy(true);
    try {
      await callBuilder({ action: 'delete', workflow_id: draft.id });
      setDraft(null); setSaved('');
      setParams(previous => { const next = new URLSearchParams(previous); next.delete('workflow'); return next; });
      await refresh();
      toast.success('Workflow deleted');
    } catch (error) { toast.error((error as Error).message); } finally { setBusy(false); }
  };
  const check = async () => {
    if (!draft?.id || !leadId) return;
    setBusy(true);
    try {
      setRows(await callBuilder<{ blocked: string | null; rows: DryRunRow[] }>({ action: 'dry_run', workflow_id: draft.id, lead_id: leadId }));
    } catch (error) { toast.error((error as Error).message); } finally { setBusy(false); }
  };

  const exitOn = (type: ExitCondition['type']) => draft?.exit_conditions.find(c => c.type === type);
  const toggleExit = (type: ExitCondition['type'], on: boolean) => draft && patch({
    exit_conditions: on ? [...draft.exit_conditions, type === 'status_in' ? { type, values: [] } : { type }] : draft.exit_conditions.filter(c => c.type !== type),
  });
  const config = draft?.trigger_config ?? {};
  const emailCount = draft?.steps.filter(s => s.type === 'email').length ?? 0;

  return (
    <div className="min-h-screen bg-background"><AppHeader /><div className="flex"><div className="hidden lg:block"><AppSideNav /></div>
      <main className="ff-paper leads-paper min-h-screen min-w-0 flex-1 p-4 md:p-8 space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div><h1 className="text-2xl font-semibold flex items-center gap-2"><Workflow className="w-6 h-6 text-primary" />Workflows</h1>
            <p className="text-sm text-muted-foreground mt-1">Automatic email follow-up for leads. Nothing is sent until a workflow is switched on.</p></div>
          <Button onClick={() => select(null)} disabled={!editable}><Plus className="w-4 h-4 mr-2" />New workflow</Button>
        </header>
        {isPreviewMode && <p className="text-sm text-muted-foreground">Workflows are not shown in preview mode.</p>}
        <div className="grid xl:grid-cols-[300px_minmax(0,1fr)] gap-8">
          <aside className="space-y-2">
            {list.isLoading ? <p className="text-muted-foreground">Loading…</p> : list.isError ? <p className="text-destructive text-sm">Could not load workflows.</p>
              : list.data?.length ? list.data.map(w => {
                const c = counts.data?.[w.id!] ?? { active: 0, completed: 0, exited: 0 };
                return (
                  <button key={w.id} type="button" onClick={() => select(w.id!)} aria-current={draft?.id === w.id}
                    className={`w-full text-left rounded-lg border p-3 space-y-2 transition-colors ${draft?.id === w.id ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50'}`}>
                    <span className="flex items-start justify-between gap-2"><span className="font-medium text-sm break-words">{w.name}</span>
                      <Badge variant={w.active ? 'default' : 'secondary'} className={w.active ? 'bg-success text-success-foreground hover:bg-success' : ''}>{w.active ? 'Active' : 'Paused'}</Badge></span>
                    <span className="block text-xs text-muted-foreground">{TRIGGER_LABELS[w.trigger_type]}</span>
                    <span className="block text-xs text-muted-foreground">{c.active} active · {c.completed} completed · {c.exited} exited</span>
                  </button>
                );
              }) : <p className="text-sm text-muted-foreground py-4">No workflows yet.</p>}
          </aside>

          {!draft ? <div className="py-16 text-center text-muted-foreground"><Workflow className="w-8 h-8 mx-auto mb-4" /><p>Select a workflow or create a new one.</p></div> : (
            <section className="min-w-0 space-y-6">
              <div className="flex flex-wrap items-end gap-4 border-b border-border pb-5">
                <div className="space-y-2 flex-1 min-w-[220px]"><Label htmlFor="workflow-name">Workflow name</Label>
                  <Input id="workflow-name" value={draft.name} maxLength={120} disabled={!editable} onChange={e => patch({ name: e.target.value })} /></div>
                <div className="flex items-center gap-2 pb-2">
                  <Switch id="workflow-active" checked={draft.active} disabled={!editable || busy || !draft.id || dirty}
                    onCheckedChange={on => on ? setConfirmOn(true) : setActive(false)} />
                  <Label htmlFor="workflow-active">{draft.active ? 'Active' : 'Paused'}</Label>
                </div>
                <Button onClick={save} disabled={!editable || busy || !dirty}><Save className="w-4 h-4 mr-2" />{busy ? 'Working…' : 'Save'}</Button>
                {draft.id && <Button variant="outline" size="icon" aria-label="Delete workflow" disabled={!editable || busy} onClick={remove}><Trash2 className="w-4 h-4" /></Button>}
              </div>
              {!editable && <p className="text-sm text-muted-foreground">You can view workflows. Only the broker or an administrator can change them.</p>}
              {editable && dirty && draft.id && <p className="text-sm text-muted-foreground">Save your changes before switching this workflow on or testing it with a lead.</p>}

              <Tabs value={tab} onValueChange={value => setParams(previous => { const next = new URLSearchParams(previous); next.set('tab', value); return next; })}>
                <TabsList><TabsTrigger value="builder">Builder</TabsTrigger><TabsTrigger value="activity" disabled={!draft.id}>Activity</TabsTrigger></TabsList>

                <TabsContent value="builder" className="mt-6">
                  <div className="max-w-4xl mx-auto">
                    <article className="rounded-lg border border-border p-5 space-y-4">
                      <div className="flex items-center gap-3"><span className="w-9 h-9 rounded-full bg-primary/10 text-primary flex items-center justify-center"><Zap className="w-4 h-4" /></span>
                        <div><p className="text-xs uppercase tracking-wide text-muted-foreground">Trigger</p><h2 className="font-medium">{TRIGGER_LABELS[draft.trigger_type]}</h2></div></div>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-2"><Label>Start when</Label>
                          <Select disabled={!editable} value={draft.trigger_type} onValueChange={v => patch({ trigger_type: v as TriggerType, trigger_config: v === 'inactivity' ? { statuses: [], days: 14 } : v === 'booking_canceled' ? { events: ['canceled', 'no_show'] } : {} })}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>{TRIGGER_TYPES.map(t => <SelectItem key={t} value={t}>{TRIGGER_LABELS[t]}</SelectItem>)}</SelectContent>
                          </Select></div>
                        <div className="space-y-2"><Label htmlFor="entry-source">Only leads from this source</Label>
                          <Input id="entry-source" placeholder="Any source" disabled={!editable} value={draft.entry_filter.source ?? ''}
                            onChange={e => { const { source: _old, ...rest } = draft.entry_filter; patch({ entry_filter: e.target.value ? { ...rest, source: e.target.value } : rest }); }} /></div>
                      </div>
                      {draft.trigger_type === 'stage_changed' && (
                        <div className="grid gap-4 sm:grid-cols-2">
                          {([['to_status', 'Lead status becomes', statusOptions], ['to_wip_status', 'Deal stage becomes', wipOptions]] as const).map(([key, title, options]) => (
                            <div key={key} className="space-y-2"><Label>{title}</Label>
                              <Select disabled={!editable} value={String(config[key] ?? 'any')} onValueChange={v => { const { [key]: _old, ...rest } = config; patch({ trigger_config: v === 'any' ? rest : { ...rest, [key]: v } }); }}>
                                <SelectTrigger><SelectValue /></SelectTrigger>
                                <SelectContent><SelectItem value="any">Any</SelectItem>{options.map(o => <SelectItem key={o.name} value={o.name}>{o.label}</SelectItem>)}</SelectContent>
                              </Select></div>
                          ))}
                        </div>
                      )}
                      {draft.trigger_type === 'booking_canceled' && (
                        <div className="flex flex-wrap gap-5">
                          {([['canceled', 'The client cancels in Calendly'], ['no_show', 'A broker marks a no-show']] as const).map(([event, title]) => {
                            const events = (config.events as string[]) ?? ['canceled', 'no_show'];
                            return <label key={event} className="flex items-center gap-2 text-sm"><Checkbox disabled={!editable} checked={events.includes(event)}
                              onCheckedChange={on => patch({ trigger_config: { events: on === true ? [...events, event] : events.filter(e => e !== event) } })} />{title}</label>;
                          })}
                        </div>
                      )}
                      {draft.trigger_type === 'inactivity' && (
                        <div className="space-y-4">
                          <div className="flex flex-wrap items-end gap-3"><div className="space-y-2"><Label htmlFor="quiet-days">Days with no activity</Label>
                            <Input id="quiet-days" type="number" min={1} className="w-28" disabled={!editable} value={Number(config.days) || 14} onChange={e => patch({ trigger_config: { ...config, days: Number(e.target.value) || 1 } })} /></div>
                            <p className="text-sm text-muted-foreground pb-2">No emails, calls, notes, tasks or stage changes. Checked hourly, for leads still on the Leads board.</p></div>
                          <div className="space-y-2"><Label>While the lead status is</Label>
                            <StatusPicker options={statusOptions} values={(config.statuses as string[]) ?? []} disabled={!editable} onChange={values => patch({ trigger_config: { ...config, statuses: values } })} /></div>
                        </div>
                      )}
                      <label className="flex items-center gap-2 text-sm"><Checkbox disabled={!editable} checked={draft.allow_reentry} onCheckedChange={on => patch({ allow_reentry: on === true })} />A lead can go through this workflow more than once</label>
                      <div className="space-y-2"><Label htmlFor="workflow-description">Notes (optional)</Label>
                        <Textarea id="workflow-description" rows={2} maxLength={500} disabled={!editable} value={draft.description} onChange={e => patch({ description: e.target.value })} /></div>
                    </article>

                    <AddStep disabled={!editable} onAdd={type => addStep(0, type)} />
                    {draft.steps.map((step, index) => {
                      const Icon = STEP_ICONS[step.type];
                      const open = editing === step.key;
                      return (
                        <Fragment key={step.key}>
                          <article className={`rounded-lg border p-4 md:p-5 ${open ? 'border-primary' : 'border-border'}`} data-testid="workflow-step">
                            <div className="flex items-start gap-3">
                              <span className="w-9 h-9 shrink-0 rounded-full bg-muted flex items-center justify-center"><Icon className="w-4 h-4" /></span>
                              <div className="min-w-0 flex-1"><p className="text-xs uppercase tracking-wide text-muted-foreground">{index + 1} · {STEP_LABELS[step.type]}</p>
                                <h3 className="font-medium break-words">{stepSummary(step, label)}</h3></div>
                              <div className="flex shrink-0">
                                <Button variant="ghost" size="icon" aria-label="Move step up" disabled={!editable || index === 0} onClick={() => move(index, -1)}><ArrowUp className="w-4 h-4" /></Button>
                                <Button variant="ghost" size="icon" aria-label="Move step down" disabled={!editable || index === draft.steps.length - 1} onClick={() => move(index, 1)}><ArrowDown className="w-4 h-4" /></Button>
                                <Button variant="ghost" size="icon" aria-label={open ? 'Close step' : 'Edit step'} aria-expanded={open} onClick={() => setEditing(open ? null : step.key)}><Pencil className="w-4 h-4" /></Button>
                                <Button variant="ghost" size="icon" aria-label="Delete step" disabled={!editable} onClick={() => setSteps(draft.steps.filter(s => s.key !== step.key))}><Trash2 className="w-4 h-4" /></Button>
                              </div>
                            </div>
                            {open && <div className="mt-5 pt-5 border-t border-border">
                              <StepEditor step={step} editable={editable} statuses={statusOptions} wipStatuses={wipOptions} brokerId={effectiveBrokerId} workflowName={draft.name} entryFilter={draft.entry_filter}
                                onChange={next => setSteps(draft.steps.map(s => s.key === step.key ? { ...s, config: next } : s))} /></div>}
                          </article>
                          <AddStep disabled={!editable} onAdd={type => addStep(index + 1, type)} />
                        </Fragment>
                      );
                    })}

                    <article className="rounded-lg border border-border p-5 space-y-4">
                      <div className="flex items-center gap-3"><span className="w-9 h-9 rounded-full bg-muted flex items-center justify-center"><LogOut className="w-4 h-4" /></span>
                        <div><p className="text-xs uppercase tracking-wide text-muted-foreground">Exit conditions</p><h2 className="font-medium">A lead leaves the workflow as soon as</h2></div></div>
                      <div className="space-y-3">
                        {EXIT_TYPES.map(type => (
                          <div key={type} className="space-y-2">
                            <label className="flex items-center gap-2 text-sm"><Checkbox disabled={!editable} checked={!!exitOn(type)} onCheckedChange={on => toggleExit(type, on === true)} />{EXIT_LABELS[type]}</label>
                            {type === 'status_in' && exitOn(type) && <div className="pl-6"><StatusPicker options={statusOptions} values={exitOn(type)?.values ?? []} disabled={!editable}
                              onChange={values => patch({ exit_conditions: draft.exit_conditions.map(c => c.type === 'status_in' ? { ...c, values } : c) })} /></div>}
                          </div>
                        ))}
                      </div>
                      <p className="text-xs text-muted-foreground">Checked before every step. Anyone who has unsubscribed or opted out of email is never emailed, whatever is ticked here.</p>
                    </article>

                    <section className="mt-8 border-t border-border pt-6 space-y-4">
                      <h2 className="font-medium">Dry run on a lead — nothing is sent or changed</h2>
                      <div className="flex flex-wrap gap-2">
                        <Select value={leadId} onValueChange={setLeadId}><SelectTrigger className="w-full sm:w-72" aria-label="Lead for the dry run"><SelectValue placeholder="Choose a lead" /></SelectTrigger>
                          <SelectContent>{leads.data?.map(l => <SelectItem key={l.id} value={l.id}>{l.first_name} {l.last_name}</SelectItem>)}</SelectContent></Select>
                        <Button variant="outline" disabled={!editable || busy || !draft.id || dirty || !leadId} onClick={check}><FlaskConical className="w-4 h-4 mr-2" />Run dry run</Button>
                      </div>
                      {rows && <div className="space-y-3">
                        {rows.blocked && <p className="text-sm text-warning">{rows.blocked}. This lead would leave the workflow without any email.</p>}
                        <ol className="space-y-3">{rows.rows.map((row, index) => (
                          <li key={index} className="border-l-2 border-border pl-4 space-y-1">
                            <p className="text-sm"><span className="font-medium">{row.position >= 0 && row.position < draft.steps.length ? `${row.position + 1}. ` : ''}{STEP_LABELS[row.type as StepType] ?? (row.type === 'end' ? 'End' : 'Trigger')}</span>
                              <span className="text-muted-foreground"> · {row.status === 'would_run' ? 'would run' : row.status === 'exit' ? 'exit' : row.status}{row.at ? ` · ${formatMelbourne(row.at)}` : ''}</span></p>
                            <p className="text-sm text-muted-foreground break-words">{row.detail}</p>
                            {row.subject && <p className="text-sm font-medium break-words">{row.subject}</p>}
                            {row.body && <p className="text-sm whitespace-pre-wrap break-words">{row.body}</p>}
                          </li>))}</ol>
                      </div>}
                    </section>
                  </div>
                </TabsContent>

                <TabsContent value="activity" className="mt-6">{draft.id && <WorkflowActivity workflowId={draft.id} steps={draft.steps} editable={editable} />}</TabsContent>
              </Tabs>
            </section>
          )}
        </div>

        <AlertDialog open={confirmOn} onOpenChange={setConfirmOn}>
          <AlertDialogContent>
            <AlertDialogHeader><AlertDialogTitle>Switch on "{draft?.name}"?</AlertDialogTitle>
              <AlertDialogDescription>Once this is on, leads that match its trigger will be entered automatically and will receive its {emailCount} email{emailCount === 1 ? '' : 's'} at the times you set. You can pause it at any time.</AlertDialogDescription></AlertDialogHeader>
            <AlertDialogFooter><AlertDialogCancel>Keep paused</AlertDialogCancel><AlertDialogAction disabled={busy} onClick={event => { event.preventDefault(); void setActive(true); }}>Switch on</AlertDialogAction></AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </main>
    </div></div>
  );
}
