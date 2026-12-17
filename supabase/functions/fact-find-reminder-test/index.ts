// "Send test to myself" for the Reminders settings (Fact Find, Documents and Close Off). The ONLY recipient is the signed-in staff member's own
// account email, read from their session on the server — the request carries wording only, never an address, a client
// or a deal. The email uses sample names and the fact find test preview link, never a client's personal link.
// It leaves from exactly the sender a client would see: the brokerage's saved “Send as” choice, replies to the broker.
// This is not a reminder engine: nothing here reads clients or runs on a schedule.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3';
import { clientSender, sendAsBroker } from '../_shared/brokerEmail.ts';
import { callerIsStaff, staffOnlyResponse } from '../_shared/staffOnly.ts';
import { BODY_MAX, DAYS_MAX, DEFAULT_REMINDERS, SUBJECT_MAX, TEST_LINK, groupOf, linkLabelFor, reminderProblems, sampleValues, testSubject } from '../_shared/factFindReminders.ts';

// Which reminder it is only picks the sample details (documents list, close date) and the button label.
const KEYS = DEFAULT_REMINDERS.map(d => d.key) as [string, ...string[]];
// key is optional so a screen loaded before this change still sends its fact find test.
const Wording = z.object({ key: z.enum(KEYS).default(KEYS[0]), subject: z.string().min(1).max(SUBJECT_MAX), body: z.string().min(1).max(BODY_MAX), grace_days: z.number().int().min(1).max(DAYS_MAX).optional(), broker_id: z.string().uuid().optional() }).strict();
const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
  try {
    const auth = req.headers.get('Authorization');
    if (!auth) return reply({ error: 'Please sign in.' }, 401);
    const caller = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
    const { data: { user } } = await caller.auth.getUser();
    if (!user) return reply({ error: 'Please sign in.' }, 401);
    if (!(await callerIsStaff(caller, user.id))) return staffOnlyResponse(corsHeaders);
    const own = (user.email ?? '').trim();
    if (!own) return reply({ error: 'Your account has no email address to send a test to.' }, 400);

    const parsed = Wording.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return reply({ error: 'Check the subject and message.', fields: parsed.error.flatten().fieldErrors }, 400);
    const problems = reminderProblems({ name: 'test', days: 1, subject: parsed.data.subject, body: parsed.data.body });
    if (problems.subject || problems.body) return reply({ error: problems.subject || problems.body, fields: problems }, 400);

    // Whose brokerage: the caller's own, or — for a super admin only — the one they are viewing. Only the sender is read with the service key.
    const [{ data: mine }, { data: superAdmin }] = await Promise.all([caller.rpc('get_my_broker_id', { _user_id: user.id }), caller.rpc('is_super_admin', { _user_id: user.id })]);
    const brokerId = parsed.data.broker_id ?? mine ?? user.id;
    if (brokerId !== mine && brokerId !== user.id && !superAdmin) return reply({ error: 'You cannot send a test for another brokerage.' }, 403);
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const sender = await clientSender(admin, brokerId);

    const sample = sampleValues(parsed.data.key, parsed.data.grace_days);
    const result = await sendAsBroker('fact-find-reminder', own, {
      templateData: { subject: parsed.data.subject, subjectLine: testSubject(parsed.data.subject, sample), body: parsed.data.body, firstName: sample.first_name, brokerName: sample.broker_name, documents: sample.documents_outstanding, closeDate: sample.close_date, linkLabel: linkLabelFor(groupOf(parsed.data.key)), link: TEST_LINK, test: true },
      sender,
    });
    if (result.ok === false) { console.error('Fact find reminder test was not accepted', result.detail); return reply({ error: `The test email was not accepted by the email service (${result.detail}). Nothing was sent.` }, 502); }
    return reply({ ok: true, sent_to: own, from: sender.from, reply_to: sender.replyTo });
  } catch (error) {
    console.error('Fact find reminder test failed', error instanceof Error ? error.message : 'unknown error');
    return reply({ error: 'The test email could not be sent. Please try again.' }, 502);
  }
});
