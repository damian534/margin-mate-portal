// Pure rules for the merged Onboarding board: one card per deal, in columns that combine the Onboarding deal stages
// with the fact-find journey stages. Nothing is stored for the board itself — a card's column is read from the deal's
// own stage and, where it has one, its fact find's journey stage.
import { getStatusDashboard } from './crmDashboardGroups';
import { JOURNEY_LABEL, journeyStage, type FactFindRow, type JourneyStage } from './factFindBroker';

export const PENDING_FACT_FIND = 'pending_fact_find';
export const PENDING_DOCUMENTS = 'pending_documents';
export interface BoardStage { name: string; label: string; display_order?: number | null; dashboard?: string | null }
export interface BoardDeal { id: string; status: string; wip_status?: string | null }
export type BoardColumn = {
  key: string; label: string;
  /** The deal stage a card must hold to sit in this column. */ dealStage: string;
  /** The fact-find stage this column stands for; a card with a fact find is aligned to it when moved here. */ ffStage?: JourneyStage;
  /** A fact-find stage with no deal stage of its own: only a deal that has a fact find can sit here. */ factFindOnly?: boolean;
  /** The fact-find name for the same step, shown under the title. */ also?: string;
};
const pretty = (name: string) => name.replace(/^status:/, '').replace(/[_-]+/g, ' ').replace(/^\w/, c => c.toUpperCase());
/** A deal's Onboarding stage. Deals put on the board by their lead status (no processing stage) are keyed by that status. */
export const dealStage = (deal: BoardDeal) => deal.wip_status || `status:${deal.status}`;

/**
 * The merged columns, in order: every Onboarding deal stage as configured, with "Fact find completed" straight after
 * Pending Fact Find and "Documents complete" straight after Pending Documents. Pending Fact Find and Pending Documents
 * always exist, because the fact-find journey runs through them; a stage found on a deal but not configured still gets
 * a column, so no card can be left without one.
 */
export function boardColumns(wipStatuses: BoardStage[], deals: BoardDeal[] = []): BoardColumn[] {
  const stages = wipStatuses.filter(s => getStatusDashboard(s.name, wipStatuses, 'wip') === 'onboarding')
    .map((s, i) => ({ s, i })).sort((a, b) => ((a.s.display_order ?? 0) - (b.s.display_order ?? 0)) || (a.i - b.i)).map(x => ({ name: x.s.name, label: x.s.label }));
  if (!stages.some(s => s.name === PENDING_FACT_FIND)) stages.unshift({ name: PENDING_FACT_FIND, label: 'Pending Fact Find' });
  if (!stages.some(s => s.name === PENDING_DOCUMENTS)) stages.splice(stages.findIndex(s => s.name === PENDING_FACT_FIND) + 1, 0, { name: PENDING_DOCUMENTS, label: 'Pending Documents' });
  for (const name of new Set(deals.map(dealStage))) if (!stages.some(s => s.name === name)) stages.push({ name, label: wipStatuses.find(s => s.name === name)?.label ?? pretty(name) });
  return stages.flatMap<BoardColumn>(stage => {
    if (stage.name === PENDING_FACT_FIND) return [
      { key: `deal:${stage.name}`, label: stage.label, dealStage: stage.name, ffStage: 'pending_fact_find' },
      { key: 'ff:fact_find_completed', label: JOURNEY_LABEL.fact_find_completed, dealStage: stage.name, ffStage: 'fact_find_completed', factFindOnly: true },
    ];
    if (stage.name === PENDING_DOCUMENTS) return [
      { key: `deal:${stage.name}`, label: stage.label, dealStage: stage.name, ffStage: 'documents_requested', also: JOURNEY_LABEL.documents_requested },
      { key: 'ff:documents_complete', label: JOURNEY_LABEL.documents_complete, dealStage: stage.name, ffStage: 'documents_complete', factFindOnly: true },
    ];
    return [{ key: `deal:${stage.name}`, label: stage.label, dealStage: stage.name }];
  });
}

/**
 * The one column a deal's card sits in. The deal's own stage decides; a fact find only splits the two stages its
 * journey runs through: in Pending Fact Find a fact find that has moved past "Pending fact find" shows under Fact find
 * completed, and in Pending Documents one at "Documents complete" shows under Documents complete.
 */
export function columnFor(deal: BoardDeal, find?: FactFindRow | null): string {
  const stage = dealStage(deal); const journey = find ? journeyStage(find) : null;
  if (stage === PENDING_FACT_FIND) return journey && journey !== 'pending_fact_find' ? 'ff:fact_find_completed' : `deal:${stage}`;
  if (stage === PENDING_DOCUMENTS) return journey === 'documents_complete' ? 'ff:documents_complete' : `deal:${stage}`;
  return `deal:${stage}`;
}

export type MovePlan =
  | { kind: 'none' }
  | { kind: 'refuse'; reason: string }
  | { kind: 'move'; /** New deal stage, when the deal has to change column block. */ dealStage?: string; /** New fact-find stage, only for a deal that already has a fact find. */ ffStage?: JourneyStage };
/**
 * What moving a card to a column writes. The deal stage changes only when the target sits under another deal stage;
 * the fact find's stage is aligned only when the deal already has one — a move never creates or deletes a fact find.
 */
export function movePlan(deal: BoardDeal, find: FactFindRow | null | undefined, target: BoardColumn): MovePlan {
  if (columnFor(deal, find) === target.key) return { kind: 'none' };
  if (target.factFindOnly && !find) return { kind: 'refuse', reason: `“${target.label}” is a fact find stage and this deal has no fact find. Nothing was moved.` };
  if (target.dealStage.startsWith('status:')) return { kind: 'refuse', reason: 'Open the deal to move it to this stage. Nothing was moved.' };
  const next: { kind: 'move'; dealStage?: string; ffStage?: JourneyStage } = { kind: 'move' };
  if (dealStage(deal) !== target.dealStage) next.dealStage = target.dealStage;
  if (find && target.ffStage && journeyStage(find) !== target.ffStage) next.ffStage = target.ffStage;
  return next.dealStage || next.ffStage ? next : { kind: 'none' };
}

/** Every deal placed once, by column; fact finds whose deal is not on this board are returned separately, never dropped. */
export function placeCards<D extends BoardDeal>(deals: D[], finds: FactFindRow[], columns: BoardColumn[]) {
  const byDeal = new Map(finds.map(find => [find.deal_id, find])); const ids = new Set(deals.map(deal => deal.id));
  const cards = deals.map(deal => { const find = byDeal.get(deal.id) ?? null; return { deal, find, column: columnFor(deal, find) }; });
  const counts = Object.fromEntries(columns.map(column => [column.key, cards.filter(card => card.column === column.key).length])) as Record<string, number>;
  return { cards, counts, elsewhere: finds.filter(find => !ids.has(find.deal_id)) };
}
