import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { AppHeader } from '@/components/AppHeader';
import { AppSideNav } from '@/components/AppSideNav';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { FF } from '@/lib/ffLook';
import { useCommissionAccess } from '@/hooks/useCommissionAccess';
import { loadDashboard } from '@/lib/commissionsApi';
import { fyLabel, fyList, fyOf, isDrillKind, latestCompleted, monthLabel, type DrillKind } from '@/lib/commissions';
import { CommissionOverview } from '@/components/commissions/CommissionOverview';
import { CommissionLoans } from '@/components/commissions/CommissionLoans';
import { CommissionAccess } from '@/components/commissions/CommissionAccess';
import { CommissionDrilldown } from '@/components/commissions/CommissionDrilldown';

type View = 'overview' | 'loans' | 'access';
const ALL = '__all__';

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-background"><AppHeader /><div className="flex w-full items-start"><AppSideNav />
    <main className="ff-paper leads-paper commissions-look min-h-screen flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-6 space-y-4">{children}</main></div></div>;
}

export default function Commissions() {
  const { access, loading } = useCommissionAccess();
  const [params, setParams] = useSearchParams();
  const set = (key: string, value: string | null) => setParams(previous => { const next = new URLSearchParams(previous); if (value) next.set(key, value); else next.delete(key); return next; }, { replace: true });
  const views: { key: View; label: string }[] = [{ key: 'overview', label: 'Overview' }, { key: 'loans', label: 'Loans' }, ...(access.is_admin ? [{ key: 'access' as View, label: 'Access' }] : [])];
  const view = (views.some(v => v.key === params.get('view')) ? params.get('view') : 'overview') as View;
  // The book in the address only narrows what the super admin sees; anyone else's request is answered for their own books.
  const asked = params.get('book');
  const book = access.is_admin && asked && access.books.includes(asked) ? asked : null;
  const dashboard = useQuery({ queryKey: ['commission-dashboard', book], queryFn: () => loadDashboard(book), enabled: access.can_view });

  if (loading) return <Shell><p className="text-sm text-muted-foreground">Loading…</p></Shell>;
  if (!access.can_view) return <Shell><div className={FF.empty} data-testid="commissions-denied">
    <p className="text-sm font-semibold text-foreground">You don’t have access to Commissions.</p><p>Ask Damian if you need to see a commission book.</p></div></Shell>;

  const months = dashboard.data?.months ?? [];
  const fallback = latestCompleted(months) ?? months[months.length - 1] ?? null;
  const month = months.find(m => m.month === params.get('month')) ?? fallback;
  const years = fyList(months);
  const fy = years.includes(Number(params.get('fy'))) ? Number(params.get('fy')) : month ? fyOf(month.month) : years[0];
  // A card's detail list is part of the address, so Back or closing it returns to the same month, year and book.
  const detail: DrillKind | null = view === 'overview' && isDrillKind(params.get('detail')) ? params.get('detail') as DrillKind : null;
  const span = params.get('span') === 'fy' ? 'fy' : 'month';
  const openDetail = (kind: DrillKind) => setParams(previous => { const next = new URLSearchParams(previous); next.set('detail', kind); next.delete('span'); return next; });
  const pickMonth = (value: string) => setParams(previous => { const next = new URLSearchParams(previous); next.set('month', value); next.delete('fy'); return next; }, { replace: true });
  const scopeLabel = book ?? (access.is_admin ? 'All books' : access.books.join(', '));

  return <Shell>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="com-hero">Commissions</h1><p className="text-sm text-muted-foreground">Funds under management, trail, upfront and clawbacks · {scopeLabel}</p></div>
      <div role="group" aria-label="Commissions view" className={`${FF.viewGroup} max-w-full flex-wrap`}>
        {views.map(v => <button key={v.key} type="button" aria-pressed={view === v.key} data-testid={`commissions-view-${v.key}`} onClick={() => set('view', v.key === 'overview' ? null : v.key)}
          className={`${FF.viewButton} ${view === v.key ? FF.viewOn : FF.viewOff}`}>{v.label}</button>)}
      </div>
    </div>
    {view === 'access' && access.is_admin ? <CommissionAccess /> : dashboard.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p>
      : dashboard.isError || !month ? <p className={FF.empty}>{dashboard.isError ? 'Commission figures could not be loaded.' : 'No commission data has been imported yet.'}</p> : <>
        <div className="flex flex-wrap items-center gap-2" data-testid="commission-filters">
          {access.is_admin ? <Select value={book ?? ALL} onValueChange={value => set('book', value === ALL ? null : value)}>
            <SelectTrigger className="h-9 w-72" aria-label="Book"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value={ALL}>All books</SelectItem>{access.books.map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}</SelectContent>
          </Select> : <span className={`${FF.chip} border-primary/30 bg-primary/10 text-primary`} data-testid="commission-scope">{scopeLabel}</span>}
          <Select value={month.month} onValueChange={pickMonth}>
            <SelectTrigger className="h-9 w-48" aria-label="Month"><SelectValue /></SelectTrigger>
            <SelectContent>{[...months].reverse().map(m => <SelectItem key={m.month} value={m.month}>{monthLabel(m.month, m.partial)}</SelectItem>)}</SelectContent>
          </Select>
          {view === 'overview' && <Select value={String(fy)} onValueChange={value => set('fy', value)}>
            <SelectTrigger className="h-9 w-28" aria-label="Financial year"><SelectValue /></SelectTrigger>
            <SelectContent>{years.map(y => <SelectItem key={y} value={String(y)}>{fyLabel(y)}</SelectItem>)}</SelectContent>
          </Select>}
        </div>
        {view === 'loans' ? <CommissionLoans month={month.month} partial={month.partial} book={book} showBook={access.is_admin && !book} />
          : <><CommissionOverview months={months} month={month} fy={fy} isAdmin={access.is_admin} scopeLabel={scopeLabel} onOpen={openDetail} />
            {detail && <CommissionDrilldown kind={detail} months={months} month={month} fy={fy} book={book} books={access.books} isAdmin={access.is_admin} scopeLabel={scopeLabel}
              span={span} onSpan={value => set('span', value === 'fy' ? 'fy' : null)} onMonth={pickMonth} onBook={value => set('book', value)}
              onClose={() => setParams(previous => { const next = new URLSearchParams(previous); next.delete('detail'); next.delete('span'); return next; }, { replace: true })} />}</>}
      </>}
  </Shell>;
}
