import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AppHeader } from '@/components/AppHeader';
import { AppSideNav } from '@/components/AppSideNav';
import { useSettlements } from '@/hooks/useSettlements';
import { useBrokerActivity } from '@/hooks/useBrokerActivity';
import { useAuth } from '@/hooks/useAuth';
import { Whiteboard } from '@/components/settlements/Whiteboard';
import { SettlementKPIs } from '@/components/settlements/SettlementKPIs';
import { SettlementCharts } from '@/components/settlements/SettlementCharts';
import { DailyActivityKPIs } from '@/components/activity/DailyActivityKPIs';
import { WeeklyActivitySummary } from '@/components/activity/WeeklyActivitySummary';
import { LogActivityPanel } from '@/components/activity/LogActivityPanel';
import { ActivityTrendChart } from '@/components/activity/ActivityTrendChart';
import { ActivityLeaderboard } from '@/components/activity/ActivityLeaderboard';
import { SetTargetsPanel } from '@/components/activity/SetTargetsPanel';
import { FF } from '@/lib/ffLook';
import { supabase } from '@/integrations/supabase/client';

type ViewMode = 'whiteboard' | 'performance' | 'activity';
const VIEWS: { key: ViewMode; label: string }[] = [{ key: 'whiteboard', label: 'Whiteboard' }, { key: 'performance', label: 'Performance' }, { key: 'activity', label: 'Activity' }];

/** The settlement charts, unchanged from before the Whiteboard: read-only. */
function PerformanceView() {
  const { settlements, kpis, loading } = useSettlements();
  if (loading) return <p className="py-16 text-center text-muted-foreground">Loading settlements…</p>;
  return <div className="space-y-6">
    <div><h2 className="text-lg font-heading font-semibold mb-3">Settlements &amp; Pipeline</h2><SettlementKPIs kpis={kpis} /></div>
    <SettlementCharts settlements={settlements} />
  </div>;
}

/** Daily activity logging and targets, unchanged from before the Whiteboard. */
function ActivityView() {
  const { role, isPreviewMode, isStaff } = useAuth();
  const hasFullView = role === 'super_admin' || isStaff;
  const [brokers, setBrokers] = useState<{ id: string; name: string }[]>([]);
  const { todayActivity, weeklyTotals, targets, last30Days, leaderboard, saveActivity, saveTargets } = useBrokerActivity(undefined);
  useEffect(() => {
    if (!hasFullView || isPreviewMode) return;
    const fetchBrokers = async () => {
      const { data: roles } = await supabase.from('user_roles').select('user_id').in('role', ['broker', 'super_admin']);
      if (!roles?.length) return;
      const { data: profiles } = await supabase.from('profiles').select('user_id, full_name').in('user_id', roles.map(r => r.user_id));
      setBrokers((profiles || []).map(p => ({ id: p.user_id || '', name: p.full_name || 'Unknown' })));
    };
    fetchBrokers();
  }, [hasFullView, isPreviewMode]);
  return <div className="space-y-6">
    <div><h2 className="text-lg font-heading font-semibold mb-3">Daily &amp; Weekly Activity</h2><DailyActivityKPIs todayActivity={todayActivity} weeklyReferralMeetings={weeklyTotals.referral_meetings_booked} /></div>
    <WeeklyActivitySummary weeklyTotals={weeklyTotals} targets={targets} />
    <LogActivityPanel todayActivity={todayActivity} onSave={saveActivity} />
    {hasFullView && <SetTargetsPanel targets={targets} brokers={brokers} onSave={saveTargets} />}
    <ActivityTrendChart activities={last30Days} />
    {hasFullView && <ActivityLeaderboard data={leaderboard} />}
  </div>;
}

export default function Settlements() {
  const [params, setParams] = useSearchParams();
  const view = (VIEWS.some(v => v.key === params.get('view')) ? params.get('view') : 'whiteboard') as ViewMode;
  const setView = (key: ViewMode) => setParams(prev => { const next = new URLSearchParams(prev); if (key === 'whiteboard') next.delete('view'); else next.set('view', key); return next; }, { replace: true });

  return (
    <div className="min-h-screen bg-background">
      <AppHeader />
      <div className="flex w-full items-start">
        <AppSideNav />
        <main className="ff-paper leads-paper min-h-screen flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="ff-eyebrow">Settlements</h1>
            <div role="group" aria-label="Settlements view" className={`${FF.viewGroup} max-w-full flex-wrap`}>
              {VIEWS.map(v => <button key={v.key} type="button" aria-pressed={view === v.key} data-testid={`settlements-view-${v.key}`} onClick={() => setView(v.key)} className={`${FF.viewButton} ${view === v.key ? FF.viewOn : FF.viewOff}`}>{v.label}</button>)}
            </div>
          </div>
          {view === 'whiteboard' ? <Whiteboard /> : view === 'performance' ? <PerformanceView /> : <ActivityView />}
        </main>
      </div>
    </div>
  );
}
