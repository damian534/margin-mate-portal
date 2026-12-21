import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { whiteboardApi, type WhiteboardData } from '@/lib/whiteboardApi';
import { SAMPLE_BROKER_ID, buildRows, money, monthLabel, quarterOf, sampleWhiteboard, shortDate, todayIso, withQuarterTarget, withSettled, settledDateProblem, applyDealChange, dealChangeProblem, type DealChange, type Quarter, type WbRow } from '@/lib/whiteboard';

const NO_LOOKUPS = { leads: {}, splits: [], people: {}, contacts: {} };

/**
 * One brokerage's settlements, shared by every Settlements tab (same cache, so a change on one tab shows on the others),
 * with the saves the tabs share: a quarter's target, a loan's projected settlement date and marking a deal settled.
 * Reports may pass another brokerage (super admins only can read it); everything else uses the signed-in brokerage.
 */
export function useWhiteboard(api: typeof whiteboardApi = whiteboardApi, today: string = todayIso(), brokerOverride?: string | null) {
  const { effectiveBrokerId, isPreviewMode } = useAuth();
  const queryClient = useQueryClient();
  const brokerId = isPreviewMode ? SAMPLE_BROKER_ID : (brokerOverride || effectiveBrokerId);
  const queryKey = useMemo(() => ['whiteboard', brokerId, isPreviewMode], [brokerId, isPreviewMode]);
  const { data, isLoading, error, refetch } = useQuery<WhiteboardData>({
    queryKey, enabled: !!brokerId, staleTime: 30_000,
    queryFn: () => isPreviewMode ? Promise.resolve(sampleWhiteboard(today)) : api.load(brokerId!),
  });
  const built = useMemo(() => buildRows(data?.settlements ?? [], data?.lookups ?? NO_LOOKUPS, brokerId), [data, brokerId]);
  const targets = useMemo(() => data?.targets ?? [], [data]);
  const sample = isPreviewMode ? ' (sample — not saved)' : '';

  /** Sets (an amount) or clears (null) one quarter's target. No other quarter is touched. */
  const changeTarget = async (quarter: Quarter, amount: number | null) => {
    const before = queryClient.getQueryData<WhiteboardData>(queryKey);
    try {
      if (!isPreviewMode) await (amount ? api.saveQuarterTarget(brokerId!, quarter.year, quarter.startMonth, amount) : api.clearQuarterTarget(brokerId!, quarter.year, quarter.startMonth));
      queryClient.setQueryData<WhiteboardData>(queryKey, old => old && { ...old, targets: withQuarterTarget(old.targets, quarter, amount) });
      toast.success(amount ? `Target for ${quarter.label} set to ${money(amount)}${sample}` : `Target for ${quarter.label} cleared${sample}`);
      return true;
    } catch (cause) {
      console.error(cause);
      queryClient.setQueryData(queryKey, before);
      toast.error(amount ? `Couldn’t save the target for ${quarter.label}` : `Couldn’t clear the target for ${quarter.label}`, { description: 'The target is unchanged. Please try again.' });
      return false;
    }
  };

  /**
   * Moves a not-yet-settled loan to a new projected settlement date. The screen changes only after the save succeeds,
   * so a date that did not save is never shown; then everything is re-read so every panel, target and report agrees.
   */
  const changeDate = async (row: WbRow, date: string) => {
    if (row.status === 'settled' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date === row.date) return false;
    try {
      if (!isPreviewMode) await api.setProjectedDate({ settlementId: row.virtual ? null : row.id, leadId: row.leadId }, date);
      queryClient.setQueryData<WhiteboardData>(queryKey, old => old && { ...old, settlements: old.settlements.map(s => s.id === row.id ? { ...s, settlement_date: date } : s) });
      if (!isPreviewMode) void queryClient.invalidateQueries({ queryKey });
      const moved = monthLabel(date) === monthLabel(row.date) ? `Still in ${monthLabel(date)}.` : `Moved from ${monthLabel(row.date)} to ${monthLabel(date)}${quarterOf(date).label === quarterOf(row.date).label ? '' : ` (${quarterOf(date).label})`}.`;
      toast.success(`${row.name}: projected settlement ${shortDate(row.date)} → ${shortDate(date)}${sample}`, { description: `${moved}${row.leadId && !isPreviewMode ? ' The deal’s estimated settlement date and timeline are updated.' : ''}` });
      return true;
    } catch (cause) {
      console.error(cause);
      toast.error(`Couldn’t change the date for ${row.name}`, { description: `It is still ${shortDate(row.date)} — nothing was changed. Please try again.` });
      return false;
    }
  };

  /**
   * Marks a deal settled on the chosen date, through the same write as the deal's own stage change. The screen changes
   * only after the save succeeds. Returns null when done, or the reason it was not done (nothing is changed then).
   */
  const markSettled = async (row: WbRow, date: string, localToday: string): Promise<string | null> => {
    if (!row.leadId) return 'This settlement has no deal behind it.';
    if (row.status === 'settled') return 'This loan is already settled.';
    const problem = settledDateProblem(date, localToday); if (problem) return problem;
    try {
      if (!isPreviewMode) await api.markSettled(row.leadId, date);
      queryClient.setQueryData<WhiteboardData>(queryKey, old => old && withSettled(old, row.leadId!, date));
      if (!isPreviewMode) void queryClient.invalidateQueries({ queryKey });
      const moved = monthLabel(date) === monthLabel(row.date) ? `Counted as settled in ${monthLabel(date)}.` : `Moved from ${monthLabel(row.date)} to ${monthLabel(date)}${quarterOf(date).label === quarterOf(row.date).label ? '' : ` (${quarterOf(date).label})`}.`;
      toast.success(`${row.name} marked settled on ${shortDate(date)}${sample}`, { description: `${moved}${isPreviewMode ? '' : ' The deal is now at Settled and its timeline is updated.'}` });
      return null;
    } catch (cause) {
      console.error(cause);
      if ((cause as Error)?.message === 'NOT_CHANGED') { if (!isPreviewMode) void queryClient.invalidateQueries({ queryKey }); return 'Nothing was changed: this deal is already settled, or you do not have access to change it. Settlements is being re-read.'; }
      return `${row.name} could not be marked settled — nothing was changed. Please try again.`;
    }
  };

  /**
   * One change to a deal from the side panel (stage, settled date, amount, Lost, reopen). The screen changes only after
   * the save succeeds, then everything is re-read. Returns null when done, or the reason nothing was changed.
   */
  const changeDeal = async (row: WbRow, change: DealChange): Promise<string | null> => {
    const problem = dealChangeProblem(row, change); if (problem) return problem;
    const leadId = row.leadId!; const lead = data?.lookups.leads[leadId];
    try {
      if (!isPreviewMode) {
        if (change.kind === 'stage') await api.setStage(leadId, change.stage);
        else if (change.kind === 'settledDate') await (lead?.settled_date ? api.setSettledDate(leadId, change.date) : api.markSettled(leadId, change.date));
        else if (change.kind === 'amount') await api.setAmount(leadId, change.amount);
        else if (change.kind === 'lost') { if (!data?.lookups.lostStatus) return 'No Lost stage is set up for deals, so this deal was not changed.'; await api.markLost(leadId, data.lookups.lostStatus); }
        else await api.reopen(leadId, change.stage);
      }
      queryClient.setQueryData<WhiteboardData>(queryKey, old => old && applyDealChange(old, leadId, change));
      if (!isPreviewMode) void queryClient.invalidateQueries({ queryKey });
      const done = change.kind === 'stage' ? `stage ${row.stage || '—'} → ${change.label}` : change.kind === 'settledDate' ? `settled date ${shortDate(row.date)} → ${shortDate(change.date)}` : change.kind === 'amount' ? `loan amount ${money(row.amount)} → ${money(change.amount)}`
        : change.kind === 'lost' ? 'moved to Lost — it no longer counts in Settlements' : `taken out of Settled → ${change.label}; it no longer counts as settled`;
      toast.success(`${row.name}: ${done}${sample}`, isPreviewMode ? undefined : { description: 'Saved on the deal and recorded on its timeline.' });
      return null;
    } catch (cause) {
      console.error(cause);
      if ((cause as Error)?.message === 'NOT_CHANGED') { if (!isPreviewMode) void queryClient.invalidateQueries({ queryKey }); return 'Nothing was changed: the deal has changed since this screen was read, or you do not have access to change it. Settlements is being re-read.'; }
      return `${row.name} could not be updated — nothing was changed. Please try again.`;
    }
  };

  return { data, isLoading, error, refetch, queryKey, brokerId, isPreviewMode, built, rows: built.rows, targets, today, brokerName: data?.lookups.people[brokerId || ''] || null, changeTarget, changeDate, markSettled, changeDeal, stages: data?.lookups.stages ?? [] };
}
export type WhiteboardState = ReturnType<typeof useWhiteboard>;
