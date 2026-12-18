// The automatic fact-find timeline (Day 2 / 5 / 7 reminders, Day 10 close-off warning, Day 12 close).
//   • Called every hour by the managed schedule. It does nothing for a brokerage whose "Automatic sending" switch is
//     Off, and nothing for a reminder that is Off. All rules live in _shared/reminderSchedule.ts.
//   • mode "simulate" is the TEST-only check, pressed by a signed-in staff member: it runs the same send and close
//     steps on ONE record, and only when that record has TEST in its name AND its client email is the caller's own
//     account email — so it can never email or close a real client.
// Documents reminders are never sent from here.
// deno-lint-ignore-file no-explicit-any
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3';
import { authenticateCronRequest } from '../_shared/cron-auth.ts';
import { callerIsStaff, staffOnlyResponse } from '../_shared/staffOnly.ts';
import { clientSender, sendAsBroker } from '../_shared/brokerEmail.ts';
import { emailOptedOut } from '../_shared/workflowEmail.ts';
import { DEFAULT_REMINDERS, FINAL_KEY, LINK_LABEL, TEST_PREFIX, WARNING_KEY, fill, subjectLine, type Values } from '../_shared/factFindReminders.ts';
import { deadlineAt, formatDeadline } from '../_shared/melbourneTime.ts';
import { AUTO_TRIGGERS, closeReason, runOne, type LogRow, type OutEmail, type RunDeps, type ScheduleReminder, type ScheduleState } from '../_shared/reminderSchedule.ts';

const PUBLIC_URL = 'https://connect.margin.com.au';
const SIM_LINE = 'This is a TEST of the automatic close-off, run on a TEST record. It was sent only to you. No client received it.';
const Simulate = z.object({ mode: z.literal('simulate'), lead_id: z.string().uuid(), step: z.enum(['warning', 'close']), confirm: z.literal(true) }).strict();
const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
const one = (value: any) => Array.isArray(value) ? value[0] ?? null : value ?? null;
const hash = async (token: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))).map(b => b.toString(16).padStart(2, '0')).join('');
const randomToken = () => Array.from(crypto.getRandomValues(new Uint8Array(32))).map(b => b.toString(16).padStart(2, '0')).join('');
const CLOSED = ['lost', 'settled', 'parked'];
const FIND_SELECT = 'id,deal_id,broker_id,status,created_at,close_off_paused,close_off_extended_until,leads(id,first_name,last_name,opportunity_name,email,status,wip_status,close_history),fact_find_applicants(id,name,display_order,invited_at,updated_at,signed_at)';

/** The brokerage's saved reminders that this function may send, On or Off as saved. A reminder with no saved row is Off. */
async function remindersFor(db: any, brokerId: string): Promise<ScheduleReminder[]> {
  const { data, error } = await db.from('fact_find_reminders').select('reminder_key,name,trigger_type,delay_days,grace_days,enabled,subject,body').eq('broker_id', brokerId);
  if (error) throw new Error('The reminders could not be read.');
  return (data ?? []).filter((r: any) => AUTO_TRIGGERS.includes(r.trigger_type) && DEFAULT_REMINDERS.some(d => d.key === r.reminder_key))
    .map((r: any) => ({ key: r.reminder_key, name: r.name, trigger: r.trigger_type, days: r.delay_days, graceDays: r.grace_days, enabled: !!r.enabled, subject: r.subject, body: r.body }));
}
type Boards = { lead: Map<string, string | null>; wip: Map<string, string | null> };
async function boards(db: any): Promise<Boards> {
  const [lead, wip] = await Promise.all([db.from('lead_statuses').select('name,dashboard'), db.from('wip_statuses').select('name,dashboard')]);
  if (lead.error || wip.error) throw new Error('The stages could not be read.');
  return { lead: new Map((lead.data ?? []).map((s: any) => [s.name, s.dashboard])), wip: new Map((wip.data ?? []).map((s: any) => [s.name, s.dashboard])) };
}
const dealOpen = (lead: any, b: Boards) => ![b.lead.get(lead?.status), b.wip.get(lead?.wip_status), String(lead?.status ?? '').toLowerCase(), String(lead?.wip_status ?? '').toLowerCase()].some(v => v && CLOSED.includes(v));

/** Everything the rules need about one fact find, read fresh. */
async function loadState(db: any, findId: string, automation: ScheduleState['automation'], reminders: ScheduleReminder[], b: Boards): Promise<{ state: ScheduleState; find: any; lead: any; primary: any } | null> {
  const { data: find, error } = await db.from('fact_finds').select(FIND_SELECT).eq('id', findId).maybeSingle();
  if (error) throw new Error('The fact find could not be read.');
  const lead = one(find?.leads); const people: any[] = find?.fact_find_applicants ?? []; const primary = people.find(p => p.display_order === 0) ?? null;
  if (!find || !lead || !primary) return null;
  const invitedAt: string | null = primary.invited_at ?? null;
  const logs = invitedAt ? await db.from('fact_find_reminder_log').select('id,reminder_key,status,close_at,created_at,updated_at,reason,sent_to').eq('fact_find_id', find.id).eq('cycle_at', invitedAt).eq('test', false) : { data: [], error: null };
  if (logs.error) throw new Error('The reminder log could not be read.');
  const log: LogRow[] = (logs.data ?? []).map((r: any) => ({ id: r.id, key: r.reminder_key, status: r.status, closeAt: r.close_at, at: r.updated_at ?? r.created_at, reason: r.reason, sentTo: r.sent_to }));
  const completed = people.length > 0 && people.every(p => p.signed_at);
  const history: any[] = Array.isArray(lead.close_history) ? lead.close_history : [];
  return { find, lead, primary, state: {
    automation, invitedAt, status: completed ? 'completed' : find.status === 'not_started' ? 'not_started' : 'in_progress',
    lastActivityAt: people.map(p => p.updated_at).filter(Boolean).sort().at(-1) ?? null,
    dealOpen: dealOpen(lead, b), reopenedAfterInvite: !!invitedAt && history.some(e => e?.kind === 'reopened' && e.at && new Date(e.at).getTime() > new Date(invitedAt).getTime()),
    paused: !!find.close_off_paused, extendedUntil: find.close_off_extended_until ?? null, reminders, log,
  } };
}
async function brokerName(db: any, brokerId: string) { const { data } = await db.from('profiles').select('full_name').eq('user_id', brokerId).maybeSingle(); return data?.full_name?.trim() || ''; }
async function sendReminder(db: any, brokerId: string, email: OutEmail, key: string, test: boolean) {
  const result = await sendAsBroker('fact-find-reminder', email.to, {
    templateData: { subject: email.subject, subjectLine: test ? `${TEST_PREFIX}${email.subject}` : email.subject, body: email.body, firstName: email.firstName, brokerName: '', link: email.link, linkLabel: LINK_LABEL, closeDate: email.closeDate, test, testLine: test ? SIM_LINE : undefined },
    sender: await clientSender(db, brokerId), idempotencyKey: key,
  });
  return result.ok ? { ok: true as const, id: result.id } : { ok: false as const, detail: result.detail };
}
async function mintLink(db: any, applicantId: string) {
  const token = randomToken();
  const { data, error } = await db.from('fact_find_links').insert({ applicant_id: applicantId, token_hash: await hash(token) }).select('id').single();
  return error || !data ? null : { id: data.id as string, url: `${PUBLIC_URL}/fact-find/${token}` };
}
const note = async (db: any, leadId: string, text: string) => { await db.from('notes').insert({ lead_id: leadId, author_id: null, content: text.slice(0, 2000), notify_partner: false }); };
/** One open task per problem per deal, so a person looks at it. */
async function flag(db: any, leadId: string, brokerId: string, title: string, detail: string) {
  const { data } = await db.from('tasks').select('id').eq('lead_id', leadId).eq('title', title).eq('completed', false).limit(1);
  if (data?.length) return;
  await db.from('tasks').insert({ lead_id: leadId, title, description: detail.slice(0, 1000), due_date: new Date().toISOString(), created_by: brokerId, assigned_to: brokerId });
}

/** The hourly run: every brokerage with the switch On, every unfinished fact find with an emailed invitation. */
async function runSchedule(db: any) {
  const totals: Record<string, number> = { brokerages: 0, checked: 0, sent: 0, skipped: 0, failed: 0, closed: 0, emailed_not_closed: 0, errors: 0 };
  const { data: settings, error } = await db.from('broker_email_settings').select('broker_id,reminders_auto,reminders_auto_since').eq('reminders_auto', true);
  if (error) throw new Error('The brokerages could not be read.');
  if (!settings?.length) return totals;
  const b = await boards(db);
  for (const setting of settings) {
    if (!setting.reminders_auto_since) continue;
    try {
      const reminders = await remindersFor(db, setting.broker_id);
      if (!reminders.some(r => r.enabled)) continue;
      totals.brokerages++;
      const automation = { on: true, since: setting.reminders_auto_since as string };
      const { data: finds, error: findError } = await db.from('fact_finds').select('id').eq('broker_id', setting.broker_id).neq('status', 'signed').order('created_at').limit(500);
      if (findError) throw new Error('The fact finds could not be read.');
      const name = await brokerName(db, setting.broker_id);
      for (const row of finds ?? []) {
        totals.checked++;
        try {
          let current = await loadState(db, row.id, automation, reminders, b); if (!current) continue;
          const { find, lead, primary } = current;
          const deps: RunDeps = {
            now: () => new Date(),
            state: async () => { current = await loadState(db, row.id, automation, reminders, b) ?? current; return current?.state ?? null; },
            recipient: async () => ({ email: current!.lead.email ?? null, firstName: current!.lead.first_name || String(primary.name ?? '').split(' ')[0] || '' }),
            brokerName: async () => name,
            optedOut: email => emailOptedOut(db, setting.broker_id, email),
            claim: async (key, due) => {
              const { data, error: claimError } = await db.from('fact_find_reminder_log').insert({ broker_id: setting.broker_id, lead_id: lead.id, fact_find_id: find.id, applicant_id: primary.id, cycle_at: primary.invited_at, reminder_key: key, status: 'sending', due_at: due.toISOString(), test: false }).select('id').single();
              return claimError || !data ? null : data.id as string;
            },
            release: async id => { await db.from('fact_find_reminder_log').delete().eq('id', id).eq('status', 'sending'); },
            finish: async (id, r) => { await db.from('fact_find_reminder_log').update({ status: r.status, reason: r.reason ?? null, sent_to: r.sentTo ?? null, subject: r.subject ?? null, close_at: r.closeAt?.toISOString() ?? null, resend_id: r.resendId ?? null, link_id: r.linkId ?? null, updated_at: new Date().toISOString() }).eq('id', id); },
            mintLink: () => mintLink(db, primary.id),
            dropLink: async id => { await db.from('fact_find_links').delete().eq('id', id); },
            send: (email, key) => sendReminder(db, setting.broker_id, email, key, false),
            closeCheck: async (id, reason) => { const { error: e } = await db.rpc('fact_find_scheduled_close', { _lead_id: lead.id, _log_id: id, _sent_to: null, _subject: null, _reason: reason, _check_only: true }); if (e) throw new Error(e.code === '22023' && e.message ? e.message : 'The file cannot be closed right now.'); },
            close: async (id, email, reason) => { const { data, error: e } = await db.rpc('fact_find_scheduled_close', { _lead_id: lead.id, _log_id: id, _sent_to: email.to, _subject: email.subject, _reason: reason, _check_only: false }); if (e || data?.kind !== 'closed') throw new Error(e?.code === '22023' && e.message ? e.message : 'The file was not closed.'); },
            note: text => note(db, lead.id, text),
            flag: (title, detail) => flag(db, lead.id, setting.broker_id, title, detail),
          };
          const outcome = await runOne(deps);
          if (outcome.action !== 'none') totals[outcome.action] = (totals[outcome.action] ?? 0) + 1;
        } catch (cause) { totals.errors++; console.error('Fact find reminder run failed for one fact find', cause instanceof Error ? cause.message : 'unknown error'); }
      }
    } catch (cause) { totals.errors++; console.error('Fact find reminder run failed for one brokerage', cause instanceof Error ? cause.message : 'unknown error'); }
  }
  return totals;
}

/**
 * TEST only. Runs the Day 10 warning, then the Day 12 close, on one TEST record whose client email is the caller's
 * own. It ignores the On/Off switches and the calendar (that is the point of a test), uses the saved wording, and
 * marks its log rows as test rows so they never count as a real warning.
 */
async function simulate(req: Request, body: z.infer<typeof Simulate>) {
  const auth = req.headers.get('Authorization');
  if (!auth) return reply({ error: 'Please sign in.' }, 401);
  const caller = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
  const { data: { user } } = await caller.auth.getUser();
  if (!user) return reply({ error: 'Please sign in.' }, 401);
  if (!(await callerIsStaff(caller, user.id))) return staffOnlyResponse(corsHeaders);
  const own = (user.email ?? '').trim().toLowerCase();
  // Read as the caller, so their own access rules decide whether they can see the deal at all.
  const { data: lead } = await caller.from('leads').select('id,first_name,last_name,opportunity_name,email,broker_id').eq('id', body.lead_id).maybeSingle();
  if (!lead) return reply({ error: 'You don’t have access to this deal.' }, 403);
  const label = [lead.first_name, lead.last_name, lead.opportunity_name].filter(Boolean).join(' ');
  if (!label.includes('TEST')) return reply({ error: 'A test can only run on a record with TEST (in capitals) in its name.' }, 409);
  const to = (lead.email ?? '').trim();
  if (!own || to.toLowerCase() !== own) return reply({ error: `A test can only run on a record whose client email is your own sign-in address (${user.email ?? 'none'}). This record’s email is ${to || 'empty'}.` }, 409);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const reminders = await remindersFor(db, lead.broker_id); const b = await boards(db);
  const loaded = await loadState(db, (await db.from('fact_finds').select('id').eq('deal_id', lead.id).maybeSingle()).data?.id ?? '00000000-0000-0000-0000-000000000000', { on: true, since: null }, reminders, b);
  if (!loaded) return reply({ error: 'This TEST record has no fact find. Create one first.' }, 409);
  const { find, primary, state } = loaded;
  if (state.status === 'completed') return reply({ error: 'This TEST fact find is already completed, so there is nothing to warn about or close.' }, 409);
  if (!state.dealOpen) return reply({ error: 'This TEST record is already on the Lost, Settled or Parked board. Reopen it first.' }, 409);
  const cycle = primary.invited_at ?? find.created_at ?? new Date(0).toISOString();
  const warning = reminders.find(r => r.key === WARNING_KEY); const final = reminders.find(r => r.key === FINAL_KEY);
  if (!warning || !final) return reply({ error: 'The close-off wording has not been saved for this brokerage yet. Open Settings › Reminders › Close Off and press Save on each.' }, 409);
  const values: Values = { first_name: lead.first_name?.trim() || 'there', broker_name: (await brokerName(db, lead.broker_id)) || 'Margin Finance' };
  const logRow = async (key: string) => (await db.from('fact_find_reminder_log').select('id,status').eq('fact_find_id', find.id).eq('reminder_key', key).eq('test', true).maybeSingle()).data;
  const fail = async (id: string, reason: string) => { await db.from('fact_find_reminder_log').update({ status: 'failed', reason, updated_at: new Date().toISOString() }).eq('id', id); };

  if (body.step === 'warning') {
    // A fresh test each time: earlier test rows for this record are cleared (they are test rows only).
    await db.from('fact_find_reminder_log').delete().eq('fact_find_id', find.id).eq('test', true);
    const closeAt = deadlineAt(new Date(), warning.graceDays ?? 2); const filled = { ...values, close_date: formatDeadline(closeAt) };
    const claim = await db.from('fact_find_reminder_log').insert({ broker_id: lead.broker_id, lead_id: lead.id, fact_find_id: find.id, applicant_id: primary.id, cycle_at: cycle, reminder_key: WARNING_KEY, status: 'sending', due_at: new Date().toISOString(), test: true }).select('id').single();
    if (claim.error || !claim.data) return reply({ error: 'The test could not be started. Please try again.' }, 500);
    const link = await mintLink(db, primary.id);
    if (!link) { await fail(claim.data.id, 'A personal link could not be created.'); return reply({ error: 'A personal link for the test email could not be created.' }, 500); }
    const subject = subjectLine(warning.subject, filled);
    const sent = await sendReminder(db, lead.broker_id, { to, subject, body: fill(warning.body, filled).trim(), key: WARNING_KEY, firstName: values.first_name, link: link.url, closeDate: filled.close_date }, `ff-test-${claim.data.id}`, true);
    if (sent.ok === false) { await db.from('fact_find_links').delete().eq('id', link.id); await fail(claim.data.id, sent.detail); return reply({ error: `The test warning was not accepted by the email service (${sent.detail}). Nothing was sent.` }, 502); }
    await db.from('fact_find_reminder_log').update({ status: 'sent', sent_to: to, subject, close_at: closeAt.toISOString(), resend_id: sent.id, link_id: link.id, updated_at: new Date().toISOString() }).eq('id', claim.data.id);
    await note(db, lead.id, `🧪 TEST — automatic close-off warning “${warning.name}” emailed to ${to} (run by ${user.email}). Deadline shown: ${filled.close_date}. Test only: this does not start a real timeline.`);
    return reply({ ok: true, step: 'warning', sent_to: to, deadline: filled.close_date });
  }
  const warned = await logRow(WARNING_KEY);
  if (warned?.status !== 'sent') return reply({ error: 'Send the test warning first.' }, 409);
  if (await logRow(FINAL_KEY)) await db.from('fact_find_reminder_log').delete().eq('fact_find_id', find.id).eq('reminder_key', FINAL_KEY).eq('test', true).neq('status', 'closed');
  const claim = await db.from('fact_find_reminder_log').insert({ broker_id: lead.broker_id, lead_id: lead.id, fact_find_id: find.id, applicant_id: primary.id, cycle_at: cycle, reminder_key: FINAL_KEY, status: 'sending', due_at: new Date().toISOString(), test: true }).select('id').single();
  if (claim.error || !claim.data) return reply({ error: 'This TEST record has already been through the test close. Reopen it and send the test warning again to repeat.' }, 409);
  const reason = `${closeReason(warning.days, warning.graceDays ?? final.days)} (TEST)`;
  const check = await db.rpc('fact_find_scheduled_close', { _lead_id: lead.id, _log_id: claim.data.id, _sent_to: null, _subject: null, _reason: reason, _check_only: true });
  if (check.error) { await fail(claim.data.id, check.error.message); return reply({ error: check.error.code === '22023' ? check.error.message : 'This TEST record cannot be closed right now.' }, 409); }
  const subject = subjectLine(final.subject, values);
  const sent = await sendReminder(db, lead.broker_id, { to, subject, body: fill(final.body, values).trim(), key: FINAL_KEY, firstName: values.first_name }, `ff-test-${claim.data.id}`, true);
  if (sent.ok === false) { await fail(claim.data.id, sent.detail); return reply({ error: `The test “file closed” email was not accepted (${sent.detail}). The TEST record is still open.` }, 502); }
  const closed = await db.rpc('fact_find_scheduled_close', { _lead_id: lead.id, _log_id: claim.data.id, _sent_to: to, _subject: subject, _reason: reason, _check_only: false });
  if (closed.error || closed.data?.kind !== 'closed') { await fail(claim.data.id, closed.error?.message ?? 'not closed'); return reply({ error: `The test email was sent to ${to}, but the TEST record could not be closed: ${closed.error?.message ?? 'unknown error'}.` }, 500); }
  return reply({ ok: true, step: 'close', sent_to: to, entry: closed.data });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
  try {
    const body = await req.json().catch(() => null);
    if (body?.mode === 'simulate') {
      const parsed = Simulate.safeParse(body);
      if (!parsed.success) return reply({ error: 'The request was not understood.', fields: parsed.error.flatten().fieldErrors }, 400);
      return await simulate(req, parsed.data);
    }
    // Anything else is the hourly schedule, which must carry the schedule's own credential.
    const denied = authenticateCronRequest(req);
    if (denied) return denied;
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    return reply({ ok: true, ...(await runSchedule(db)) });
  } catch (error) {
    console.error('Fact find reminders run failed', error instanceof Error ? error.message : 'unknown error');
    return reply({ ok: false, error: 'The reminder run failed.' }, 500);
  }
});
