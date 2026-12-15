import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { FileDown, Users, TrendingUp, DollarSign } from 'lucide-react';
import { format, parseISO, startOfMonth, addMonths } from 'date-fns';
import { BarChart, Bar, PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';

const PIE_COLORS = ['hsl(2, 76%, 48%)', 'hsl(152, 60%, 42%)', 'hsl(38, 92%, 50%)', 'hsl(210, 60%, 50%)', 'hsl(280, 50%, 55%)', 'hsl(170, 50%, 45%)', 'hsl(30, 70%, 50%)', 'hsl(0, 0%, 45%)', 'hsl(340, 60%, 55%)', 'hsl(200, 50%, 45%)'];

import { currentFYStart, financialYearLabel, FY_MONTHS, getLeadReportRange, type LeadReportPeriod as Period } from '@/lib/leadReportPeriods';
import { useTenant } from '@/hooks/useTenant';
import { getLodgementMonths } from '@/lib/lodgementReport';

interface ReportLead {
  id: string;
  first_name: string;
  last_name: string;
  opportunity_name?: string | null;
  loan_amount: number | null;
  status: string;
  source: string | null;
  created_at: string;
  referral_partner_id?: string | null;
  lodged_date?: string | null;
  approved_date?: string | null;
  settled_date?: string | null;
}

// A lead counts as lodged/approved once it has reached that stage at any point,
// even if it has since moved further along (approved, settled).
// Settled deals are tracked in the settlements table (leads keep their last
// pipeline status), so a lead also counts as settled when it has a settlement.
export const isLeadSettled = (l: ReportLead, settledLeadIds?: Set<string>) =>
  !!(l.settled_date || l.status === 'settled' || settledLeadIds?.has(l.id));
export const isLeadLodged = (l: ReportLead, settledLeadIds?: Set<string>) =>
  !!(l.lodged_date || l.approved_date || l.settled_date || l.status === 'settled' || settledLeadIds?.has(l.id));
export const isLeadApproved = (l: ReportLead, settledLeadIds?: Set<string>) =>
  !!(l.approved_date || l.settled_date || l.status === 'settled' || settledLeadIds?.has(l.id));

function stageLabel(l: ReportLead, settledLeadIds?: Set<string>) {
  if (isLeadSettled(l, settledLeadIds)) return `Settled${l.settled_date ? ' ' + format(parseISO(l.settled_date), 'd MMM') : ''}`;
  if (l.approved_date) return `Approved ${format(parseISO(l.approved_date), 'd MMM')}`;
  if (l.lodged_date) return `Lodged ${format(parseISO(l.lodged_date), 'd MMM')}`;
  return l.status.replace(/_/g, ' ');
}

interface LeadSource {
  name: string;
  label: string;
}

interface MonthBucket {
  key: string; // yyyy-MM
  label: string;
  count: number;
  volume: number;
  settled: number;
  lost: number;
  lodged: number;
  lodgedVolume: number;
  approved: number;
  leads: ReportLead[];
}

function exportMonthlyCsv(buckets: MonthBucket[], rangeLabel: string, lodgements: ReturnType<typeof getLodgementMonths>) {
  const lines = [['Month', 'New Leads', 'Total Loan Amount', 'Lodged', 'Lodged Amount', 'Approved', 'Settled', 'Lost'].join(',')];
  buckets.forEach(b => lines.push([b.label, String(b.count), String(b.volume), String(b.lodged), String(b.lodgedVolume), String(b.approved), String(b.settled), String(b.lost)].join(',')));
  const total = buckets.reduce((s, b) => s + b.count, 0);
  const totalVol = buckets.reduce((s, b) => s + b.volume, 0);
  lines.push(['Total', String(total), String(totalVol), String(buckets.reduce((s, b) => s + b.lodged, 0)), String(buckets.reduce((s, b) => s + b.lodgedVolume, 0)), String(buckets.reduce((s, b) => s + b.approved, 0)), String(buckets.reduce((s, b) => s + b.settled, 0)), String(buckets.reduce((s, b) => s + b.lost, 0))].join(','));
  lines.push('', 'Actual lodgements by lodged date', 'Month,Deals Lodged,Lodged Amount');
  lodgements.forEach(row => lines.push([row.label, row.count, row.volume].join(',')));
  lines.push(['Total', lodgements.reduce((sum, r) => sum + r.count, 0), lodgements.reduce((sum, r) => sum + r.volume, 0)].join(','));
  const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `lead-flow-${format(new Date(), 'yyyyMMdd')}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function LeadsReport({
  leads,
  leadSources,
  getReferrerName,
  onLeadUpdated,
  range: fixed,
}: {
  /** Set by the Reports tab: the page's own period, so this report's period picker is hidden. */
  range?: { from: Date; to: Date; label: string };
  leads: ReportLead[];
  leadSources?: LeadSource[];
  getReferrerName?: (id: string | null) => string | null;
  onLeadUpdated?: () => void;
}) {
  const [period, setPeriod] = useState<Period>('last_12');
  const [selectedFy, setSelectedFy] = useState(currentFYStart);
  const [selectedFyMonth, setSelectedFyMonth] = useState(0);
  const [exporting, setExporting] = useState(false);
  const { tenant } = useTenant();
  const fyOptions = Array.from({ length: 8 }, (_, i) => currentFYStart() + 2 - i);
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [selectedMonth, setSelectedMonth] = useState<MonthBucket | null>(null);
  const [selectedSource, setSelectedSource] = useState<{ raw: string; label: string } | null>(null);
  const [updatingLeadId, setUpdatingLeadId] = useState<string | null>(null);
  const [settledLeadIds, setSettledLeadIds] = useState<Set<string>>(new Set());

  // Settled deals live in the settlements table, not in the lead status.
  useEffect(() => {
    supabase.from('settlements').select('lead_id').then(({ data }) => {
      if (data) setSettledLeadIds(new Set(data.map((s: any) => s.lead_id).filter(Boolean)));
    });
  }, []);

  const ownRange = useMemo(() => {
    const earliest = leads.reduce((min, lead) => Math.min(min, new Date(lead.created_at).getTime()), Date.now());
    return getLeadReportRange(period, customFrom, customTo, selectedFy, selectedFyMonth, new Date(), new Date(earliest));
  }, [period, customFrom, customTo, selectedFy, selectedFyMonth, leads]);
  const range = fixed ?? ownRange;

  const buckets = useMemo(() => {
    // Build a bucket for every month in range (even empty ones)
    const map = new Map<string, MonthBucket>();
    let cursor = startOfMonth(range.from);
    while (cursor <= range.to) {
      const key = format(cursor, 'yyyy-MM');
      map.set(key, { key, label: format(cursor, 'MMM yyyy'), count: 0, volume: 0, settled: 0, lost: 0, lodged: 0, lodgedVolume: 0, approved: 0, leads: [] });
      cursor = addMonths(cursor, 1);
    }
    leads.forEach(l => {
      const dt = new Date(l.created_at);
      if (dt < range.from || dt > range.to) return;
      const key = format(dt, 'yyyy-MM');
      const b = map.get(key);
      if (!b) return;
      b.count += 1;
      b.volume += l.loan_amount || 0;
      if (isLeadSettled(l, settledLeadIds)) b.settled += 1;
      if (l.status === 'lost') b.lost += 1;
      if (isLeadLodged(l, settledLeadIds)) { b.lodged += 1; b.lodgedVolume += l.loan_amount || 0; }
      if (isLeadApproved(l, settledLeadIds)) b.approved += 1;
      b.leads.push(l);
    });
    return Array.from(map.values());
  }, [leads, range, settledLeadIds]);

  const selectedSourceLeads = useMemo(() => {
    if (!selectedSource) return [];
    return buckets
      .flatMap(b => b.leads)
      .filter(l => (l.source || 'unknown') === selectedSource.raw)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }, [buckets, selectedSource]);

  const changeLeadSource = async (lead: ReportLead, newSource: string) => {
    if (newSource === (lead.source || '')) return;
    setUpdatingLeadId(lead.id);
    const { error } = await supabase.from('leads').update({ source: newSource } as any).eq('id', lead.id);
    setUpdatingLeadId(null);
    if (error) {
      toast.error('Could not update the lead source');
      return;
    }
    toast.success(`Source updated for ${lead.first_name} ${lead.last_name}`);
    onLeadUpdated?.();
  };

  const totals = useMemo(() => ({
    count: buckets.reduce((s, b) => s + b.count, 0),
    volume: buckets.reduce((s, b) => s + b.volume, 0),
    settled: buckets.reduce((s, b) => s + b.settled, 0),
    lodged: buckets.reduce((s, b) => s + b.lodged, 0),
    lodgedVolume: buckets.reduce((s, b) => s + b.lodgedVolume, 0),
    approved: buckets.reduce((s, b) => s + b.approved, 0),
  }), [buckets]);

  const lodgementMonths = useMemo(() => getLodgementMonths(leads, range.from, range.to), [leads, range]);
  const [selectedLodgementMonth, setSelectedLodgementMonth] = useState<string | null>(null);
  const lodgementDetail = lodgementMonths.find(row => row.key === selectedLodgementMonth);
  const actualLodgedCount = lodgementMonths.reduce((sum, row) => sum + row.count, 0);
  const actualLodgedVolume = lodgementMonths.reduce((sum, row) => sum + row.volume, 0);

  const monthlyAvg = buckets.length ? totals.count / buckets.length : 0;

  const sourceBreakdown = useMemo(() => {
    const map = new Map<string, { raw: string; label: string; count: number; volume: number }>();
    buckets.forEach(b => b.leads.forEach(l => {
      const raw = l.source || 'unknown';
      const label = leadSources?.find(s => s.name === raw)?.label || (raw === 'unknown' ? 'No source' : raw);
      const cur = map.get(raw) || { raw, label, count: 0, volume: 0 };
      cur.count += 1;
      cur.volume += l.loan_amount || 0;
      map.set(raw, cur);
    }));
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [buckets, leadSources]);

  const referrerBreakdown = useMemo(() => {
    const map = new Map<string, { label: string; count: number; volume: number }>();
    buckets.forEach(b => b.leads.forEach(l => {
      const label = getReferrerName?.(l.referral_partner_id ?? null) || 'Direct / no referrer';
      const cur = map.get(label) || { label, count: 0, volume: 0 };
      cur.count += 1;
      cur.volume += l.loan_amount || 0;
      map.set(label, cur);
    }));
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [buckets, getReferrerName]);

  const downloadPdf = async () => {
    setExporting(true);
    try {
      const { exportLeadFlowPdf, reportPrimaryColor } = await import('@/lib/pdf/leadFlowPdf');
      await exportLeadFlowPdf({
        rangeLabel: range.label, from: range.from, to: range.to,
        buckets, lodgements: lodgementMonths, sources: sourceBreakdown, referrers: referrerBreakdown,
        brandName: tenant?.name || 'Connect', logoUrl: tenant?.logo_url || tenant?.icon_url,
        primary: reportPrimaryColor(),
      });
    } catch {
      toast.error('Could not download the report. Please try again.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Filters */}
      <Card>
        <CardContent className="p-4 flex flex-wrap items-end gap-3">
          {!fixed && <>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Financial Year</Label>
            <Select value={String(selectedFy)} onValueChange={value => { setSelectedFy(Number(value)); if (!['fy', 'q1', 'q2', 'q3', 'q4', 'month'].includes(period)) setPeriod('fy'); }}>
              <SelectTrigger aria-label="Financial Year" className="w-[150px] h-9 text-sm"><SelectValue /></SelectTrigger>
              <SelectContent>{fyOptions.map(year => <SelectItem key={year} value={String(year)}>{financialYearLabel(year)}{year === currentFYStart() ? ' (current)' : ''}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Period</Label>
            <Select value={period} onValueChange={v => setPeriod(v as Period)}>
              <SelectTrigger aria-label="Report period" className="w-[200px] h-9 text-sm"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Time</SelectItem>
                <SelectItem value="fy">Full {financialYearLabel(selectedFy)}</SelectItem>
                {selectedFy === currentFYStart() && <SelectItem value="ytd">FYTD</SelectItem>}
                <SelectItem value="current_quarter">Current Quarter</SelectItem>
                <SelectItem value="q1">Q1 (Jul–Sep)</SelectItem>
                <SelectItem value="q2">Q2 (Oct–Dec)</SelectItem>
                <SelectItem value="q3">Q3 (Jan–Mar)</SelectItem>
                <SelectItem value="q4">Q4 (Apr–Jun)</SelectItem>
                <SelectItem value="month">Selected Month</SelectItem>
                <SelectItem value="this_month">This Month</SelectItem>
                <SelectItem value="last_month">Last Month</SelectItem>
                <SelectItem value="last_6">Last 6 Months</SelectItem>
                <SelectItem value="last_12">Last 12 Months</SelectItem>
                <SelectItem value="this_fy">This Financial Year</SelectItem>
                <SelectItem value="last_fy">Last Financial Year</SelectItem>
                <SelectItem value="custom">Custom Range</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {period === 'month' && (
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Month</Label>
              <Select value={String(selectedFyMonth)} onValueChange={value => setSelectedFyMonth(Number(value))}>
                <SelectTrigger aria-label="Report month" className="w-[140px] h-9 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>{FY_MONTHS.map((month, i) => <SelectItem key={month} value={String(i)}>{month} {i < 6 ? selectedFy : selectedFy + 1}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
          {period === 'custom' && (
            <>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">From</Label>
                <Input type="date" className="w-[160px] h-9 text-sm" value={customFrom} onChange={e => setCustomFrom(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">To</Label>
                <Input type="date" className="w-[160px] h-9 text-sm" value={customTo} onChange={e => setCustomTo(e.target.value)} />
              </div>
            </>
          )}
          </>}
          <div className="ml-auto flex flex-wrap items-center gap-3">
            <span className="text-sm text-muted-foreground">Showing: <span className="font-medium text-foreground">{range.label}</span></span>
            <Button size="sm" onClick={downloadPdf} disabled={exporting || range.from > range.to}>
              <FileDown className="w-3.5 h-3.5 mr-1.5" /> {exporting ? 'Preparing…' : 'Export PDF'}
            </Button>
            <Button variant="outline" size="sm" onClick={() => exportMonthlyCsv(buckets, range.label, lodgementMonths)} disabled={totals.count === 0}>
              <FileDown className="w-3.5 h-3.5 mr-1.5" /> Export CSV
            </Button>
          </div>
        </CardContent>
      </Card>

      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">Actual lodgements · {range.label}</h2>
          <div className="font-semibold tabular-nums">{actualLodgedCount} deals · ${actualLodgedVolume.toLocaleString()}</div>
        </div>
        <Table>
          <TableHeader><TableRow><TableHead>Lodged month</TableHead><TableHead className="text-right">Deals lodged</TableHead><TableHead className="text-right">Lodged amount</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {[...lodgementMonths].reverse().map(row => (
              <TableRow key={row.key}>
                <TableCell>{row.label}</TableCell><TableCell className="text-right tabular-nums">{row.count}</TableCell><TableCell className="text-right tabular-nums">${row.volume.toLocaleString()}</TableCell>
                <TableCell className="text-right"><Button variant="ghost" size="sm" disabled={!row.count} onClick={() => setSelectedLodgementMonth(row.key)}>View deals</Button></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      <h2 className="text-lg font-semibold">New leads and their subsequent progress · {range.label}</h2>
      {/* KPI cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div className="text-sm font-medium text-muted-foreground">New Leads</div>
              <Users className="w-4 h-4 text-primary" />
            </div>
            <div className="mt-2 text-2xl font-semibold tabular-nums">{totals.count}</div>
            <div className="text-sm text-muted-foreground tabular-nums">{monthlyAvg.toFixed(1)} per month avg</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div className="text-sm font-medium text-muted-foreground">Total Loan Amount</div>
              <DollarSign className="w-4 h-4 text-primary" />
            </div>
            <div className="mt-2 text-2xl font-semibold tabular-nums">${totals.volume.toLocaleString()}</div>
            <div className="text-sm text-muted-foreground tabular-nums">{totals.count ? `$${Math.round(totals.volume / totals.count).toLocaleString()} avg per lead` : '—'}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div className="text-sm font-medium text-muted-foreground">Lodged from these leads</div>
              <TrendingUp className="w-4 h-4 text-primary" />
            </div>
            <div className="mt-2 text-2xl font-semibold tabular-nums">{totals.lodged}</div>
            <div className="text-sm text-muted-foreground tabular-nums">{totals.lodgedVolume ? `$${totals.lodgedVolume.toLocaleString()}` : '—'}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div className="text-sm font-medium text-muted-foreground">Settled from these leads</div>
              <TrendingUp className="w-4 h-4 text-primary" />
            </div>
            <div className="mt-2 text-2xl font-semibold tabular-nums">{totals.settled}</div>
            <div className="text-sm text-muted-foreground tabular-nums">{totals.count ? `from ${totals.count} leads` : '—'}</div>
          </CardContent>
        </Card>
      </div>

      {/* Chart */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold">New leads per month · {range.label}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={buckets} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip
                  formatter={(value: any, name: any) => [name === 'count' ? `${value} leads` : `$${Number(value).toLocaleString()}`, name === 'count' ? 'New leads' : 'Loan amount']}
                />
                <Bar dataKey="count" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} cursor="pointer" onClick={(data: any) => {
                  const b = buckets.find(x => x.key === data?.key);
                  if (b && b.count > 0) setSelectedMonth(b);
                }} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="text-xs text-muted-foreground mt-2">Click a bar or a month row to see the individual leads.</p>
        </CardContent>
      </Card>

      {/* Monthly table */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold">Month by month</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Month</TableHead>
                <TableHead className="text-right">New Leads</TableHead>
                <TableHead className="text-right">Loan Amount</TableHead>
                <TableHead className="text-right">Lodged since</TableHead>
                <TableHead className="text-right">Lodged since amount</TableHead>
                <TableHead className="text-right">Approved</TableHead>
                <TableHead className="text-right">Settled</TableHead>
                <TableHead className="text-right">Lost</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...buckets].reverse().map(b => (
                <TableRow key={b.key} className={b.count > 0 ? 'cursor-pointer hover:bg-muted/50' : ''} onClick={() => b.count > 0 && setSelectedMonth(b)}>
                  <TableCell className="font-medium">{b.label}</TableCell>
                  <TableCell className="text-right tabular-nums">{b.count}</TableCell>
                  <TableCell className="text-right tabular-nums">{b.volume ? `$${b.volume.toLocaleString()}` : '—'}</TableCell>
                  <TableCell className="text-right tabular-nums">{b.lodged || '—'}</TableCell>
                  <TableCell className="text-right tabular-nums">{b.lodgedVolume ? `$${b.lodgedVolume.toLocaleString()}` : '—'}</TableCell>
                  <TableCell className="text-right tabular-nums">{b.approved || '—'}</TableCell>
                  <TableCell className="text-right tabular-nums">{b.settled || '—'}</TableCell>
                  <TableCell className="text-right tabular-nums">{b.lost || '—'}</TableCell>
                </TableRow>
              ))}
              <TableRow className="bg-muted/40 font-semibold">
                <TableCell>Total</TableCell>
                <TableCell className="text-right tabular-nums">{totals.count}</TableCell>
                <TableCell className="text-right tabular-nums">${totals.volume.toLocaleString()}</TableCell>
                <TableCell className="text-right tabular-nums">{totals.lodged}</TableCell>
                <TableCell className="text-right tabular-nums">${totals.lodgedVolume.toLocaleString()}</TableCell>
                <TableCell className="text-right tabular-nums">{totals.approved}</TableCell>
                <TableCell className="text-right tabular-nums">{totals.settled}</TableCell>
                <TableCell className="text-right tabular-nums">{buckets.reduce((s, b) => s + b.lost, 0)}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Breakdowns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">Lead source split · {range.label}</CardTitle>
          </CardHeader>
          <CardContent>
            {sourceBreakdown.length === 0 ? (
              <p className="text-center text-sm text-muted-foreground py-8">No leads in this period.</p>
            ) : (
              <>
                <div className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={sourceBreakdown}
                        dataKey="count"
                        nameKey="label"
                        cx="50%"
                        cy="50%"
                        outerRadius={80}
                        cursor="pointer"
                        onClick={(data: any) => data?.raw && setSelectedSource({ raw: data.raw, label: data.label })}
                      >
                        {sourceBreakdown.map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                      </Pie>
                      <Tooltip formatter={(value: any, name: any) => [`${value} leads`, name]} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 mt-2">
                  {sourceBreakdown.map((s, i) => (
                    <button
                      key={s.raw}
                      onClick={() => setSelectedSource({ raw: s.raw, label: s.label })}
                      className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: PIE_COLORS[i % PIE_COLORS.length] }} />
                      {s.label} ({s.count})
                    </button>
                  ))}
                </div>
              </>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">By lead source · {range.label}</CardTitle>
          </CardHeader>
          <CardContent>
            {sourceBreakdown.length === 0 ? (
              <p className="text-center text-sm text-muted-foreground py-8">No leads in this period.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Source</TableHead>
                    <TableHead className="text-right">Leads</TableHead>
                    <TableHead className="text-right">Loan Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sourceBreakdown.map((s, i) => (
                    <TableRow key={s.raw} className="cursor-pointer hover:bg-muted/50" onClick={() => setSelectedSource({ raw: s.raw, label: s.label })}>
                      <TableCell className="font-medium">
                        <span className="inline-flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: PIE_COLORS[i % PIE_COLORS.length] }} />
                          <span className="text-primary underline-offset-2 hover:underline">{s.label}</span>
                        </span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{s.count}</TableCell>
                      <TableCell className="text-right tabular-nums">{s.volume ? `$${s.volume.toLocaleString()}` : '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">By referrer</CardTitle>
          </CardHeader>
          <CardContent>
            {referrerBreakdown.length === 0 ? (
              <p className="text-center text-sm text-muted-foreground py-8">No leads in this period.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Referrer</TableHead>
                    <TableHead className="text-right">Leads</TableHead>
                    <TableHead className="text-right">Loan Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {referrerBreakdown.map(r => (
                    <TableRow key={r.label}>
                      <TableCell className="font-medium">{r.label}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.count}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.volume ? `$${r.volume.toLocaleString()}` : '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={selectedLodgementMonth !== null} onOpenChange={open => !open && setSelectedLodgementMonth(null)}>
        <DialogContent className="max-w-3xl max-h-[80vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Lodgements · {lodgementDetail?.label}</DialogTitle><DialogDescription>{lodgementDetail?.count} deals · ${lodgementDetail?.volume.toLocaleString()}</DialogDescription></DialogHeader>
          <Table><TableHeader><TableRow><TableHead>Lodged</TableHead><TableHead>Client / Deal</TableHead><TableHead>Lead created</TableHead><TableHead className="text-right">Loan amount</TableHead></TableRow></TableHeader>
            <TableBody>{lodgementDetail?.leads.map(lead => <TableRow key={lead.id}>
              <TableCell>{lead.lodged_date ? format(parseISO(lead.lodged_date), 'd MMM yyyy') : '—'}</TableCell>
              <TableCell className="font-medium">{lead.first_name} {lead.last_name}{lead.opportunity_name && <div className="text-xs text-muted-foreground">{lead.opportunity_name}</div>}</TableCell>
              <TableCell>{format(parseISO(lead.created_at), 'd MMM yyyy')}</TableCell><TableCell className="text-right tabular-nums">${(lead.loan_amount || 0).toLocaleString()}</TableCell>
            </TableRow>)}</TableBody>
          </Table>
        </DialogContent>
      </Dialog>
      {/* Month drill-down dialog */}
      <Dialog open={selectedMonth !== null} onOpenChange={(open) => !open && setSelectedMonth(null)}>
        <DialogContent className="max-w-3xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>New leads · {selectedMonth?.label}</DialogTitle>
            <DialogDescription>{selectedMonth?.count} leads · ${selectedMonth?.volume.toLocaleString()} total loan amount · {selectedMonth?.lodged} lodged since</DialogDescription>
          </DialogHeader>
          {selectedMonth && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Client</TableHead>
                  <TableHead>Source</TableHead>
                  <TableHead>Referrer</TableHead>
                  <TableHead className="text-right">Loan Amount</TableHead>
                  <TableHead>Stage reached</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...selectedMonth.leads].sort((a, b) => b.created_at.localeCompare(a.created_at)).map(l => (
                  <TableRow key={l.id}>
                    <TableCell className="text-sm">{format(parseISO(l.created_at), 'd MMM yyyy')}</TableCell>
                    <TableCell className="font-medium">{l.first_name} {l.last_name}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{leadSources?.find(s => s.name === l.source)?.label || l.source || '—'}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{getReferrerName?.(l.referral_partner_id ?? null) || '—'}</TableCell>
                    <TableCell className="text-right tabular-nums">{l.loan_amount ? `$${l.loan_amount.toLocaleString()}` : '—'}</TableCell>
<TableCell className="text-sm capitalize">{stageLabel(l, settledLeadIds)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </DialogContent>
      </Dialog>

      {/* Source drill-down dialog — review & fix lead sources */}
      <Dialog open={selectedSource !== null} onOpenChange={(open) => !open && setSelectedSource(null)}>
        <DialogContent className="max-w-3xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{selectedSource?.label} · {selectedSourceLeads.length} leads</DialogTitle>
            <DialogDescription>Review these leads and change the source on any that are miscategorised.</DialogDescription>
          </DialogHeader>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Client</TableHead>
                <TableHead className="text-right">Loan Amount</TableHead>
                <TableHead>Stage reached</TableHead>
                <TableHead className="w-[200px]">Source</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {selectedSourceLeads.map(l => (
                <TableRow key={l.id}>
                  <TableCell className="text-sm">{format(parseISO(l.created_at), 'd MMM yyyy')}</TableCell>
                  <TableCell className="font-medium">{l.first_name} {l.last_name}</TableCell>
                  <TableCell className="text-right tabular-nums">{l.loan_amount ? `$${l.loan_amount.toLocaleString()}` : '—'}</TableCell>
                  <TableCell className="text-sm capitalize">{stageLabel(l, settledLeadIds)}</TableCell>
                  <TableCell>
                    <Select
                      value={l.source || ''}
                      disabled={updatingLeadId === l.id}
                      onValueChange={(v) => changeLeadSource(l, v)}
                    >
                      <SelectTrigger className="h-8 text-sm">
                        <SelectValue placeholder="Select source..." />
                      </SelectTrigger>
                      <SelectContent>
                        {(leadSources || []).map(s => (
                          <SelectItem key={s.name} value={s.name}>{s.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </DialogContent>
      </Dialog>
    </div>
  );
}
