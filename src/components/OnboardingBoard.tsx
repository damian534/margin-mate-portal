import { useEffect, useMemo, useState, type DragEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Briefcase, ChevronRight, ClipboardList, Columns3, Copy, ExternalLink, Link2, List, Mail, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { usePersistedState } from '@/hooks/usePersistedState';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { FF } from '@/lib/ffLook';
import { hasOverdueTask } from '@/lib/dealTaskUrgency';
import { boardColumns, movePlan, placeCards, type BoardColumn, type BoardDeal, type BoardStage } from '@/lib/onboardingBoard';
import { withDealDocuments } from '@/lib/factFindLoad';
import { FACT_FIND_SELECT, applyStageMove, consentsOf, daysSince, findName, journeyStage, lastActivity, linkState, type FactFindApplicantRow, type FactFindRow } from '@/lib/factFindBroker';
import { SplitProgress } from '@/components/DealProgress';
import { dealDocuments } from '@/lib/dealProgress';
import { dealApplicantNames, joinNames, linksDiffer, type DealContact, type DealContactLinks } from '@/lib/dealApplicants';
import { useApplicantSync } from '@/hooks/useApplicantSync';
import { nextStepLine } from '@/lib/factFindNextSteps';
import type { ClientFileTab } from '@/lib/dealFileTabs';
import type { BrokerStatus } from '@/lib/brokerDocuments';
import { sampleFactFinds } from '@/lib/factFindSamples';
import { sampleOnboardingDealId } from '@/lib/leadSamples';
import { applicantStatus } from '../../supabase/functions/_shared/factFindAnswers';
import { purposeLabel } from '../../supabase/functions/_shared/factFindDocuments';
import { AddCoApplicant, FactFindStatusBadge, factFindOverview, mintLink, sendInvitation, useFactFindAutoRefresh } from '@/components/standalone-fact-find/FactFindApplicantPanel';
import { WaitingOn } from '@/components/standalone-fact-find/FactFindWaitingOn';
import { NewFactFindDialog, type FactFindDealOption } from '@/components/standalone-fact-find/NewFactFindDialog';
import { StageChip, saveStage } from '@/components/standalone-fact-find/FactFindStage';
import { useDeleteChoice } from '@/components/standalone-fact-find/DeleteChoice';
import { CloseFileButton, ReopenFileButton } from '@/components/CloseFile';
import { lastClose, latestClose, withLinksRevoked, type CloseLead } from '@/lib/closeFile';
import { toast } from 'sonner';

export type OnboardingDeal = BoardDeal & DealContactLinks & { first_name: string; last_name: string; opportunity_name?: string | null; loan_amount?: number | null; stage_entered_at?: string | null; created_at: string };
type Card = { deal: OnboardingDeal; find: FactFindRow | null; column: string };
interface Props {
  /** Every deal on the Onboarding dashboard. */ deals: OnboardingDeal[];
  /** All deals, for choosing one when starting a fact find and for knowing which files are closed. */ allDeals: (FactFindDealOption & Partial<CloseLead>)[];
  wipStatuses: BoardStage[]; loading: boolean; /** The address book, for the names of applicants linked to a deal. */ contacts?: DealContact[];
  onOpenDeal: (deal: OnboardingDeal) => void;
  /** Opens a deal's file on a given tab, also for a deal on another dashboard. */ onOpenFile: (dealId: string, tab: ClientFileTab) => void;
  /** Sample mode only: fact finds deleted in a deal's file, since neither screen saves anything. */ hiddenFinds?: string[];
  /** Moves the deal's stage exactly as the CRM does everywhere else. */ onMoveDeal: (dealId: string, stage: string) => void | Promise<void>;
  onDealsChanged: () => void | Promise<void>;
  /** A deal was deleted (or, in sample mode, removed on screen): drop it from the CRM's list at once. */ onDealDeleted?: (dealId: string) => void;
  tasksByLead?: Map<string, { due_date: string | null; completed: boolean }[]>;
  docsByLead?: Map<string, { statuses: BrokerStatus[] }>;
  /** The CRM's own "add deal" button. */ addDeal?: ReactNode;
  /** Opens the shared Close file dialog for a deal, with its fact find when it has one. */ onCloseFile?: (deal: OnboardingDeal, find: FactFindRow | null) => void;
  /** Opens the shared Reopen dialog for a closed deal. */ onReopenFile?: (dealId: string) => void;
  fileBusy?: boolean;
}

const shortDate = (iso?: string | null) => iso ? new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const dealName = (deal: OnboardingDeal) => deal.opportunity_name?.trim() || `${deal.first_name ?? ''} ${deal.last_name ?? ''}`.trim() || 'Deal';
const ordered = (find: FactFindRow) => [...find.fact_find_applicants].sort((a, b) => a.display_order - b.display_order);
const inStage = (iso?: string | null) => { if (!iso) return ''; const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000); return days <= 0 ? 'In stage since today' : `In stage ${days} day${days === 1 ? '' : 's'}`; };
const columnTone = (key: string) => key === 'ff:fact_find_completed' ? FF.amber : key === 'deal:pending_documents' ? FF.red : key === 'ff:documents_complete' ? FF.green : FF.neutral;

/** One applicant on a compact row: role, status, link state, documents and the link/invitation actions. */
function ApplicantLine({ applicant, purpose, solo, disabled, onChanged, children }: { applicant: FactFindApplicantRow; purpose?: string | null; /** The only applicant, so their name and status already show on the row. */ solo: boolean; disabled: boolean; onChanged: () => Promise<void>; children?: ReactNode }) {
  const [busy, setBusy] = useState(false); const [link, setLink] = useState('');
  const status = applicantStatus({ ...applicant, consented: consentsOf(applicant).length > 0 }); const state = linkState(applicant.fact_find_links);
  const act = async (work: () => Promise<unknown>) => { setBusy(true); try { await work(); } finally { setBusy(false); } };
  const mint = (replace: boolean) => act(async () => { const url = await mintLink(applicant, replace); if (url) { setLink(url); await onChanged(); } });
  const action = 'h-9 sm:h-7 gap-1 px-2 text-xs';
  return <div className="space-y-1.5" data-testid="applicant-line">
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
      {!solo && <><span className="font-semibold break-words min-w-0">{applicant.name}</span><span className="text-muted-foreground">{applicant.display_order === 0 ? 'Primary' : 'Co-applicant'}</span><FactFindStatusBadge status={status} />{applicant.signed_at && <span className="text-muted-foreground">{shortDate(applicant.signed_at)}</span>}</>}
      <span data-testid="row-link-state" data-state={state.state} className={`${FF.iconChip} ${state.state === 'active' ? 'bg-card border-border text-foreground' : state.state === 'none' ? 'bg-muted border-border text-muted-foreground' : 'bg-destructive/10 border-destructive/30 text-destructive'}`}><Link2 className="w-3 h-3" aria-hidden />Link: {state.label}{state.state === 'active' ? (applicant.invited_at ? ' · sent' : ' · not sent') : ''}</span>
      <WaitingOn applicant={applicant} purpose={purpose} limit={3} dense />
    </div>
    <div className="flex flex-wrap items-center gap-1.5">
      <Button variant="outline" size="sm" className={action} disabled={busy || disabled} onClick={() => void mint(false)}><Copy className="w-3 h-3" />Copy link</Button>
      <Button variant="outline" size="sm" className={action} disabled={busy || disabled} onClick={() => void mint(true)}><RefreshCw className="w-3 h-3" />New link</Button>
      <Button variant="outline" size="sm" className={action} disabled={busy || disabled} onClick={() => void act(() => sendInvitation(applicant, onChanged))}><Mail className="w-3 h-3" />{applicant.invited_at ? 'Send invitation again' : 'Send invitation'}</Button>
      {children}
    </div>
    {link && <Input readOnly className="h-9 text-xs" aria-label={`Personal link for ${applicant.name}`} value={link} onFocus={e => e.target.select()} />}
  </div>;
}

/**
 * The Onboarding board: every Onboarding deal as one card, in the merged deal and fact-find columns. A deal's fact find
 * rides on its card and opens in the deal's file, on the Fact Find tab.
 */
export function OnboardingBoard({ contacts, deals, allDeals, wipStatuses, loading, onOpenDeal, onOpenFile, hiddenFinds, onMoveDeal, onDealsChanged, onDealDeleted, tasksByLead, docsByLead, addDeal, onCloseFile, onReopenFile, fileBusy }: Props) {
  const { effectiveBrokerId, isPreviewMode } = useAuth(); const navigate = useNavigate(); const queryClient = useQueryClient();
  const [loadedFinds, setFinds] = useState<FactFindRow[]>([]); const [findsLoading, setFindsLoading] = useState(true); /** Read at least once, so “No fact find” is known rather than assumed. */ const [findsKnown, setFindsKnown] = useState(false);
  // Sample mode saves nothing, so a file closed on screen shows its fact find's links as cancelled here.
  const closedAt = useMemo(() => new Map(allDeals.flatMap(deal => { const closed = lastClose(deal); return closed ? [[deal.id, closed] as const] : []; })), [allDeals]);
  // Links cancelled by a close stay cancelled after a reopen, on screen as in the database.
  const revokedAt = useMemo(() => new Map(allDeals.flatMap(deal => { const closed = latestClose(deal); return closed ? [[deal.id, closed.at] as const] : []; })), [allDeals]);
  const finds = useMemo(() => isPreviewMode ? loadedFinds.filter(find => !hiddenFinds?.includes(find.id)).map(find => revokedAt.has(find.deal_id) ? withLinksRevoked(find, revokedAt.get(find.deal_id)!) : find) : loadedFinds, [loadedFinds, revokedAt, isPreviewMode, hiddenFinds]);
  const [query, setQuery] = useState(''); const [filter, setFilter] = useState('all'); const [busy, setBusy] = useState(false);
  const [view, setView] = usePersistedState<'list' | 'board'>('crm.onboarding.view', 'list');
  const [creating, setCreating] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null); const [over, setOver] = useState<string | null>(null);

  const load = async (quiet = false) => {
    // Sample mode shows made-up fact finds on the made-up deals: moves and deletions live on this screen only.
    if (isPreviewMode) { setFinds(prev => prev.length ? prev : sampleFactFinds().map(find => ({ ...find, deal_id: sampleOnboardingDealId(find.id) }))); setFindsKnown(true); setFindsLoading(false); return; }
    if (!effectiveBrokerId) { setFindsLoading(false); return; }
    const { data, error: failed } = await supabase.from('fact_finds').select(FACT_FIND_SELECT).order('created_at', { ascending: false });
    let next: FactFindRow[] = []; let error: unknown = failed;
    if (!failed) try { next = await withDealDocuments((data ?? []) as unknown as FactFindRow[]); } catch (e) { error = e; }
    // A failed refresh keeps what is on screen; the deals still show either way.
    if (error) { if (!quiet) toast.error('Could not load fact finds. Please try again.'); setFindsLoading(false); return; }
    setFinds(next); setFindsKnown(true); setFindsLoading(false);
  };
  useEffect(() => { void load(); }, [effectiveBrokerId, isPreviewMode]); // eslint-disable-line react-hooks/exhaustive-deps
  useFactFindAutoRefresh(() => load(true), !!effectiveBrokerId && !isPreviewMode);
  // A file closed or reopened (here or in the deal view) changes which deals are on the board and cancels links: read the fact finds again.
  useEffect(() => { if (!isPreviewMode && effectiveBrokerId) void load(true); }, [deals.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const reload = () => load();
  const refreshDeals = () => void queryClient.invalidateQueries({ queryKey: ['deal-fact-find-states'] });
  /** A fact find opens in its deal's file, on the Fact Find tab. One not listed yet goes through its own address, which finds the deal. */
  const openFind = (id: string) => { const find = finds.find(item => item.id === id); if (find) onOpenFile(find.deal_id, 'fact_find'); else navigate(`/fact-find?id=${id}`); };

  const contactsById = useMemo(() => new Map((contacts ?? []).map(contact => [contact.id, contact])), [contacts]);
  // Anyone added on a fact find but not yet on their deal is linked now; the deals are read again only if something was missing.
  useApplicantSync(finds, !isPreviewMode, synced => { if (synced.some(row => { const deal = allDeals.find(item => item.id === row.deal_id) as DealContactLinks | undefined; return deal && linksDiffer(deal, row.contacts); })) void onDealsChanged(); });

  const columns = useMemo(() => boardColumns(wipStatuses, deals), [wipStatuses, deals]);
  const placed = useMemo(() => placeCards(deals, finds, columns), [deals, finds, columns]);
  const text = query.trim().toLowerCase();
  const matches = (card: Card) => !text || dealName(card.deal).toLowerCase().includes(text) || `${card.deal.first_name} ${card.deal.last_name}`.toLowerCase().includes(text) || dealApplicantNames(card.deal, contactsById, card.find).some(name => name.toLowerCase().includes(text));
  const visible = placed.cards.filter(card => (filter === 'all' || card.column === filter) && matches(card));
  const withFactFind = useMemo(() => new Set(finds.map(find => find.deal_id)), [finds]);
  const label = (key: string) => columns.find(column => column.key === key)?.label ?? key;

  /** One move path for dragging and for the stage selector on every card. */
  const move = async (card: Card, target: BoardColumn) => {
    const plan = movePlan(card.deal, card.find, target); const name = dealName(card.deal);
    if (plan.kind === 'none') return;
    if (plan.kind === 'refuse') { toast.error(plan.reason); return; }
    const find = card.find; const before = finds;
    if (find && plan.ffStage) setFinds(list => list.map(item => item.id === find.id ? applyStageMove(item, plan.ffStage!, isPreviewMode ? 'Sample Broker' : 'you') : item));
    if (isPreviewMode) { if (plan.dealStage) await onMoveDeal(card.deal.id, plan.dealStage); toast.success(`${name} moved to ${target.label}`, { description: 'Sample mode — nothing was saved.' }); return; }
    setBusy(true);
    try {
      let dealDone = !plan.dealStage;
      // Reaching Documents requested moves the deal with it, quietly, when it sits in an earlier Onboarding column.
      if (find && plan.ffStage === 'documents_requested') { const saved = await saveStage(find, plan.ffStage); if (saved.dealMoved) { dealDone = true; await onDealsChanged(); } }
      if (!dealDone) await onMoveDeal(card.deal.id, plan.dealStage!);
      if (find && plan.ffStage && plan.ffStage !== 'documents_requested') await saveStage(find, plan.ffStage);
      toast.success(`${name} moved to ${target.label}`); refreshDeals(); await load(true);
    } catch (e) { setFinds(before); toast.error((e as Error).message); await load(true); await onDealsChanged(); }
    finally { setBusy(false); }
  };
  /** Every bin opens the same three-option dialog; afterwards the board shows what is really left. */
  const deletion = useDeleteChoice({ sample: isPreviewMode, onDeleted: async (find, outcome) => {
    if (outcome.factFindDeleted) setFinds(list => list.filter(item => item.id !== find.id));
    if (outcome.leadDeleted) onDealDeleted?.(find.deal_id);
    if (isPreviewMode) return;
    refreshDeals(); await load(true); await onDealsChanged();
  } });
  const drop = (event: DragEvent, column: BoardColumn) => {
    event.preventDefault(); const id = event.dataTransfer.getData('text/plain') || dragging; setDragging(null); setOver(null);
    const card = placed.cards.find(item => item.deal.id === id);
    if (card && !busy) void move(card, column);
  };

  const StageSelect = ({ card, className = '' }: { card: Card; className?: string }) => <Select value={card.column} disabled={busy} onValueChange={value => { const target = columns.find(column => column.key === value); if (target && value !== card.column) void move(card, target); }}>
    <SelectTrigger aria-label={`Stage for ${dealName(card.deal)}`} data-testid="stage-select" className={`bg-card ${className}`}><SelectValue /></SelectTrigger>
    <SelectContent className="ff-paper">{columns.map(column => <SelectItem key={column.key} value={column.key}>{column.label}</SelectItem>)}</SelectContent>
  </Select>;
  const dealMeta = (card: Card) => { return [card.deal.loan_amount ? `$${card.deal.loan_amount.toLocaleString('en-AU')}` : '', inStage(card.deal.stage_entered_at), `Created ${shortDate(card.deal.created_at)}`].filter(Boolean); };
  const noFind = findsKnown ? <span data-testid="no-fact-find" className={`${FF.chip} ${FF.neutral}`}>No fact find</span> : <span data-testid="fact-find-unread" className={`${FF.chip} ${FF.neutral}`}>{findsLoading ? 'Loading fact find…' : 'Fact find not loaded'}</span>;
  /** Everyone on the deal, when it is more than the main applicant. */
  const peopleLine = ({ deal, find }: Card) => { const names = dealApplicantNames(deal, contactsById, find); return names.length > 1 ? <p className={FF.meta} data-testid="deal-applicants"><span className="sr-only">Applicants: </span>{joinNames(names)}</p> : null; };
  const noCards = deals.length ? 'No deals match this search or filter.' : 'No deals in Onboarding yet.';
  const busyLoading = loading || (findsLoading && !deals.length);

  return <div className="space-y-6 max-w-none" data-testid="onboarding-board">
    <header className="flex justify-between items-start flex-wrap gap-4">
      <div className="space-y-1"><p className="ff-eyebrow">Pipeline</p><h2 className={FF.pageTitle}>Onboarding</h2><p className={FF.pageLead}>Every onboarding deal with its fact find: stage, documents, what you’re waiting on and each client’s personal link.</p></div>
      <div className="flex gap-2 flex-wrap items-center"><Button className="h-11" disabled={isPreviewMode} onClick={() => setCreating(true)}><Plus className="w-4 h-4 mr-2" />New fact find</Button>{addDeal}<Button variant="outline" className="h-11" onClick={() => navigate('/fact-find/preview')}><ExternalLink className="w-4 h-4 mr-2" />Client preview</Button><Button variant="ghost" size="icon" className="h-11 w-11" title="Refresh" aria-label="Refresh onboarding" onClick={() => { void load(); void onDealsChanged(); }}><RefreshCw className="w-4 h-4" /></Button></div>
    </header>
    <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-2" role="group" aria-label="Filter by stage">
      {[{ key: 'all', label: 'All onboarding' }, ...columns].map(tile => <button key={tile.key} type="button" aria-pressed={filter === tile.key} data-testid={`count-${tile.key}`} onClick={() => setFilter(tile.key)} className={`${FF.tile} ${filter === tile.key ? FF.tileOn : FF.tileOff}`}><span className={FF.tileNumber}>{tile.key === 'all' ? placed.cards.length : placed.counts[tile.key] ?? 0}</span><span className={`${FF.tileLabel} break-words`}>{tile.label}</span></button>)}
    </div>
    {isPreviewMode && <p className="ff-card px-3 py-2 text-xs text-muted-foreground" data-testid="sample-banner">Sample mode — these are made-up deals and fact finds. Moving a card, closing or reopening a file, or deleting a fact find or a lead, changes this screen only; nothing is saved, sent or deleted.</p>}
    <div className="flex justify-end"><div role="group" aria-label="View" className={FF.viewGroup}>{([['list', 'List', List], ['board', 'Board', Columns3]] as const).map(([key, name, Icon]) => <button key={key} type="button" aria-pressed={view === key} data-testid={`view-${key}`} onClick={() => setView(key)} className={`${FF.viewButton} ${view === key ? FF.viewOn : FF.viewOff}`}><Icon className="w-3.5 h-3.5" aria-hidden />{name}</button>)}</div></div>
    <div className="relative"><Search className={FF.searchIcon} aria-hidden /><Input className={FF.search} aria-label="Search by client name" placeholder="Search by client name…" value={query} onChange={e => setQuery(e.target.value)} /></div>

    {view === 'board' ? (busyLoading ? <p className="text-muted-foreground">Loading…</p> : <div className="-mx-4 px-4 md:mx-0 md:px-0 overflow-x-auto pb-2" data-testid="onboarding-kanban">
      <div className="flex gap-3 min-w-max">{columns.filter(column => filter === 'all' || column.key === filter).map(column => { const cards = visible.filter(card => card.column === column.key);
        return <section key={column.key} aria-label={`${column.label} (${cards.length})`} data-testid={`kanban-column-${column.key}`} data-over={over === column.key}
          onDragOver={event => { if (dragging) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; if (over !== column.key) setOver(column.key); } }} onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(current => current === column.key ? null : current); }} onDrop={event => drop(event, column)}
          className={`w-[272px] ${FF.column} ${over === column.key ? 'border-primary bg-primary/5' : FF.columnIdle}`}>
          <header className={FF.columnHead}><div className="min-w-0"><h3 className={FF.columnTitle}>{column.label}</h3>{column.also && <p className="text-[10px] text-muted-foreground">{column.also}</p>}</div><span data-testid="kanban-count" className={FF.count}>{cards.length}</span></header>
          {cards.length ? <ul className="space-y-2">{cards.map(card => { const { deal, find } = card; const name = dealName(deal); const overdue = hasOverdueTask(tasksByLead?.get(deal.id));
            const docs = dealDocuments(find, docsByLead?.get(deal.id)?.statuses); const overview = find ? factFindOverview(find) : null; const meta = dealMeta(card);
            return <li key={deal.id}><article data-testid="kanban-card" data-deal={deal.id} draggable={!busy} onDragStart={event => { event.dataTransfer.setData('text/plain', deal.id); event.dataTransfer.effectAllowed = 'move'; setDragging(deal.id); }} onDragEnd={() => { setDragging(null); setOver(null); }}
              className={`${FF.card} ${busy ? '' : 'cursor-grab active:cursor-grabbing'} ${dragging === deal.id ? 'opacity-50' : ''} ${overdue ? '!bg-destructive/10 !border-destructive/50' : ''}`}>
              <div className={FF.cardHead}><h4 className={FF.cardTitle}><button type="button" className={FF.cardTitleButton} onClick={() => onOpenDeal(deal)}>{name}</button></h4>
                {find && <Button variant="ghost" size="icon" className={`${FF.iconButton} hover:text-destructive`} disabled={busy} aria-label={`Delete options for ${name}`} title="Delete fact find, lead or both" data-testid="delete-bin" onClick={() => deletion.ask(find)}><Trash2 className="w-3.5 h-3.5" /></Button>}</div>
              {peopleLine(card)}
              <div className={FF.cardChips}>{overview ? <FactFindStatusBadge status={overview.status} /> : noFind}{overdue && <span className={`${FF.iconChip} ${FF.red}`}><ClipboardList className="w-3 h-3" aria-hidden />Overdue task</span>}</div>
              {(find || (findsKnown && docs.total > 0)) && <SplitProgress find={find} documents={docs} />}
              {nextStepLine(find) && <button type="button" title="Open Onboarding" className={`${FF.meta} font-semibold !text-foreground text-left underline underline-offset-2`} data-testid="next-step-line" onClick={() => onOpenFile(deal.id, 'onboarding')}>{nextStepLine(find)}</button>}
              {find ? <>
                {overview?.label && <p className={FF.meta}>{overview.label}</p>}
                <p className={FF.meta}>{daysSince(lastActivity(find))}</p>
                <Button variant="outline" size="sm" className={`${FF.openButton} w-full`} onClick={() => onOpenDeal(deal)}><Briefcase className="w-3.5 h-3.5 mr-1" />Open deal</Button>
                <Button variant="ghost" size="sm" className="w-full" onClick={() => openFind(find.id)}><ClipboardList className="w-3.5 h-3.5 mr-1" />Review fact find answers</Button>
              </> : <>{meta.slice(0, 2).length > 0 && <div className={FF.cardFigures}><span className={FF.cardFigure}>{meta[0]}</span><span className="text-muted-foreground">{meta[1] ?? ''}</span></div>}{meta.slice(2).map(line => <p key={line} className={FF.meta}>{line}</p>)}</>}
              <StageSelect card={card} className={FF.cardSelect} />
              {onCloseFile && <CloseFileButton name={name} disabled={busy || fileBusy} className="w-full h-9 sm:h-7 text-xs" onClick={() => onCloseFile(deal, find)} />}
            </article></li>; })}</ul>
            : <p className={FF.empty} data-testid="kanban-empty">No deals at this stage</p>}
        </section>; })}</div>
    </div>) : <section className={FF.list} aria-label="Onboarding deals">
      {busyLoading ? <p className="p-5 text-muted-foreground">Loading…</p> : !visible.length ? <p className="p-5 text-muted-foreground" data-testid="no-onboarding">{noCards}</p>
        : visible.map(card => { const { deal, find } = card; const name = dealName(deal); const overdue = hasOverdueTask(tasksByLead?.get(deal.id));
          const overview = find ? factFindOverview(find) : null; const docs = dealDocuments(find, docsByLead?.get(deal.id)?.statuses); const people = find ? ordered(find) : [];
          const signedAt = overview?.status === 'signed' ? people.map(a => a.signed_at ?? '').sort().at(-1) : null;
          const meta = find ? [purposeLabel(find.doc_purpose), daysSince(lastActivity(find)), `Created ${shortDate(find.created_at)}`].filter(Boolean) : dealMeta(card);
          return <article key={deal.id} data-testid="onboarding-row" data-deal={deal.id} data-column={card.column} className={`${FF.row} ${overdue ? 'bg-destructive/10' : ''}`}>
            <div className={FF.rowHead}>
              <div className={FF.rowMain}>
                <h3 className={FF.rowTitle}><button type="button" className={FF.rowTitleButton} onClick={() => onOpenDeal(deal)}>{name}</button></h3>
                {overview ? <FactFindStatusBadge status={overview.status} /> : noFind}
                <span data-testid="row-stage" className={`${FF.chip} ${columnTone(card.column)}`}>{label(card.column)}</span>
                {overdue && <span className={`${FF.iconChip} ${FF.red}`}><ClipboardList className="w-3 h-3" aria-hidden />Overdue task</span>}
                {signedAt && <span className={FF.meta}>Completed {shortDate(signedAt)}</span>}{overview?.label && <span className={FF.meta}>{overview.label}</span>}
                <span className={FF.meta} data-testid="row-meta">{meta.join(' · ')}</span>
              </div>
              <div className={`${FF.rowActions} max-w-full flex-wrap`}>
                <StageSelect card={card} className="h-9 sm:h-7 w-[10rem] sm:w-[11.5rem] text-xs" />
                <Button variant="outline" size="sm" className={FF.openButton} onClick={() => onOpenDeal(deal)}>Open<ChevronRight className="w-3.5 h-3.5" /></Button>
                {find && <Button variant="ghost" size="icon" className={FF.iconButton} aria-label={`Review fact find for ${name}`} title="Review fact find answers" onClick={() => openFind(find.id)}><ClipboardList className="w-3.5 h-3.5" /></Button>}
                {onCloseFile && <CloseFileButton name={name} disabled={busy || fileBusy} className="h-9 sm:h-7 px-2 text-xs shrink-0" onClick={() => onCloseFile(deal, find)} />}
                {find && <Button variant="ghost" size="icon" className={`${FF.iconButton} hover:text-destructive`} disabled={busy} aria-label={`Delete options for ${name}`} title="Delete fact find, lead or both" data-testid="delete-bin" onClick={() => deletion.ask(find)}><Trash2 className="w-3.5 h-3.5" /></Button>}
              </div>
            </div>
            {peopleLine(card)}
            {(find || (findsKnown && docs.total > 0)) && <SplitProgress find={find} documents={docs} className="max-w-md" />}
            {nextStepLine(find) && <button type="button" title="Open Onboarding" className={`${FF.meta} font-semibold !text-foreground text-left underline underline-offset-2`} data-testid="next-step-line" onClick={() => onOpenFile(deal.id, 'onboarding')}>{nextStepLine(find)}</button>}
            {find && people.map((applicant, i) => <ApplicantLine key={applicant.id} applicant={applicant} purpose={find.doc_purpose} solo={people.length === 1} disabled={busy || isPreviewMode} onChanged={reload}>{i === people.length - 1 && <AddCoApplicant findId={find.id} dense disabled={busy || isPreviewMode} onAdded={reload} />}</ApplicantLine>)}
          </article>; })}
    </section>}

    {/* A fact find whose deal sits on another dashboard is never dropped: it is listed here, outside the columns. */}
    {!loading && placed.elsewhere.length > 0 && <section className={FF.list} aria-label="Fact finds on deals outside Onboarding" data-testid="fact-finds-elsewhere">
      <p className="px-3 py-2 sm:px-4 text-xs text-muted-foreground"><span className="font-semibold text-foreground">Fact finds on deals outside Onboarding ({placed.elsewhere.length})</span> — these deals sit on another dashboard, so they are not counted in the columns above.</p>
      {placed.elsewhere.map(find => { const closed = closedAt.get(find.deal_id); return <article key={find.id} data-testid="elsewhere-row" className={FF.row}><div className={FF.rowHead}>
        <div className={FF.rowMain}><h3 className={FF.rowTitle}><button type="button" className={FF.rowTitleButton} onClick={() => openFind(find.id)}>{findName(find)}</button></h3><FactFindStatusBadge status={factFindOverview(find).status} /><StageChip stage={journeyStage(find)} />{closed && <span data-testid="file-closed-chip" className={`${FF.chip} ${FF.amber}`}>File closed — on the Lost board</span>}</div>
        <div className={`${FF.rowActions} max-w-full flex-wrap`}><Button variant="outline" size="sm" className={FF.openButton} onClick={() => openFind(find.id)}>Open<ChevronRight className="w-3.5 h-3.5" /></Button>{closed && onReopenFile && <ReopenFileButton name={findName(find)} disabled={fileBusy} className="h-9 sm:h-7 px-2 text-xs shrink-0" onClick={() => onReopenFile(find.deal_id)} />}</div>
      </div></article>; })}
    </section>}
    <NewFactFindDialog open={creating} onOpenChange={setCreating} deals={allDeals} withFactFind={withFactFind} onChanged={async () => { await load(); await onDealsChanged(); }} onOpenFind={openFind} />
    {deletion.dialog}
  </div>;
}
