import { supabase } from '@/integrations/supabase/client';
import { everyRow, inChunks } from '@/lib/whiteboardApi';
import type { ReportLead, ReportTarget, TargetMetric } from '@/lib/reports';

const db = supabase as any;

/** Reads and the one write the Reports tab owns: lead and lodgement targets. Settlement targets are saved through whiteboardApi. */
export const reportsApi = {
  /** Every deal of one brokerage, a page at a time, so a long list is never cut short. */
  leads: (brokerId: string) => everyRow<ReportLead>((from, to) => db.from('leads').select('*').eq('broker_id', brokerId).order('created_at', { ascending: false }).order('id').range(from, to)),
  /** Each deal's lender: its first loan split that names one. */
  async lenders(leadIds: string[]): Promise<Record<string, string>> {
    const splits = await inChunks<{ lead_id: string; lender: string | null }>(leadIds, (part, from, to) => db.from('loan_splits').select('id, lead_id, lender').in('lead_id', part).order('display_order').order('id').range(from, to));
    const out: Record<string, string> = {};
    for (const s of splits) if (!out[s.lead_id] && (s.lender || '').trim()) out[s.lead_id] = s.lender!.trim();
    return out;
  },
  targets: (brokerId: string) => everyRow<ReportTarget>((from, to) => db.from('report_targets').select('id, metric, target_year, target_month, target_amount').eq('broker_id', brokerId).order('id').range(from, to)),
  async saveTarget(brokerId: string, metric: TargetMetric, year: number, startMonth: number, amount: number) {
    if (![1, 4, 7, 10].includes(startMonth) || !(amount > 0)) throw new Error('Enter a target above 0');
    const saved = await db.from('report_targets').upsert({ broker_id: brokerId, metric, target_year: year, target_month: startMonth, target_amount: amount }, { onConflict: 'broker_id,metric,target_year,target_month' }).select('id');
    if (saved.error) throw saved.error;
    if (!saved.data?.length) throw new Error('The target could not be saved');
  },
  async clearTarget(brokerId: string, metric: TargetMetric, year: number, startMonth: number) {
    const cleared = await db.from('report_targets').delete().eq('broker_id', brokerId).eq('metric', metric).eq('target_year', year).eq('target_month', startMonth).select('id');
    if (cleared.error) throw cleared.error;
    if (!cleared.data?.length) throw new Error('The target could not be cleared');
  },
};
