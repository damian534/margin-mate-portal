import { supabase } from '@/integrations/supabase/client';
import { DEFAULT_REMINDERS, type ReminderGroup, type ReminderTrigger } from '../../supabase/functions/_shared/factFindReminders';

const db = supabase as any;

export interface Reminder { key: string; group: ReminderGroup; /** Close-off warning only; null for every other reminder. */ graceDays: number | null; name: string; trigger: ReminderTrigger; days: number; enabled: boolean; subject: string; body: string }
/** The defaults, all off — what a brokerage with nothing saved yet starts from. */
export const defaultReminders = (): Reminder[] => DEFAULT_REMINDERS.map(d => ({ key: d.key, group: d.group, graceDays: d.graceDays ?? null, name: d.name, trigger: d.trigger, days: d.days, enabled: false, subject: d.subject, body: d.body }));

/** Saved reminders for one brokerage. A default with no saved row shows as its default wording, off; a saved row is never replaced. */
export const factFindRemindersApi = {
  async load(brokerId: string): Promise<Reminder[]> {
    const { data, error } = await db.from('fact_find_reminders').select('reminder_key, name, trigger_type, delay_days, grace_days, enabled, subject, body').eq('broker_id', brokerId).order('display_order').order('reminder_key');
    if (error) throw error;
    const saved = new Map<string, any>((data ?? []).map((r: any) => [r.reminder_key, r]));
    return defaultReminders().map(d => { const r = saved.get(d.key); return r ? { key: d.key, group: d.group, graceDays: d.graceDays == null ? null : (r.grace_days ?? d.graceDays), name: r.name, trigger: r.trigger_type, days: r.delay_days, enabled: !!r.enabled, subject: r.subject, body: r.body } : d; });
  },
  async save(brokerId: string, userId: string | null, r: Reminder): Promise<void> {
    const order = DEFAULT_REMINDERS.findIndex(d => d.key === r.key) + 1;
    const saved = await db.from('fact_find_reminders').upsert({ broker_id: brokerId, reminder_key: r.key, name: r.name.trim(), trigger_type: r.trigger, delay_days: r.days, grace_days: r.graceDays, channel: 'email', enabled: r.enabled, subject: r.subject.trim(), body: r.body, display_order: order, updated_by: userId }, { onConflict: 'broker_id,reminder_key' }).select('id');
    if (saved.error) throw saved.error;
    if (!saved.data?.length) throw new Error('The reminder could not be saved');
  },
  /** Sends the given wording to the signed-in person's own address only; the server picks the recipient. */
  async sendTest(r: Pick<Reminder, 'key' | 'subject' | 'body' | 'graceDays'>): Promise<string> {
    const { data, error } = await supabase.functions.invoke('fact-find-reminder-test', { body: { key: r.key, subject: r.subject, body: r.body, ...(r.graceDays != null ? { grace_days: r.graceDays } : {}) } });
    if (error) {
      let message = 'The test email could not be sent. Please try again.';
      try { const detail = await (error as any).context?.json?.(); if (detail?.error) message = detail.error; } catch { /* keep the plain message */ }
      throw new Error(message);
    }
    if (!data?.ok) throw new Error(data?.error || 'The test email could not be sent. Please try again.');
    return data.sent_to as string;
  },
};
