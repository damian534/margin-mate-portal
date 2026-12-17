// "Send test to myself" for the Fact Find Reminders settings. The ONLY recipient is the signed-in staff member's own
// account email, read from their session on the server — the request carries wording only, never an address, a client
// or a deal. The email uses sample names and the fact find test preview link, never a client's personal link.
// This is not a reminder engine: nothing here reads clients or runs on a schedule.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3';
import { sendTemplateEmail } from '../_shared/transactional-email-templates/send-email.ts';
import { callerIsStaff, staffOnlyResponse } from '../_shared/staffOnly.ts';
import { BODY_MAX, SAMPLE, SUBJECT_MAX, TEST_LINK, reminderProblems, testSubject } from '../_shared/factFindReminders.ts';

const Wording = z.object({ subject: z.string().min(1).max(SUBJECT_MAX), body: z.string().min(1).max(BODY_MAX) }).strict();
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

    const result = await sendTemplateEmail('fact-find-reminder', own, {
      templateData: { subject: parsed.data.subject, subjectLine: testSubject(parsed.data.subject), body: parsed.data.body, firstName: SAMPLE.first_name, brokerName: SAMPLE.broker_name, link: TEST_LINK, test: true },
    });
    if (!result.sent) return reply({ error: `${own} has unsubscribed from or bounced Connect emails, so the test was not sent.` }, 409);
    return reply({ ok: true, sent_to: own });
  } catch (error) {
    console.error('Fact find reminder test failed', error instanceof Error ? error.message : 'unknown error');
    return reply({ error: 'The test email could not be sent. Please try again.' }, 502);
  }
});
