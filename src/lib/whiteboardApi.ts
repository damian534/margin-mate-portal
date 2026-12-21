import { supabase } from '@/integrations/supabase/client';
import { getDealDashboard } from '@/lib/crmDashboardGroups';
import { settlementTransition } from '@/lib/settlementTransition';
import { MANUAL_COLUMNS, TICK_COLUMNS, type ManualPatch, type TickPatch, type WbLead, type WbLookups, type WbSettlement, type WbSplit, type WbTarget } from '@/lib/whiteboard';

export interface WhiteboardData { settlements: WbSettlement[]; lookups: WbLookups; targets: WbTarget[] }

const SETTLEMENT_COLUMNS = 'id, broker_id, lead_id, client_name, settlement_date, status, loan_amount, lender, application_type, lead_source, security_address, contact_name, lending_assistant_id, pre_settlement_check_completed, discharge_completed, discharge_submitted_date, referrer_paid, commission_paid';
const LEAD_COLUMNS = 'id, status, wip_status, source, loan_purpose, assigned_to, referral_partner_id, referred_by_contact_id, settled_date';
const db = supabase as any;

/** Every row of a read, a page at a time, moving on by the number of rows actually received. */
export async function everyRow<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (;;) {
    const { data, error } = await page(out.length, out.length + 999);
    if (error) throw error;
    if (!data?.length) return out;
    out.push(...data);
  }
}
const chunks = <T,>(list: T[], size = 100) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
export const inChunks = async <T,>(ids: string[], read: (ids: string[], from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>) =>
  (await Promise.all(chunks(ids).map(part => everyRow<T>((from, to) => read(part, from, to))))).flat();
const ids = (values: (string | null | undefined)[]) => [...new Set(values.filter(Boolean) as string[])];

interface DatedLead { id: string; first_name: string | null; last_name: string | null; opportunity_name: string | null; loan_amount: number | null; estimated_settlement_date: string; wip_status: string | null }
/** A stand-in row for each unsettled deal that has a projected date but no settlement row, so no deal is missed and none is counted twice. */
export function dealsWithoutRow(rows: Pick<WbSettlement, 'lead_id'>[], dated: DatedLead[], brokerId: string): WbSettlement[] {
  const have = new Set(rows.map(r => r.lead_id).filter(Boolean));
  return dated.filter(l => !have.has(l.id) && l.wip_status !== 'settled').map(l => ({
    id: `deal-${l.id}`, virtual: true, broker_id: brokerId, lead_id: l.id, client_name: `${l.first_name || ''} ${l.last_name || ''}`.trim() || l.opportunity_name || 'Lead', settlement_date: l.estimated_settlement_date, status: 'booked', loan_amount: l.loan_amount ?? 0,
    lender: null, application_type: null, lead_source: null, security_address: null, contact_name: null, lending_assistant_id: null, pre_settlement_check_completed: false, discharge_completed: false, discharge_submitted_date: null, referrer_paid: false, commission_paid: false,
  }));
}

export const whiteboardApi = {
  /** One brokerage's settlements with the deal details that fill their gaps. Reads only. */
  async load(brokerId: string): Promise<WhiteboardData> {
    const [rows, dated] = await Promise.all([
      everyRow<WbSettlement>((from, to) => db.from('settlements').select(SETTLEMENT_COLUMNS).eq('broker_id', brokerId).order('settlement_date').order('id').range(from, to)),
      // Unsettled deals with a projected date: any of them without a settlement row yet still belongs in the pipeline.
      everyRow<DatedLead>((from, to) => db.from('leads').select('id, first_name, last_name, opportunity_name, loan_amount, estimated_settlement_date, wip_status').eq('broker_id', brokerId).not('estimated_settlement_date', 'is', null).is('settled_date', null).order('id').range(from, to)),
    ]);
    const settlements = [...rows, ...dealsWithoutRow(rows, dated, brokerId)];
    const leadIds = ids(settlements.map(s => s.lead_id));
    const [leads, splits, targets, leadStatuses, wipStatuses] = await Promise.all([
      inChunks<WbLead>(leadIds, (part, from, to) => db.from('leads').select(LEAD_COLUMNS).in('id', part).order('id').range(from, to)),
      inChunks<WbSplit & { id: string }>(leadIds, (part, from, to) => db.from('loan_splits').select('id, lead_id, lender, security_address').in('lead_id', part).order('display_order').order('id').range(from, to)),
      everyRow<WbTarget>((from, to) => db.from('settlement_targets').select('id, target_period, target_year, target_month, target_amount').eq('broker_id', brokerId).eq('target_period', 'quarterly').order('id').range(from, to)),
      everyRow<{ name: string; label: string; dashboard: string | null }>((from, to) => db.from('lead_statuses').select('name, label, dashboard').order('name').range(from, to)),
      everyRow<{ name: string; label: string; dashboard: string | null; display_order: number | null }>((from, to) => db.from('wip_statuses').select('name, label, dashboard, display_order').order('display_order').order('name').range(from, to)),
    ]);
    const personIds = ids([brokerId, ...settlements.map(s => s.lending_assistant_id), ...leads.flatMap(l => [l.assigned_to, l.referral_partner_id])]);
    const contactIds = ids(leads.map(l => l.referred_by_contact_id));
    const [people, contacts] = await Promise.all([
      inChunks<{ user_id: string; full_name: string | null }>(personIds, (part, from, to) => db.from('profiles').select('user_id, full_name').in('user_id', part).order('user_id').range(from, to)),
      inChunks<{ id: string; first_name: string | null; last_name: string | null }>(contactIds, (part, from, to) => db.from('contacts').select('id, first_name, last_name').in('id', part).order('id').range(from, to)),
    ]);
    return {
      settlements, targets,
      lookups: {
        leads: Object.fromEntries(leads.map(l => [l.id, l])), splits,
        people: Object.fromEntries(people.map(p => [p.user_id, p.full_name || ''])),
        contacts: Object.fromEntries(contacts.map(c => [c.id, `${c.first_name || ''} ${c.last_name || ''}`.trim()])),
        stages: wipStatuses.filter((s, i) => wipStatuses.findIndex(x => x.name === s.name) === i).map(s => ({ name: s.name, label: s.label })),
        lostStatus: (leadStatuses.find(s => s.name === 'lost') ?? leadStatuses.find(s => getDealDashboard({ status: s.name, wip_status: null }, leadStatuses, wipStatuses) === 'lost'))?.name ?? null,
        stageLabel: lead => (lead.wip_status ? wipStatuses.find(x => x.name === lead.wip_status)?.label : leadStatuses.find(x => x.name === lead.status)?.label) ?? null,
        shelved: lead => { const board = getDealDashboard({ status: lead.status || '', wip_status: lead.wip_status }, leadStatuses, wipStatuses); return board === 'lost' || board === 'parked' ? board : null; },
      },
    };
  },
  /** Saves checklist ticks on one settlement. Only checklist columns are ever sent, whatever the caller passes. */
  async saveTick(settlementId: string, patch: TickPatch) {
    const allowed = Object.fromEntries(Object.entries(patch).filter(([key]) => (TICK_COLUMNS as readonly string[]).includes(key)));
    if (!Object.keys(allowed).length) throw new Error('Nothing to save');
    const { data, error } = await db.from('settlements').update(allowed).eq('id', settlementId).select('id');
    if (error) throw error;
    if (!data?.length) throw new Error('This settlement could not be updated');
  },
  /** Corrects a hand-entered settlement. The save is refused by the database filter for any settlement that has a deal behind it. */
  async saveManual(settlementId: string, patch: ManualPatch) {
    const allowed = Object.fromEntries(Object.entries(patch).filter(([key]) => (MANUAL_COLUMNS as readonly string[]).includes(key)));
    const { data, error } = await db.from('settlements').update(allowed).eq('id', settlementId).is('lead_id', null).select('id');
    if (error) throw error;
    if (!data?.length) throw new Error('This settlement has a deal behind it, so it is changed on the deal');
  },
  /**
   * Changes a not-yet-settled loan's projected settlement date. One database action writes the deal's estimated
   * settlement date and its settlement row together and records the change on the deal's timeline; a settled loan is refused.
   */
  async setProjectedDate(target: { settlementId: string | null; leadId: string | null }, date: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) throw new Error('Choose a date');
    if (!target.settlementId && !target.leadId) throw new Error('Nothing to change');
    const { error } = await db.rpc('settlement_set_projected_date', { _settlement_id: target.settlementId, _lead_id: target.leadId, _new_date: date });
    if (error) throw error;
  },
  /**
   * Every change the Settlements panel makes to a deal is this one write to the deal itself, the same record the deal file
   * edits, so the database records the timeline entry and keeps the deal's one settlement row in step exactly as it does
   * from the deal. `unsettledOnly` / `settledOnly` make a repeat click or a stale screen match nothing instead of writing twice.
   */
  async updateDeal(leadId: string, patch: Record<string, unknown>, guard: 'unsettledOnly' | 'settledOnly' | null) {
    let write = db.from('leads').update(patch).eq('id', leadId);
    if (guard === 'unsettledOnly') write = write.is('settled_date', null);
    if (guard === 'settledOnly') write = write.not('settled_date', 'is', null);
    const { data, error } = await write.select('id');
    if (error) throw error;
    if (!data?.length) throw new Error('NOT_CHANGED');
  },
  /** Moves a deal to Settled with its settled date: the deal's own settle write (settlementTransition). */
  async markSettled(leadId: string, date: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) throw new Error('Choose a date');
    await this.updateDeal(leadId, settlementTransition('wip_status', 'settled', date), 'unsettledOnly');
  },
  /** Moves a deal that has not settled to another stage of the deal's own stage list. Settled is never set here: it needs its date. */
  async setStage(leadId: string, stage: string) {
    if (!stage || stage === 'settled') throw new Error('Choose a stage');
    await this.updateDeal(leadId, settlementTransition('wip_status', stage), 'unsettledOnly');
  },
  /** Corrects the date a settled deal settled on. */
  async setSettledDate(leadId: string, date: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) throw new Error('Choose a date');
    await this.updateDeal(leadId, { settled_date: date }, 'settledOnly');
  },
  /** Changes the deal's loan amount. */
  async setAmount(leadId: string, amount: number) {
    if (!(amount > 0)) throw new Error('Enter an amount above $0');
    await this.updateDeal(leadId, { loan_amount: amount }, null);
  },
  /** Moves a deal that has not settled to Lost, as choosing Lost on the deal does: the Lost status, with its processing stage cleared. */
  async markLost(leadId: string, lostStatus: string) {
    if (!lostStatus) throw new Error('No Lost status');
    await this.updateDeal(leadId, { status: lostStatus, wip_status: null }, 'unsettledOnly');
  },
  /** Takes a settled deal back to another stage: one database action clears the settled date, un-settles its settlement row and records the timeline. */
  async reopen(leadId: string, stage: string) {
    const { error } = await db.rpc('settlement_reopen_deal', { _lead_id: leadId, _stage: stage });
    if (error) throw error;
  },
  /** Saves one calendar quarter's target for a brokerage: changes the existing one, or adds it. `startMonth` is the quarter's first month. */
  async saveQuarterTarget(brokerId: string, year: number, startMonth: number, amount: number) {
    if (![1, 4, 7, 10].includes(startMonth) || !(amount > 0)) throw new Error('Enter a target above $0');
    const found = await db.from('settlement_targets').select('id').eq('broker_id', brokerId).eq('target_period', 'quarterly').eq('target_year', year).eq('target_month', startMonth).limit(1);
    if (found.error) throw found.error;
    const id = found.data?.[0]?.id;
    const saved = id
      ? await db.from('settlement_targets').update({ target_amount: amount }).eq('id', id).select('id')
      : await db.from('settlement_targets').insert({ broker_id: brokerId, target_period: 'quarterly', target_year: year, target_month: startMonth, target_amount: amount }).select('id');
    if (saved.error) throw saved.error;
    if (!saved.data?.length) throw new Error('The target could not be saved');
  },
  /** Clears one calendar quarter's target for a brokerage. Only that quarter's quarterly target is removed; nothing else can match. */
  async clearQuarterTarget(brokerId: string, year: number, startMonth: number) {
    const cleared = await db.from('settlement_targets').delete().eq('broker_id', brokerId).eq('target_period', 'quarterly').eq('target_year', year).eq('target_month', startMonth).select('id');
    if (cleared.error) throw cleared.error;
    const left = await db.from('settlement_targets').select('id').eq('broker_id', brokerId).eq('target_period', 'quarterly').eq('target_year', year).eq('target_month', startMonth).limit(1);
    if (left.error) throw left.error;
    if (left.data?.length) throw new Error('The target could not be cleared');
  },
};
