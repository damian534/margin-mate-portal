import { useEffect, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { AmountEdit, ConfirmChange, QuickNote, QuickTask, SettledDate, StageControl, type Dirty } from '@/components/settlements/PanelEdits';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, CheckCircle2, LocateFixed, Mail, Phone, X } from 'lucide-react';
import { Sheet, SheetClose, SheetDescription, SheetOverlay, SheetPortal, SheetTitle } from '@/components/ui/sheet';
import * as SheetPrimitive from '@radix-ui/react-dialog';
import { Button } from '@/components/ui/button';
import { FF } from '@/lib/ffLook';
import { useWhiteboard } from '@/hooks/useWhiteboard';
import type { whiteboardApi } from '@/lib/whiteboardApi';
import { ProjectedDate } from '@/components/settlements/DateEdit';
import { MarkSettled } from '@/components/settlements/MarkSettled';
import { StatusChip } from '@/components/settlements/TopPanels';
import { FactFindStateBadge, useDealFactFindStates } from '@/components/standalone-fact-find/DealFactFindBadge';
import { SendClientEmailButton } from '@/components/ConnectEmailComposer';
import { money, shortDate, todayIso, type WbRow } from '@/lib/whiteboard';
import { DEAL_PARAM, NOTES_SHOWN, ROW_PARAM, docSummary, fullDealPath, isPlainClick, loadDealPanel, noteWhen, panelRow, panelTarget, panelWrites, plainNote, taskSummary, type DealPanelData } from '@/lib/dealPanel';

type Patch = Record<string, string | null>;
/** Opens and closes the deal panel through the page address, leaving every other setting (tab, period, filters, search) as it is. */
export function useDealPanel() {
  const [params, setParams] = useSearchParams();
  const patch = (changes: Patch) => setParams(prev => { const next = new URLSearchParams(prev); for (const [key, value] of Object.entries(changes)) { if (value) next.set(key, value); else next.delete(key); } return next; }, { replace: true });
  return { params, sample: params.get('preview') === 'true', open: (row: WbRow) => patch(panelTarget(row)), close: () => patch({ [DEAL_PARAM]: null, [ROW_PARAM]: null }), patch };
}

/**
 * A loan's name wherever Settlements lists it. A plain click opens the deal in the side panel. For a loan with a deal it is a
 * real link to the full deal, so a middle, Ctrl or Cmd click opens the full deal in a new tab.
 */
export function DealName({ row, className = '', testId = 'deal-name' }: { row: WbRow; className?: string; testId?: string }) {
  const panel = useDealPanel();
  const look = `text-left hover:underline underline-offset-4 focus-visible:outline-none focus-visible:underline ${className}`;
  if (!row.leadId) return <button type="button" data-testid={testId} className={look} title={`${row.name} — entered by hand: open its settlement details`} onClick={event => { event.stopPropagation(); panel.open(row); }}>{row.name}</button>;
  return <Link to={fullDealPath(row.leadId, panel.sample)} data-testid={testId} className={look} title={`Open the deal for ${row.name} beside Settlements (Ctrl or middle click: full deal in a new tab)`}
    onClick={event => { event.stopPropagation(); if (!isPlainClick(event)) return; event.preventDefault(); panel.open(row); }} onAuxClick={event => event.stopPropagation()}>{row.name}</Link>;
}

function Card({ title, testId, aside, children }: { title: string; testId: string; aside?: ReactNode; children: ReactNode }) {
  return <section aria-label={title} data-testid={testId} className="ff-card p-4 space-y-2.5"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className={FF.columnTitle}>{title}</h3>{aside}</div>{children}</section>;
}
function Facts({ items }: { items: [string, ReactNode][] }) {
  return <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">{items.map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-[11px] font-semibold text-muted-foreground">{label}</dt><dd className="text-sm break-words">{value || '—'}</dd></div>)}</dl>;
}
const Quiet = ({ children }: { children: ReactNode }) => <p className={FF.meta}>{children}</p>;

/** What only the deal itself knows: its splits, contact details, fact find, documents, tasks and timeline. */
interface QuickActions { note: (text: string) => Promise<string | null>; task: (title: string, due: string | null) => Promise<string | null>; complete: (taskId: string) => Promise<string | null>; onDirty: Dirty }
function DealSections({ row, data, today, sample, actions }: { row: WbRow; data: DealPanelData; today: string; sample: boolean; actions: QuickActions }) {
  const [finishing, setFinishing] = useState<string | null>(null);
  const finish = async (taskId: string) => { if (finishing) return; setFinishing(taskId); const failed = await actions.complete(taskId); setFinishing(null); if (failed) toast.error(failed); };
  const factFind = useDealFactFindStates()?.get(row.leadId || '');
  const lead = data.lead; const docs = docSummary(data.docs); const tasks = taskSummary(data.tasks, today);
  if (!lead) return <p className={FF.empty} data-testid="deal-missing">This deal could not be read. Use “Open full deal” to see it.</p>;
  const clientName = `${lead.first_name || ''} ${lead.last_name || ''}`.trim() || row.name;
  return <>
    <Card title="Loan" testId="panel-loan">
      <Facts items={[['Loan amount on the deal', lead.loan_amount ? money(lead.loan_amount) : null], ['Application type', row.applicationType], ['Lender', row.lender], ['Application reference', lead.application_reference], ['Security address', row.address], ['Lodged / approved', lead.lodged_date || lead.approved_date ? `${shortDate(lead.lodged_date)} / ${shortDate(lead.approved_date)}` : null]]} />
      {data.splits.length > 0 && <div className="overflow-auto rounded-md border border-border" data-testid="panel-splits"><table className="w-full border-separate border-spacing-0 text-xs">
        <thead><tr>{['Split', 'Lender', 'Security address', 'App ID', 'Settled'].map((h, i) => <th key={h} scope="col" className={`border-b border-border bg-muted px-2 py-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground ${i === 0 ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
        <tbody>{data.splits.map(s => <tr key={s.id} data-testid="panel-split"><td className="border-b border-border px-2 py-1.5 text-right font-semibold tabular-nums whitespace-nowrap">{s.amount ? money(Number(s.amount)) : '—'}</td><td className="border-b border-border px-2 py-1.5">{s.lender || '—'}</td><td className="border-b border-border px-2 py-1.5">{s.security_address || '—'}</td><td className="border-b border-border px-2 py-1.5">{s.application_id || '—'}</td><td className="border-b border-border px-2 py-1.5 whitespace-nowrap tabular-nums">{s.settled ? shortDate(s.settled_date) : '—'}</td></tr>)}</tbody>
      </table></div>}
    </Card>
    <Card title="Client" testId="panel-client" aside={!sample && lead.email ? <SendClientEmailButton leadId={lead.id} clientName={clientName} className="h-8 gap-1.5" /> : undefined}>
      <Facts items={[
        ['Client', clientName], ['Also applying', data.coApplicants.join(', ')],
        ['Email', lead.email ? <a className="inline-flex items-center gap-1 underline underline-offset-4" href={`mailto:${lead.email}`}><Mail className="h-3 w-3" aria-hidden />{lead.email}</a> : null],
        ['Phone', lead.phone ? <a className="inline-flex items-center gap-1 underline underline-offset-4" href={`tel:${lead.phone.replace(/\s+/g, '')}`}><Phone className="h-3 w-3" aria-hidden />{lead.phone}</a> : null],
      ]} />
    </Card>
    <Card title="Fact find and documents" testId="panel-docs">
      <div className="flex flex-wrap items-center gap-2 text-sm"><span className="text-[11px] font-semibold text-muted-foreground">Fact find</span>{factFind ? <FactFindStateBadge state={factFind} /> : <span className={FF.meta} data-testid="panel-no-fact-find">Not set up on this deal.</span>}</div>
      {docs.total ? <div className="flex flex-wrap items-center gap-1.5" data-testid="panel-doc-summary"><span className="text-[11px] font-semibold text-muted-foreground">Documents</span>
        <span className={`${FF.chip} ${FF.green}`}>{docs.approved} approved</span>{docs.uploaded > 0 && <span className={`${FF.chip} ${FF.neutral}`}>{docs.uploaded} uploaded, to review</span>}{docs.pending > 0 && <span className={`${FF.chip} ${FF.amber}`}>{docs.pending} waiting on client</span>}{docs.rejected > 0 && <span className={`${FF.chip} ${FF.red}`}>{docs.rejected} flagged</span>}<span className={FF.meta}>of {docs.total} requested</span></div>
        : <Quiet>No documents have been requested on this deal.</Quiet>}
    </Card>
    <Card title="Open tasks" testId="panel-tasks" aside={<span className={FF.count}>{tasks.open.length}</span>}>
      {tasks.open.length ? <ul className="divide-y divide-border text-sm">{tasks.open.map(t => <li key={t.id} data-testid="panel-task" className="flex flex-wrap items-center justify-between gap-2 py-1.5"><span className="min-w-0 break-words">{t.title}</span><span className="flex shrink-0 items-center gap-1.5 text-xs tabular-nums">{t.overdue && <span className={`${FF.chip} ${FF.red} mr-1.5`}>Overdue</span>}{t.day ? shortDate(t.day) : 'No due date'}<Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs" disabled={!!finishing} data-testid="task-done" aria-label={`Mark the task “${t.title}” as done`} onClick={() => void finish(t.id)}>{finishing === t.id ? 'Saving…' : 'Done'}</Button></span></li>)}</ul> : <Quiet>No open tasks.</Quiet>}
      <QuickTask onAdd={actions.task} onDirty={actions.onDirty} />
      {tasks.done > 0 && <Quiet>{tasks.done} completed {tasks.done === 1 ? 'task is' : 'tasks are'} on the full deal.</Quiet>}
    </Card>
    <Card title="Recent timeline" testId="panel-timeline">
      <QuickNote onAdd={actions.note} onDirty={actions.onDirty} />
      {data.notes.length ? <ol className="space-y-2.5">{data.notes.map(n => <li key={n.id} data-testid="panel-note" className="border-l-2 border-border pl-3"><p className="text-[11px] text-muted-foreground">{noteWhen(n.created_at)}{n.author_id && data.authors[n.author_id] ? ` · ${data.authors[n.author_id]}` : ''}</p><p className="whitespace-pre-wrap break-words text-sm line-clamp-6">{plainNote(n.content)}</p></li>)}</ol> : <Quiet>Nothing on the timeline yet.</Quiet>}
      {data.notes.length >= NOTES_SHOWN && <Quiet>Showing the latest {NOTES_SHOWN}. The whole timeline is on the full deal.</Quiet>}
    </Card>
  </>;
}

/**
 * The deal beside Settlements: a right-hand panel over the page, opened from any loan's name. Settlements itself stays as it
 * was underneath. From here a deal's stage, projected and settled dates and loan amount are changed, it is marked settled or Lost or taken back out of Settled, and notes and tasks are added — each a save to the deal itself. Lender, broker and the rest are read-only.
 */
export function DealPanel({ api, today = todayIso(), load = loadDealPanel }: { api?: typeof whiteboardApi; today?: string; load?: typeof loadDealPanel }) {
  const wb = useWhiteboard(api, today);
  const { user } = useAuth();
  const [dirty, setDirty] = useState<Record<string, boolean>>({});
  const [losing, setLosing] = useState(false);
  const onDirty: Dirty = (key, value) => setDirty(prev => prev[key] === value ? prev : { ...prev, [key]: value });
  const panel = useDealPanel();
  const wanted = panel.params.get(DEAL_PARAM) || panel.params.get(ROW_PARAM);
  const row = panelRow(wb.rows, panel.params);
  const leadId = row?.leadId ?? null;
  const live = !!leadId && !wb.isPreviewMode;
  // Re-read when the date moves, so the timeline entry the change wrote shows at once.
  const deal = useQuery({ queryKey: ['deal-panel', leadId, row?.date, row?.status, row?.stage, row?.amount], enabled: live, staleTime: 15_000, queryFn: () => load(leadId!) });
  /** A quick note or task: saved, then the deal is re-read so it shows at once. */
  const quick = async (work: () => Promise<void>, done: string, failed: string) => { try { await work(); await deal.refetch(); toast.success(done); return null; } catch (cause) { console.error(cause); return failed; } };
  const actions: QuickActions = {
    onDirty,
    note: text => !user || !leadId ? Promise.resolve('Sign in to add a note.') : quick(() => panelWrites.addNote(leadId, text, user.id), 'Note added to the deal’s timeline', 'The note was not saved. Your text is still here — please try again.'),
    task: (title, due) => !user || !leadId ? Promise.resolve('Sign in to add a task.') : quick(() => panelWrites.addTask(leadId, title, due, user.id), 'Task added to the deal', 'The task was not saved. Your text is still here — please try again.'),
    complete: taskId => quick(() => panelWrites.completeTask(taskId), 'Task marked done', 'The task could not be marked done. Please try again.'),
  };
  const unsaved = Object.values(dirty).some(Boolean);
  /** Typed but unsaved amount, note or task: every way out of the panel asks first, and the browser warns on a reload or tab close. */
  const mayLeave = () => { if (unsaved && !window.confirm('You have unsaved changes in this panel. Leave and discard them?')) return false; setDirty({}); return true; };
  useEffect(() => { if (!unsaved) return; const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; }; window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn); }, [unsaved]);
  const amountLocked = !row?.leadId ? null : wb.isPreviewMode ? null : !deal.data ? 'Loading…' : deal.data.splits.length ? 'Set by its loan splits — change it on the full deal.' : null;
  const showInGrid = () => row && mayLeave() && panel.patch({ [DEAL_PARAM]: null, [ROW_PARAM]: null, view: null, p: null, d: row.date, f: null, q: null, hl: row.id });
  return <Sheet open={!!wanted && !wb.isLoading} onOpenChange={open => { if (open) return; if (!mayLeave()) return; panel.close(); }}>
    <SheetPortal>
      <SheetOverlay className="bg-black/40" data-testid="deal-panel-backdrop" />
      <SheetPrimitive.Content data-testid="deal-panel" aria-describedby="deal-panel-about"
        className="ff-paper leads-paper fixed inset-y-0 right-0 z-50 flex h-full w-full flex-col border-l border-border bg-background shadow-xl transition ease-in-out data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:duration-200 data-[state=open]:duration-300 data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right sm:w-[clamp(560px,45vw,720px)]">
        <header className="flex items-start justify-between gap-3 border-b border-border bg-card px-5 py-4">
          <div className="min-w-0 space-y-1.5">
            <p className="ff-eyebrow">{!row ? 'Settlements' : row.leadId ? 'Deal' : 'Hand-entered settlement'}</p>
            <SheetTitle className="ff-head text-xl font-bold leading-tight break-words" data-testid="deal-panel-name">{row?.name ?? 'Not in Settlements'}</SheetTitle>
            <SheetDescription id="deal-panel-about" className="sr-only">Deal details beside Settlements. Close with the X, the Escape key or a click outside.</SheetDescription>
            {row && <div className="flex flex-wrap items-center gap-2"><StatusChip row={row} /><span className="text-sm font-semibold tabular-nums" data-testid="deal-panel-amount">{row.amount ? money(row.amount) : '—'}</span></div>}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {row?.leadId && <Button asChild variant="outline" size="sm" className="h-9 gap-1"><Link to={fullDealPath(row.leadId, wb.isPreviewMode)} data-testid="open-full-deal" onClick={event => { if (!mayLeave()) event.preventDefault(); }}>Open full deal<ArrowUpRight className="h-3.5 w-3.5" aria-hidden /></Link></Button>}
            <SheetClose asChild><Button variant="ghost" size="icon" className="h-9 w-9" aria-label="Close the deal panel" data-testid="deal-panel-close"><X className="h-4 w-4" aria-hidden /></Button></SheetClose>
          </div>
        </header>
        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4" data-testid="deal-panel-body">
          {!row ? <p className={FF.empty} data-testid="deal-panel-gone">This loan is no longer listed in Settlements. Close this panel to carry on.</p> : <>
            {!row.leadId && <p className="rounded-md border border-warning/50 bg-warning/15 px-3 py-2 text-sm" role="note" data-testid="no-linked-deal">No linked deal. This settlement was entered by hand, so there is no deal file, timeline or client record behind it. To correct its details, use the pencil beside its name in the Whiteboard grid.</p>}
            <Card title="Settlement" testId="panel-settlement" aside={<Button variant="ghost" size="sm" className="h-8 gap-1 text-xs" data-testid="panel-show-in-grid" onClick={showInGrid}><LocateFixed className="h-3.5 w-3.5" aria-hidden />Show in the grid</Button>}>
              <Facts items={[
                [row.status === 'settled' ? 'Settled on' : 'Projected settlement date', <span key="d" data-testid="panel-date">{row.status === 'settled' && row.leadId ? <SettledDate row={row} onSave={wb.changeDeal} /> : <ProjectedDate row={row} onChange={wb.changeDate} />}</span>],
                ['Stage', row.leadId ? <StageControl key="s" row={row} stages={wb.stages} onSave={wb.changeDeal} onSettle={wb.markSettled} /> : 'No deal'],
                ...(row.leadId ? [['Loan amount', <AmountEdit key="a" row={row} locked={amountLocked} onSave={wb.changeDeal} onDirty={onDirty} />]] as [string, ReactNode][] : []), ['Broker', row.broker], ['Lending assistant', row.assistant], ['Lead source', row.source], ['Referrer / contact', row.contact],
                ...(row.leadId ? [] : [['Lender', row.lender], ['Application type', row.applicationType], ['Security address', row.address]] as [string, ReactNode][]),
              ]} />
              {row.status !== 'settled' && <Quiet>{row.leadId ? 'Changing the date here updates the deal’s estimated settlement date, its settlement record and every Settlements total, and is recorded on the deal’s timeline.' : 'Changing the date here updates this settlement record and every Settlements total.'}</Quiet>}
              {row.status === 'settled' && <p className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-semibold ${FF.green}`} data-testid="panel-settled-state"><CheckCircle2 className="h-4 w-4" aria-hidden />Settled on {shortDate(row.date)}</p>}
              {row.status === 'settled' && <Quiet>{row.leadId ? 'Use Change to correct the settled date. To take this loan back out of Settled, choose another stage — you confirm first.' : 'A settled loan’s date is its actual settlement date.'}</Quiet>}
              {row.status !== 'settled' && row.leadId && <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-border pt-3" data-testid="panel-mark-settled"><MarkSettled row={row} onConfirm={wb.markSettled} /><Button type="button" variant="outline" className="h-10" data-testid="mark-lost" onClick={() => setLosing(true)}>Mark lost</Button><p className={`${FF.meta} min-w-0 flex-1`}>Both ask you to confirm first.</p></div>}
              {losing && <ConfirmChange row={row} testId="lost-dialog" title={`Move ${row.name} to Lost?`} confirmLabel="Confirm — move to Lost" onClose={() => setLosing(false)} onConfirm={() => wb.changeDeal(row, { kind: 'lost' })}
                about="The deal moves to Lost, the same as choosing Lost on the deal, and leaves Settlements and its totals. Nothing is deleted or emailed, and it can be moved back from the deal. A deal has no lost reason or lost date field, so none is asked." />}
            </Card>
            {row.leadId && (wb.isPreviewMode ? <p className={FF.empty} data-testid="deal-panel-sample">Sample mode: this is a made-up deal, so its contact details, tasks and timeline are not shown.</p>
              : deal.isLoading ? <p className="py-8 text-center text-sm text-muted-foreground" data-testid="deal-panel-loading">Loading the deal…</p>
              : deal.error || !deal.data ? <div className={`${FF.card} text-sm`} role="alert" data-testid="deal-panel-error"><p className="font-semibold">The deal’s details couldn’t be loaded.</p><Button variant="outline" size="sm" className="mt-2" onClick={() => void deal.refetch()}>Try again</Button></div>
              : <DealSections row={row} data={deal.data} today={today} sample={wb.isPreviewMode} actions={actions} />)}
          </>}
        </div>
      </SheetPrimitive.Content>
    </SheetPortal>
  </Sheet>;
}
