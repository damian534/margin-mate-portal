import { supabase } from '@/integrations/supabase/client';
import { getDealDashboard } from '@/lib/crmDashboardGroups';
import { MANUAL_COLUMNS, TICK_COLUMNS, type ManualPatch, type TickPatch, type WbLead, type WbLookups, type WbSettlement, type WbSplit, type WbTarget } from '@/lib/whiteboard';

export interface WhiteboardData { settlements: WbSettlement[]; lookups: WbLookups; targets: WbTarget[] }

const SETTLEMENT_COLUMNS = 'id, broker_id, lead_id, client_name, settlement_date, status, loan_amount, lender, application_type, lead_source, security_address, contact_name, lending_assistant_id, pre_settlement_check_completed, discharge_completed, discharge_submitted_date, referrer_paid, commission_paid';
const LEAD_COLUMNS = 'id, status, wip_status, source, loan_purpose, assigned_to, referral_partner_id, referred_by_contact_id, settled_date';
const db = supabase as any;

/** Every row of a read, a page at a time, moving on by the number of rows actually received. */
async function everyRow<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (;;) {
    const { data, error } = await page(out.length, out.length + 999);
    if (error) throw error;
    if (!data?.length) return out;
    out.push(...data);
  }
}
const chunks = <T,>(list: T[], size = 100) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
const inChunks = async <T,>(ids: string[], read: (ids: string[], from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>) =>
  (await Promise.all(chunks(ids).map(part => everyRow<T>((from, to) => read(part, from, to))))).flat();
const ids = (values: (string | null | undefined)[]) => [...new Set(values.filter(Boolean) as string[])];

export const whiteboardApi = {
  /** One brokerage's settlements with the deal details that fill their gaps. Reads only. */
  async load(brokerId: string): Promise<WhiteboardData> {
    const settlements = await everyRow<WbSettlement>((from, to) => db.from('settlements').select(SETTLEMENT_COLUMNS).eq('broker_id', brokerId).order('settlement_date').order('id').range(from, to));
    const leadIds = ids(settlements.map(s => s.lead_id));
    const [leads, splits, targets, leadStatuses, wipStatuses] = await Promise.all([
      inChunks<WbLead>(leadIds, (part, from, to) => db.from('leads').select(LEAD_COLUMNS).in('id', part).order('id').range(from, to)),
      inChunks<WbSplit & { id: string }>(leadIds, (part, from, to) => db.from('loan_splits').select('id, lead_id, lender, security_address').in('lead_id', part).order('display_order').order('id').range(from, to)),
      everyRow<WbTarget>((from, to) => db.from('settlement_targets').select('id, target_period, target_year, target_month, target_amount').eq('broker_id', brokerId).eq('target_period', 'quarterly').order('id').range(from, to)),
      everyRow<{ name: string; label: string; dashboard: string | null }>((from, to) => db.from('lead_statuses').select('name, label, dashboard').order('name').range(from, to)),
      everyRow<{ name: string; label: string; dashboard: string | null }>((from, to) => db.from('wip_statuses').select('name, label, dashboard').order('name').range(from, to)),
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
