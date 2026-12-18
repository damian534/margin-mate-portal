import { supabase } from '@/integrations/supabase/client';
import { DEFAULT_REMINDERS, FINAL_KEY, WARNING_KEY, asSendAs, type ReminderGroup, type ReminderTrigger, type SendAs } from '../../supabase/functions/_shared/factFindReminders';

const db = supabase as any;

export interface Reminder { key: string; group: ReminderGroup; /** Close-off warning only; null for every other reminder. */ graceDays: number | null; name: string; trigger: ReminderTrigger; days: number; enabled: boolean; subject: string; body: string }
/** The brokerage's saved “Send as” choice and the broker whose name and address the emails use. */
export interface SenderInfo { sendAs: SendAs; brokerName: string; brokerEmail: string }
/** Whether this brokerage's Fact Find and Close Off reminders send by themselves, and since when. Off unless the broker switched it on. */
export interface AutomationInfo { on: boolean; since: string | null }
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
    // The file closes at the deadline the warning names, so the final step's days always follow the warning's grace days.
    if (r.key === WARNING_KEY && r.graceDays != null) {
      const synced = await db.from('fact_find_reminders').update({ delay_days: r.graceDays }).eq('broker_id', brokerId).eq('reminder_key', FINAL_KEY);
      if (synced.error) throw synced.error;
    }
  },
  async loadAutomation(brokerId: string): Promise<AutomationInfo> {
    const { data, error } = await db.from('broker_email_settings').select('reminders_auto, reminders_auto_since').eq('broker_id', brokerId).maybeSingle();
    if (error) throw error;
    return { on: !!data?.reminders_auto, since: data?.reminders_auto_since ?? null };
  },
  /** Switches automatic sending for the whole brokerage. The server checks who may do it and stamps the time: nothing that fell due earlier is ever sent. */
  async setAutomation(brokerId: string, on: boolean): Promise<AutomationInfo> {
    const { data, error } = await db.rpc('reminders_set_automation', { _broker_id: brokerId, _on: on });
    if (error) throw new Error(error.code === '42501' ? 'Only the broker can switch automatic sending on or off.' : 'Automatic sending could not be changed. Please try again.');
    return { on: !!data?.on, since: data?.since ?? null };
  },
  /** Who this brokerage's client emails come from. No saved choice means Broker. */
  async loadSender(brokerId: string): Promise<SenderInfo> {
    const [settings, profile] = await Promise.all([
      db.from('broker_email_settings').select('client_email_send_as').eq('broker_id', brokerId).maybeSingle(),
      db.from('profiles').select('full_name, email').eq('user_id', brokerId).maybeSingle(),
    ]);
    if (settings.error) throw settings.error; if (profile.error) throw profile.error;
    return { sendAs: asSendAs(settings.data?.client_email_send_as), brokerName: profile.data?.full_name?.trim() || '', brokerEmail: profile.data?.email?.trim() || '' };
  },
  /** Saves the choice for the whole brokerage; every other email setting is left as it is. */
  async saveSendAs(brokerId: string, sendAs: SendAs): Promise<void> {
    const saved = await db.from('broker_email_settings').upsert({ broker_id: brokerId, client_email_send_as: sendAs }, { onConflict: 'broker_id' }).select('broker_id');
    if (saved.error) throw saved.error;
    if (!saved.data?.length) throw new Error('The sender could not be saved');
  },
  /** Sends the given wording to the signed-in person's own address only; the server picks the recipient and the sender. */
  async sendTest(r: Pick<Reminder, 'key' | 'subject' | 'body' | 'graceDays'>, brokerId?: string | null): Promise<string> {
    const { data, error } = await supabase.functions.invoke('fact-find-reminder-test', { body: { key: r.key, subject: r.subject, body: r.body, ...(r.graceDays != null ? { grace_days: r.graceDays } : {}), ...(brokerId ? { broker_id: brokerId } : {}) } });
    if (error) {
      let message = 'The test email could not be sent. Please try again.';
      try { const detail = await (error as any).context?.json?.(); if (detail?.error) message = detail.error; } catch { /* keep the plain message */ }
      throw new Error(message);
    }
    if (!data?.ok) throw new Error(data?.error || 'The test email could not be sent. Please try again.');
    return data.sent_to as string;
  },
};
