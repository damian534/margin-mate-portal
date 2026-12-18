import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, FlaskConical, Loader2, Pause, Play } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { findName, type FactFindRow } from '@/lib/factFindBroker';
import { extendUntil, scheduleReminders, scheduleState, testEligible, type Automation, type SavedReminderRow } from '@/lib/factFindSchedule';
import { blockedReason, timeline, type TimelineState } from '../../../supabase/functions/_shared/reminderSchedule';
import { formatWhen } from '../../../supabase/functions/_shared/melbourneTime';
import { toast } from 'sonner';

const db = supabase as any;
const TONE: Record<TimelineState, string> = { sent: 'bg-success/10 text-success border-success/30', closed: 'bg-success/10 text-success border-success/30', skipped: 'bg-warning/15 text-foreground border-warning/50', failed: 'bg-destructive/10 text-destructive border-destructive/40', sending: 'bg-warning/15 text-foreground border-warning/50', upcoming: 'bg-primary/10 text-primary border-primary/30', off: 'bg-muted text-muted-foreground border-border', before_switch: 'bg-muted text-muted-foreground border-border', missed: 'bg-muted text-muted-foreground border-border', not_applicable: 'bg-muted text-muted-foreground border-border' };
const WORD: Record<TimelineState, string> = { sent: 'Sent', closed: 'Closed', skipped: 'Not sent', failed: 'Failed', sending: 'Check', upcoming: 'Due', off: 'Off', before_switch: 'Not sent', missed: 'Dropped', not_applicable: 'Not applicable' };
type Hold = 'pause' | 'resume' | 'extend' | 'clear_extension';

/**
 * The automatic fact-find timeline for one file: what was sent, what was skipped and why, what is still to come, and
 * the staff controls to pause it or extend the deadline (each recorded). It reads the same rules the hourly job uses.
 * The TEST buttons appear only on a TEST record whose client email is your own, and the server checks that again.
 */
export function CloseOffSchedulePanel({ find, dealOpen, sample, ownEmail, disabled, onChanged }: { find: FactFindRow; dealOpen: boolean; sample?: boolean; ownEmail?: string | null; disabled?: boolean; onChanged: () => void | Promise<void> }) {
  const brokerId = find.broker_id; const [busy, setBusy] = useState<string | null>(null); const [date, setDate] = useState(''); const [reason, setReason] = useState('');
  const [testing, setTesting] = useState<'warning' | 'close' | null>(null);
  const { data } = useQuery<{ rows: SavedReminderRow[]; automation: Automation }>({
    queryKey: ['fact-find-schedule', brokerId, !!sample], enabled: !!sample || !!brokerId, staleTime: 30_000,
    queryFn: async () => {
      if (sample) return { rows: [], automation: { on: false, since: null } };
      const [rows, settings] = await Promise.all([
        db.from('fact_find_reminders').select('reminder_key,name,trigger_type,delay_days,grace_days,enabled,subject,body').eq('broker_id', brokerId),
        db.from('broker_email_settings').select('reminders_auto,reminders_auto_since').eq('broker_id', brokerId).maybeSingle(),
      ]);
      if (rows.error) throw rows.error; if (settings.error) throw settings.error;
      return { rows: rows.data ?? [], automation: { on: !!settings.data?.reminders_auto, since: settings.data?.reminders_auto_since ?? null } };
    },
  });
  if (!data) return null;
  const now = new Date(); const state = scheduleState(find, scheduleReminders(data.rows), data.automation, dealOpen);
  if (state.status === 'completed') return null;
  const blocked = blockedReason(state, now); const lines = timeline(state, now); const name = findName(find); const to = find.leads?.email?.trim() || 'no email on the deal';
  const canTest = !sample && testEligible(find, ownEmail);
  const hold = async (action: Hold, until?: Date | null) => {
    if (sample) { toast.info('Sample mode — nothing is saved.'); return; }
    setBusy(action);
    try {
      const { error } = await db.rpc('fact_find_close_off_hold', { _fact_find_id: find.id, _action: action, _until: until ? until.toISOString() : null, _reason: reason.trim() || null });
      if (error) throw new Error(error.code === '42501' ? 'You don’t have access to this fact find.' : error.code === '22023' && error.message ? error.message : 'Could not save this. Please try again.');
      toast.success(action === 'pause' ? 'Paused for this file' : action === 'resume' ? 'Resumed for this file' : action === 'extend' ? `Extended — nothing automatic before ${formatWhen(until!)}` : 'Extension removed', { description: 'Recorded in the audit trail. Nothing was sent to the client.' });
      setReason(''); setDate(''); await onChanged();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  };
  const runTest = async (step: 'warning' | 'close') => {
    setTesting(null); setBusy(`test-${step}`);
    try {
      const { data: result, error } = await supabase.functions.invoke('fact-find-reminders-run', { body: { mode: 'simulate', lead_id: find.deal_id, step, confirm: true } });
      let message = result?.error as string | undefined;
      if (error) { try { message = (await (error as any).context?.json?.())?.error; } catch { /* keep the plain message */ } message ||= 'The test could not be run. Please try again.'; }
      if (message || !result?.ok) throw new Error(message || 'The test could not be run. Please try again.');
      toast.success(step === 'warning' ? `Test warning sent to ${result.sent_to}` : `Test “file closed” email sent to ${result.sent_to} and this TEST record closed`, { description: step === 'warning' ? `Deadline shown in the email: ${result.deadline}. Now run the Day 12 test.` : 'It is on the Lost board and can be reopened. Check the audit trail below.', duration: 15_000 });
      await onChanged();
    } catch (e) { toast.error('Test not completed', { description: (e as Error).message, duration: 15_000 }); await onChanged(); }
    finally { setBusy(null); }
  };
  const until = extendUntil(date); const untilOk = !!until && until.getTime() > Date.now();
  return <section className="ff-card p-4 sm:p-5 space-y-4" aria-label="Automatic reminders and close-off" data-testid="close-off-schedule" data-running={!blocked}>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><h2 className="text-lg font-semibold flex items-center gap-2"><CalendarClock className="w-5 h-5 text-primary" />Automatic reminders and close-off</h2></div>
    <p className="text-sm rounded-md border px-3 py-2" data-testid="schedule-status">{blocked ? <><span className="font-semibold">Nothing automatic is running for this file.</span> {blocked}</> : <><span className="font-semibold">Running for this file.</span> Reminders that are On go at 9:00 am Melbourne time. A file is closed only after its warning was sent and that warning’s deadline has passed.</>}</p>
    <ul className="divide-y divide-border" data-testid="schedule-lines">{lines.map(line => <li key={line.key} data-testid={`schedule-${line.key}`} data-state={line.state} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2 text-sm">
      <span className="font-medium min-w-0 basis-56 break-words">{line.name}</span>
      <span className={`inline-flex shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${TONE[line.state]}`}>{WORD[line.state]}</span>
      <span className="text-muted-foreground min-w-0 flex-1 basis-64 break-words">{line.when ? `${line.when} · ` : ''}{line.text}</span>
    </li>)}</ul>
    <div className="space-y-3 border-t pt-3">
      <p className="text-sm font-medium">Pause or extend for this file</p>
      <p className="text-xs text-muted-foreground">Use this when the client has asked for more time or you are talking to them. A paused or extended file is never warned or closed automatically. Each change is recorded with your name; nothing is sent to the client.</p>
      <div className="space-y-1 max-w-xl"><Label htmlFor="hold-reason" className="text-xs">Reason (optional, shown in the audit trail)</Label><Input id="hold-reason" className="h-11 sm:h-9" maxLength={300} placeholder="e.g. Client overseas until the 5th" value={reason} onChange={event => setReason(event.target.value)} /></div>
      <div className="flex flex-wrap items-end gap-2">
        {find.close_off_paused
          ? <Button type="button" className="h-11 sm:h-9 gap-1.5" disabled={disabled || !!busy} data-testid="hold-resume" onClick={() => void hold('resume')}>{busy === 'resume' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}Resume automatic reminders</Button>
          : <Button type="button" variant="outline" className="h-11 sm:h-9 gap-1.5" disabled={disabled || !!busy} data-testid="hold-pause" onClick={() => void hold('pause')}>{busy === 'pause' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Pause className="w-4 h-4" />}Pause for this file</Button>}
        <div className="space-y-1"><Label htmlFor="hold-until" className="text-xs">Extend the deadline to (5:00 pm Melbourne time that day)</Label><Input id="hold-until" type="date" className="h-11 sm:h-9 w-48" value={date} onChange={event => setDate(event.target.value)} /></div>
        <Button type="button" variant="outline" className="h-11 sm:h-9" disabled={disabled || !!busy || !untilOk} data-testid="hold-extend" onClick={() => void hold('extend', until)}>{busy === 'extend' && <Loader2 className="w-4 h-4 animate-spin mr-1.5" />}Extend deadline</Button>
        {find.close_off_extended_until && <Button type="button" variant="ghost" className="h-11 sm:h-9" disabled={disabled || !!busy} data-testid="hold-clear" onClick={() => void hold('clear_extension')}>Remove extension</Button>}
      </div>
      {find.close_off_extended_until && <p className="text-xs text-muted-foreground" data-testid="hold-extended">Extended: nothing automatic before {formatWhen(new Date(find.close_off_extended_until))} (Melbourne time).</p>}
    </div>
    {canTest && <div className="space-y-2 rounded-md border border-dashed border-warning/60 p-3" data-testid="schedule-test">
      <p className="text-sm font-semibold flex items-center gap-2"><FlaskConical className="w-4 h-4" />TEST only — check the Day 10 / Day 12 path on this record</p>
      <p className="text-xs text-muted-foreground">These buttons appear because this record has TEST in its name and its client email is your own ({to}). They run the real warning and close steps on this record straight away, whatever the switches and dates say, and email only you. They are refused on any other record.</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="h-11 sm:h-9" disabled={disabled || !!busy} data-testid="test-warning" onClick={() => setTesting('warning')}>{busy === 'test-warning' && <Loader2 className="w-4 h-4 animate-spin mr-1.5" />}1. Send the test warning to me</Button>
        <Button type="button" variant="outline" className="h-11 sm:h-9" disabled={disabled || !!busy} data-testid="test-close" onClick={() => setTesting('close')}>{busy === 'test-close' && <Loader2 className="w-4 h-4 animate-spin mr-1.5" />}2. Send the test “file closed” email and close this TEST record</Button>
      </div>
    </div>}
    <AlertDialog open={!!testing} onOpenChange={next => { if (!next) setTesting(null); }}>
      <AlertDialogContent data-testid="schedule-test-confirm">
        <AlertDialogHeader><AlertDialogTitle>{testing === 'close' ? `Send the test “file closed” email and close ${name}?` : `Send the test close-off warning for ${name}?`}</AlertDialogTitle>
          <AlertDialogDescription>Record: {name}. The email goes to {to} — your own address — marked [TEST]. {testing === 'close' ? 'This TEST record is then closed and moved to the Lost board with its links cancelled, exactly as the automatic Day 12 close does. Nothing is deleted and it can be reopened.' : 'It uses the saved “close-off warning” wording and shows the deadline a client would be given. The record is not closed.'}</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction data-testid="schedule-test-go" onClick={() => void runTest(testing!)}>{testing === 'close' ? 'Send test and close this TEST record' : 'Send test warning to me'}</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </section>;
}
