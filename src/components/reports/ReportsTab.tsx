import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, FileText, Send, TrendingUp, Users, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { BusinessMetrics } from '@/components/BusinessMetrics';
import { LeadsReport } from '@/components/LeadsReport';
import { PeriodControls, usePeriod } from '@/components/settlements/PeriodControls';
import { ReportCharts } from '@/components/reports/ReportCharts';
import { ReportTargets } from '@/components/reports/ReportTargets';
import { useAuth } from '@/hooks/useAuth';
import { useReportTargets } from '@/hooks/useReportTargets';
import { useTeamMembers } from '@/hooks/useTeamMembers';
import { useWhiteboard } from '@/hooks/useWhiteboard';
import { FF, FF_STAT } from '@/lib/ffLook';
import { activity, change, fyTrend, leadsBehind, lenderBreakdown, periodRange, previousPeriod, quartersOf, type ReportLead } from '@/lib/reports';
import { reportsApi } from '@/lib/reportsApi';
import { against, fyEndYear, fyLabel, inPeriod, money, split, targetFor, todayIso } from '@/lib/whiteboard';

type Kind = 'leads' | 'presented' | 'lodged';
const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-AU')} ${n === 1 ? one : many}`;
const day = (value?: string | null) => (value ? new Date(value.length === 10 ? `${value}T00:00:00` : value).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

function Delta({ now, before, label }: { now: number; before: number; label: string }) {
  const pct = change(now, before);
  if (pct === null) return <p className={FF_STAT.note}>Nothing in {label} to compare with</p>;
  return <p className={FF_STAT.note}><span className={`font-semibold ${pct >= 0 ? 'text-success' : 'text-primary'}`}>{pct >= 0 ? '+' : ''}{pct}%</span> on {label}</p>;
}

/**
 * The Reports tab: one period and one brokerage for everything on the page. Leads, options and lodgements are counted
 * in the period they happened; settlement figures and the settlement target are read from Settlements.
 */
export function ReportsTab({ leads, leadSources, getReferrerName, onLeadUpdated }: { leads: ReportLead[]; leadSources?: { name: string; label: string }[]; getReferrerName?: (id: string | null) => string | null; onLeadUpdated?: () => void }) {
  const today = todayIso();
  const { mode, anchor, period, set } = usePeriod(today);
  const [params, setParams] = useSearchParams();
  const { effectiveBrokerId, isPreviewMode, role, isPlatformOwner } = useAuth();
  const { members } = useTeamMembers();
  const canPick = !isPreviewMode && (role === 'super_admin' || isPlatformOwner);
  const canEditTargets = role === 'broker' || role === 'super_admin' || isPlatformOwner;
  const brokers = useMemo(() => members.filter(m => m.role !== 'broker_staff'), [members]);
  const asked = params.get('broker');
  const brokerId = canPick && asked && brokers.some(b => b.user_id === asked) ? asked : effectiveBrokerId;
  const own = isPreviewMode || brokerId === effectiveBrokerId;
  const setBroker = (id: string) => setParams(prev => { const next = new URLSearchParams(prev); if (id === effectiveBrokerId) next.delete('broker'); else next.set('broker', id); return next; }, { replace: true });

  const other = useQuery({ queryKey: ['report-leads', brokerId], enabled: !own && !!brokerId, staleTime: 30_000, queryFn: () => reportsApi.leads(brokerId!) });
  const shown = useMemo(() => (own ? leads : other.data ?? []), [own, leads, other.data]);
  const wb = useWhiteboard(undefined, today, own ? undefined : brokerId);
  const rt = useReportTargets(isPreviewMode ? 'sample' : brokerId, isPreviewMode);
  const lodgedIds = useMemo(() => shown.filter(l => l.lodged_date).map(l => l.id).sort(), [shown]);
  const lenders = useQuery({ queryKey: ['report-lenders', brokerId, lodgedIds.length, lodgedIds[0], lodgedIds[lodgedIds.length - 1]], enabled: !isPreviewMode && lodgedIds.length > 0, staleTime: 60_000, queryFn: () => reportsApi.lenders(lodgedIds) });

  const previous = useMemo(() => previousPeriod(period), [period.from, period.mode]); // eslint-disable-line react-hooks/exhaustive-deps
  const range = useMemo(() => periodRange(period), [period.from, period.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const now = useMemo(() => activity(shown, period), [shown, period.from, period.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const before = useMemo(() => activity(shown, previous), [shown, previous]);
  const settle = useMemo(() => split(wb.rows.filter(r => inPeriod(r.date, period))), [wb.rows, period.from, period.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const settleBefore = useMemo(() => split(wb.rows.filter(r => inPeriod(r.date, previous))), [wb.rows, previous]);
  const target = useMemo(() => { const t = targetFor(wb.targets, period); return { ...t, ...against(settle, t.target) }; }, [wb.targets, settle, period.from, period.mode]); // eslint-disable-line react-hooks/exhaustive-deps
  const trend = useMemo(() => fyTrend(shown, wb.rows, period), [shown, wb.rows, period.from, period.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const byLender = useMemo(() => lenderBreakdown(shown, lenders.data ?? {}, period), [shown, lenders.data, period.from, period.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const fy = fyLabel(fyEndYear(period.from));
  const [drill, setDrill] = useState<{ kind: Kind; title: string } | null>(null);
  const drillLeads = useMemo(() => (drill ? leadsBehind(shown, drill.kind, period) : []), [drill, shown, period.from, period.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const sourceName = (raw: string | null) => leadSources?.find(s => s.name === raw)?.label || (raw ? raw.replace(/_/g, ' ') : 'No source');
  const settlementsHref = own && !isPreviewMode ? `/admin/settlements?view=performance&p=${mode}&d=${anchor}` : null;
  const brokerName = brokers.find(b => b.user_id === brokerId)?.name || wb.brokerName || 'this brokerage';

  const kpis: { id: string; kind?: Kind; label: string; icon: typeof Users; value: string; sub: string; now: number; before: number }[] = [
    { id: 'leads', kind: 'leads', label: 'New leads', icon: Users, value: now.leads.toLocaleString('en-AU'), sub: `${money(now.leadVolume)} in loan amounts`, now: now.leads, before: before.leads },
    { id: 'presented', kind: 'presented', label: 'Options presented', icon: Send, value: now.presented.toLocaleString('en-AU'), sub: 'Proposals sent in the period', now: now.presented, before: before.presented },
    { id: 'lodged', kind: 'lodged', label: 'Lodgements', icon: FileText, value: now.lodged.toLocaleString('en-AU'), sub: `${money(now.lodgedVolume)} lodged`, now: now.lodged, before: before.lodged },
    { id: 'settled', label: 'Settled', icon: TrendingUp, value: money(settle.settledValue), sub: plural(settle.settledCount, 'loan settled', 'loans settled'), now: settle.settledValue, before: settleBefore.settledValue },
    { id: 'pipeline', label: 'Still to settle', icon: Wallet, value: money(settle.pipelineValue), sub: `${plural(settle.bookedCount, 'booked', 'booked')} · ${plural(settle.estimatedCount, 'estimated', 'estimated')}`, now: settle.pipelineValue, before: settleBefore.pipelineValue },
  ];

  return <div className="space-y-5" data-testid="reports-tab">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className={FF.pageTitle}>Reports</h1>
        <p className={FF.pageLead}>Leads, lodgements and settlements for <span className="font-semibold text-foreground" data-testid="report-broker-name">{brokerName}</span> · {period.label}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {canPick && brokers.length > 1 && <Select value={brokerId || ''} onValueChange={setBroker}>
          <SelectTrigger aria-label="Broker" data-testid="report-broker" className="h-9 w-[190px] text-sm"><SelectValue placeholder="Broker" /></SelectTrigger>
          <SelectContent>{brokers.map(b => <SelectItem key={b.user_id} value={b.user_id}>{b.name}{b.user_id === effectiveBrokerId ? ' (you)' : ''}</SelectItem>)}</SelectContent>
        </Select>}
        <PeriodControls mode={mode} anchor={anchor} period={period} today={today} set={set} />
      </div>
    </div>

    {!own && other.isLoading ? <p className="py-16 text-center text-muted-foreground">Loading {brokerName}’s deals…</p> : !own && other.error ? <p className={`${FF.card} text-sm`} role="alert">These deals couldn’t be loaded. Please try again.</p> : <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5" data-testid="report-kpis">
        {kpis.map(k => {
          const body = <>
            <div className="flex items-center justify-between gap-2"><p className={FF_STAT.label}>{k.label}</p><k.icon className={FF_STAT.icon} aria-hidden /></div>
            <p className={`${FF_STAT.number} mt-2 text-2xl`} data-testid={`kpi-${k.id}-value`}>{k.value}</p>
            <p className={`${FF_STAT.note} mt-1`} data-testid={`kpi-${k.id}-sub`}>{k.sub}</p>
            <Delta now={k.now} before={k.before} label={previous.label} />
          </>;
          return k.kind
            ? <button key={k.id} type="button" data-testid={`kpi-${k.id}`} className={`${FF_STAT.card} p-4 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`} title="See these deals" onClick={() => setDrill({ kind: k.kind!, title: `${k.label} — ${period.label}` })}>{body}</button>
            : <div key={k.id} data-testid={`kpi-${k.id}`} className={`${FF_STAT.card} p-4`}>{body}</div>;
        })}
      </div>

      <ReportTargets leads={shown} rows={wb.rows} settlementTargets={wb.targets} targets={rt.targets} quarters={quartersOf(period)} fyLabel={fy} today={today} loading={wb.isLoading || rt.isLoading} editable={canEditTargets}
        settlementsHref={own && !isPreviewMode ? '/admin/settlements?view=targets' : null} onChange={rt.change} onSettlementChange={wb.changeTarget} />

      <ReportCharts trend={trend} fyLabel={fy} />

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <section className={FF.card} aria-label="Lodgements by lender" data-testid="report-lenders">
          <div className="flex flex-wrap items-baseline justify-between gap-2"><h3 className="ff-eyebrow !text-foreground">Lodgements by lender · {period.label}</h3><p className="text-sm font-semibold tabular-nums" data-testid="lender-total">{plural(now.lodged, 'deal', 'deals')} · {money(now.lodgedVolume)}</p></div>
          {byLender.length === 0 ? <p className={FF.empty}>No deals were lodged in {period.label}.</p> : <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1.5 font-medium">Lender</th><th className="py-1.5 text-right font-medium">Deals</th><th className="py-1.5 text-right font-medium">Lodged</th><th className="py-1.5 text-right font-medium">Share</th></tr></thead>
            <tbody className="divide-y divide-border">{byLender.map(r => <tr key={r.lender} data-testid="lender-row"><td className="py-1.5">{r.lender}</td><td className="py-1.5 text-right tabular-nums">{r.count}</td><td className="py-1.5 text-right tabular-nums">{money(r.volume)}</td><td className="py-1.5 text-right tabular-nums text-muted-foreground">{r.share}%</td></tr>)}</tbody>
          </table>}
          <p className={FF.meta}>Counted on the lodged date, at the deal’s loan amount, under the lender on the deal’s first loan split.</p>
        </section>

        <section className={FF.card} aria-label="Settlements summary" data-testid="report-settlements">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="ff-eyebrow !text-foreground">Settlements · {period.label}</h3>
            {settlementsHref && <Button asChild variant="outline" size="sm" className="h-8"><Link to={settlementsHref} data-testid="open-settlements">Open in Settlements<ArrowRight className="ml-1.5 h-3.5 w-3.5" aria-hidden /></Link></Button>}
          </div>
          <dl className="divide-y divide-border rounded-md border border-border text-sm">
            {([['settled', 'Settled', settle.settledCount, settle.settledValue, 'bg-success'], ['booked', 'Booked', settle.bookedCount, settle.bookedValue, 'bg-warning'], ['estimated', 'Estimated', settle.estimatedCount, settle.estimatedValue, 'bg-muted-foreground/50'], ['total', 'Total', settle.count, settle.value, 'bg-foreground']] as const).map(([id, label, count, value, dot]) =>
              <div key={id} data-testid={`settle-${id}`} className={`flex items-center justify-between gap-2 px-3 py-2 ${id === 'total' ? 'font-semibold' : ''}`}>
                <dt className="flex items-center gap-1.5"><span className={`inline-block h-2 w-2 rounded-full ${dot}`} aria-hidden />{label}</dt>
                <dd className="tabular-nums"><span className="font-normal text-muted-foreground">{plural(count, 'loan', 'loans')} · </span>{money(value)}</dd>
              </div>)}
          </dl>
          <p className="text-sm" data-testid="settle-target">{target.target === null ? <span className="text-muted-foreground">{target.note}</span> : <><span className="font-semibold tabular-nums">{target.pct}%</span> of the {money(target.target)} target ({target.settledPct}% settled) · {target.over! > 0 ? `${money(target.over!)} over` : `${money(target.remaining!)} to go`}. <span className="text-muted-foreground">{target.note}</span></>}</p>
          <p className={FF.meta}>The same figures as the Settlements section: settled loans by settled date, booked and estimated loans by projected date.</p>
        </section>
      </div>

      <div className="space-y-2">
        <h2 className="ff-head text-lg font-bold">Lead funnel — leads that came in during {period.label}</h2>
        <BusinessMetrics leads={shown as any} leadSources={leadSources} range={range} brokerId={isPreviewMode ? null : brokerId} />
      </div>
      <div className="space-y-2">
        <h2 className="ff-head text-lg font-bold">Lead flow detail and exports</h2>
        <LeadsReport leads={shown as any} leadSources={leadSources} getReferrerName={getReferrerName} onLeadUpdated={own ? onLeadUpdated : () => void other.refetch()} range={range} />
      </div>
    </>}

    <Dialog open={drill !== null} onOpenChange={open => !open && setDrill(null)}>
      <DialogContent className="max-h-[80vh] max-w-2xl overflow-y-auto">
        <DialogHeader><DialogTitle>{drill?.title}</DialogTitle><DialogDescription>{plural(drillLeads.length, 'deal', 'deals')}</DialogDescription></DialogHeader>
        <table className="w-full text-sm" data-testid="report-drill">
          <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1.5 font-medium">Deal</th><th className="py-1.5 font-medium">Source</th><th className="py-1.5 font-medium">{drill?.kind === 'lodged' ? 'Lodged' : drill?.kind === 'presented' ? 'Presented' : 'Created'}</th><th className="py-1.5 text-right font-medium">Amount</th></tr></thead>
          <tbody className="divide-y divide-border">{drillLeads.map(l => <tr key={l.id}>
            <td className="py-1.5 font-medium">{[l.first_name, l.last_name].filter(Boolean).join(' ') || l.opportunity_name || 'Lead'}</td>
            <td className="py-1.5 capitalize">{sourceName(l.source)}</td>
            <td className="py-1.5">{day(drill?.kind === 'lodged' ? l.lodged_date : drill?.kind === 'presented' ? l.proposal_sent_date : l.created_at)}</td>
            <td className="py-1.5 text-right tabular-nums">{money(Number(l.loan_amount) || 0)}</td>
          </tr>)}</tbody>
        </table>
      </DialogContent>
    </Dialog>
  </div>;
}
