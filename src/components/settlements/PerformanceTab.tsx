import { useMemo } from 'react';
import { FF, FF_STAT } from '@/lib/ffLook';
import { useWhiteboard } from '@/hooks/useWhiteboard';
import type { whiteboardApi } from '@/lib/whiteboardApi';
import { PeriodControls, usePeriod } from '@/components/settlements/PeriodControls';
import { SettlementKPIs } from '@/components/settlements/SettlementKPIs';
import { SettlementCharts } from '@/components/settlements/SettlementCharts';
import { loans } from '@/components/settlements/TopPanels';
import { against, money, performance, targetFor, todayIso } from '@/lib/whiteboard';

/** The Performance tab: the same settled / booked / estimated definitions as the Whiteboard, for a month, a quarter or a financial year. Read-only. */
export function PerformanceTab({ api, today = todayIso() }: { api?: typeof whiteboardApi; today?: string }) {
  const wb = useWhiteboard(api, today);
  const { mode, anchor, period, set } = usePeriod(today);
  const perf = useMemo(() => performance(wb.rows, period), [wb.rows, period]);
  const goal = useMemo(() => targetFor(wb.targets, period), [wb.targets, period]);
  const vs = against(perf, goal.target);
  const settled = useMemo(() => perf.settledRows.map(r => ({ id: r.id, status: 'settled', settlement_date: r.date, loan_amount: r.amount, lender: r.lender, application_type: r.applicationType, lead_source: r.source })), [perf]);
  const tiles = [
    { id: 'settled', label: 'Settled', n: perf.settledCount, v: perf.settledValue }, { id: 'booked', label: 'Booked', n: perf.bookedCount, v: perf.bookedValue },
    { id: 'estimated', label: 'Estimated (not booked)', n: perf.estimatedCount, v: perf.estimatedValue }, { id: 'total', label: 'Total (settled + pipeline)', n: perf.count, v: perf.value },
  ];
  if (wb.isLoading) return <p className="py-16 text-center text-muted-foreground">Loading settlements…</p>;
  return <div className="space-y-4" data-testid="performance-tab">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h2 className={FF.pageTitle}>Performance</h2><p className={FF.pageLead}>Every figure below is for {period.label}: settled by the date it settled, pipeline by its projected date.</p></div>
      <PeriodControls mode={mode} anchor={anchor} period={period} today={today} set={set} />
    </div>
    <section aria-label={`Figures for ${period.label}`} className="grid grid-cols-2 gap-2 lg:grid-cols-5" data-testid="performance-figures">
      {tiles.map(t => <div key={t.id} className={`${FF_STAT.card} p-3`} data-testid={`perf-${t.id}`}><p className={FF_STAT.label}>{t.label}</p><p className={`${FF_STAT.number} mt-1 text-xl`}>{money(t.v)}</p><p className={FF_STAT.note}>{loans(t.n)}</p></div>)}
      <div className={`${FF_STAT.card} p-3`} data-testid="perf-target"><p className={FF_STAT.label}>Against target</p>
        {vs.target === null ? <><p className={`${FF_STAT.number} mt-1 text-xl !text-muted-foreground`}>No target</p><p className={FF_STAT.note}>{goal.note}</p></>
          : <><p className={`${FF_STAT.number} mt-1 text-xl`}>{vs.pct}% <span className="text-xs font-normal text-muted-foreground">of {money(vs.target)}</span></p><p className={FF_STAT.note}>{vs.over! > 0 ? `${money(vs.over!)} over target` : vs.remaining === 0 ? 'Target reached' : `${money(vs.remaining!)} to go`} · {goal.note}</p></>}
      </div>
    </section>
    <div><h3 className="text-lg font-heading font-semibold mb-3">Settlements &amp; Pipeline</h3>
      <SettlementKPIs kpis={{ totalSettledVolume: perf.settledValue, totalPendingVolume: perf.pipelineValue, settledCount: perf.settledCount, avgLoanSize: perf.avgLoan, totalDeals: perf.count, purchasePct: perf.purchasePct, refinancePct: perf.refinancePct, topLender: perf.topLender ?? 'N/A', topSource: perf.topSource ?? 'N/A', momGrowth: perf.growth, growthSub: `vs ${perf.previousLabel}`, pendingSub: `${perf.bookedCount} booked · ${perf.estimatedCount} estimated` }} /></div>
    {settled.length ? <SettlementCharts settlements={settled as never} /> : <p className={FF.empty} data-testid="performance-empty">Nothing settled in {period.label}, so there is nothing to chart.</p>}
  </div>;
}
