import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { reportsApi } from '@/lib/reportsApi';
import { TARGET_METRICS, withReportTarget, type ReportTarget, type TargetMetric } from '@/lib/reports';
import { money, type Quarter } from '@/lib/whiteboard';

/** One brokerage's lead and lodgement targets, with the save that sets (an amount) or clears (null) one quarter's target. */
export function useReportTargets(brokerId: string | null, sample: boolean, api: typeof reportsApi = reportsApi) {
  const queryClient = useQueryClient();
  const queryKey = useMemo(() => ['report-targets', brokerId, sample], [brokerId, sample]);
  const { data, isLoading, error } = useQuery<ReportTarget[]>({ queryKey, enabled: !!brokerId, staleTime: 30_000, queryFn: () => (sample ? Promise.resolve([]) : api.targets(brokerId!)) });
  const change = async (metric: TargetMetric, quarter: Quarter, amount: number | null) => {
    const m = TARGET_METRICS.find(x => x.key === metric)!; const note = sample ? ' (sample — not saved)' : '';
    try {
      if (!sample) await (amount ? api.saveTarget(brokerId!, metric, quarter.year, quarter.startMonth, amount) : api.clearTarget(brokerId!, metric, quarter.year, quarter.startMonth));
      queryClient.setQueryData<ReportTarget[]>(queryKey, old => withReportTarget(old ?? [], metric, quarter, amount));
      toast.success(amount ? `${m.label} target for ${quarter.label} set to ${m.unit === 'money' ? money(amount) : amount.toLocaleString('en-AU')}${note}` : `${m.label} target for ${quarter.label} cleared${note}`);
      return true;
    } catch (cause) {
      console.error(cause);
      toast.error(amount ? `Couldn’t save the ${m.label.toLowerCase()} target for ${quarter.label}` : `Couldn’t clear the ${m.label.toLowerCase()} target for ${quarter.label}`, { description: 'The target is unchanged. Please try again.' });
      return false;
    }
  };
  return { targets: data ?? [], isLoading, error, change };
}
