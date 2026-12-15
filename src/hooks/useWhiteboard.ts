import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { whiteboardApi, type WhiteboardData } from '@/lib/whiteboardApi';
import { SAMPLE_BROKER_ID, buildRows, money, monthLabel, quarterOf, sampleWhiteboard, shortDate, todayIso, withQuarterTarget, type Quarter, type WbRow } from '@/lib/whiteboard';

const NO_LOOKUPS = { leads: {}, splits: [], people: {}, contacts: {} };

/**
 * One brokerage's settlements, shared by every Settlements tab (same cache, so a change on one tab shows on the others),
 * with the two saves the tabs share: a quarter's target and a loan's projected settlement date.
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

  return { data, isLoading, error, refetch, queryKey, brokerId, isPreviewMode, built, rows: built.rows, targets, today, brokerName: data?.lookups.people[brokerId || ''] || null, changeTarget, changeDate };
}
export type WhiteboardState = ReturnType<typeof useWhiteboard>;
