import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AppHeader } from '@/components/AppHeader';
import { AppSideNav } from '@/components/AppSideNav';
import { useBrokerActivity } from '@/hooks/useBrokerActivity';
import { useAuth } from '@/hooks/useAuth';
import { Whiteboard } from '@/components/settlements/Whiteboard';
import { TargetsTab } from '@/components/settlements/TargetsTab';
import { PerformanceTab } from '@/components/settlements/PerformanceTab';
import { AttentionTab, useAttentionCount } from '@/components/settlements/AttentionTab';
import { DealPanel } from '@/components/settlements/DealPanel';
import { DailyActivityKPIs } from '@/components/activity/DailyActivityKPIs';
import { WeeklyActivitySummary } from '@/components/activity/WeeklyActivitySummary';
import { LogActivityPanel } from '@/components/activity/LogActivityPanel';
import { ActivityTrendChart } from '@/components/activity/ActivityTrendChart';
import { ActivityLeaderboard } from '@/components/activity/ActivityLeaderboard';
import { SetTargetsPanel } from '@/components/activity/SetTargetsPanel';
import { FF } from '@/lib/ffLook';
import { supabase } from '@/integrations/supabase/client';

type ViewMode = 'whiteboard' | 'targets' | 'performance' | 'activity' | 'attention';
const VIEWS: { key: ViewMode; label: string }[] = [{ key: 'whiteboard', label: 'Whiteboard' }, { key: 'targets', label: 'Quarterly Targets' }, { key: 'performance', label: 'Performance' }, { key: 'activity', label: 'Activity' }, { key: 'attention', label: 'Needs attention' }];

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
  const attention = useAttentionCount();

  return (
    <div className="min-h-screen bg-background">
      <AppHeader />
      <div className="flex w-full items-start">
        <AppSideNav />
        <main className="ff-paper leads-paper min-h-screen flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="ff-eyebrow">Settlements</h1>
            <div role="group" aria-label="Settlements view" className={`${FF.viewGroup} max-w-full flex-wrap`}>
              {VIEWS.map(v => <button key={v.key} type="button" aria-pressed={view === v.key} data-testid={`settlements-view-${v.key}`} onClick={() => setView(v.key)} className={`${FF.viewButton} ${view === v.key ? FF.viewOn : FF.viewOff}`}>{v.label}{v.key === 'attention' && attention > 0 && <span data-testid="attention-badge" aria-label={`${attention} need attention`} className="rounded-full bg-muted px-1.5 text-[10px] font-bold tabular-nums text-muted-foreground">{attention}</span>}</button>)}
            </div>
          </div>
          {view === 'whiteboard' ? <Whiteboard /> : view === 'targets' ? <TargetsTab /> : view === 'performance' ? <PerformanceTab /> : view === 'attention' ? <AttentionTab /> : <ActivityView />}
          <DealPanel />
        </main>
      </div>
    </div>
  );
}
