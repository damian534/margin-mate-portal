// Manual "Send close-off email and close file" for ONE deal, pressed by a signed-in staff member who has confirmed
// the preview. mode "preview" only reads. mode "send" needs confirm: true and the exact email they were shown; the
// recipient is always the deal's own client email, read here — never an address from the browser. The email goes
// first and the file is closed (the existing Close file step) only once it was accepted. Not a scheduler: nothing
// here runs on its own, and the reminders' On/Off switches are not read.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3';
import { clientSender, sendAsBroker } from '../_shared/brokerEmail.ts';
import { emailOptedOut } from '../_shared/workflowEmail.ts';
import { callerIsStaff, staffOnlyResponse } from '../_shared/staffOnly.ts';
import { assistantRefusedResponse, isAssistantEmail } from '../_shared/assistantAccount.ts';
import { BODY_MAX, FINAL_KEY, SUBJECT_MAX } from '../_shared/factFindReminders.ts';
import { previewCloseOff, runCloseOff, type CloseOffDeps } from '../_shared/closeOff.ts';

const Request = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('preview'), lead_id: z.string().uuid() }).strict(),
  z.object({ mode: z.literal('send'), confirm: z.literal(true), lead_id: z.string().uuid(), to: z.string().min(3).max(320), subject: z.string().min(1).max(SUBJECT_MAX), body: z.string().min(1).max(BODY_MAX) }).strict(),
]);
const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
const refusal = (error: { code?: string; message?: string }) => new Error(error.code === '42501' ? 'You don’t have access to this deal.' : error.code === '22023' && error.message ? error.message : 'This file cannot be closed right now. Please try again.');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
  try {
    const auth = req.headers.get('Authorization');
    if (!auth) return reply({ error: 'Please sign in.' }, 401);
    // Everything about the deal is read and written as the signed-in person, so their own access rules apply.
    const caller = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
    const { data: { user } } = await caller.auth.getUser();
    if (!user) return reply({ error: 'Please sign in.' }, 401);
    if (!(await callerIsStaff(caller, user.id))) return staffOnlyResponse(corsHeaders);
    // The assistant's account never emails a client.
    if (isAssistantEmail(user.email)) return assistantRefusedResponse(corsHeaders);
    const parsed = Request.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return reply({ error: 'The request was not understood.', fields: parsed.error.flatten().fieldErrors }, 400);
    // Only the broker's own name and address, the brokerage's “Send as” choice and its do-not-email list are read with the service key.
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const broker = async (brokerId: string) => { const { data } = await admin.from('profiles').select('full_name,email').eq('user_id', brokerId).maybeSingle(); return { name: data?.full_name?.trim() || '', email: data?.email?.trim() || '' }; };

    const deps: CloseOffDeps = {
      deal: async (leadId) => {
        const { data, error } = await caller.from('leads').select('id,first_name,last_name,opportunity_name,email,broker_id,close_history').eq('id', leadId).maybeSingle();
        if (error) throw new Error('The deal could not be read. Please try again.');
        if (!data) return null;
        const history = Array.isArray(data.close_history) ? data.close_history as { kind?: string }[] : [];
        return { id: data.id, name: data.opportunity_name?.trim() || `${data.first_name ?? ''} ${data.last_name ?? ''}`.trim() || 'This client', firstName: data.first_name ?? '', email: data.email, brokerId: data.broker_id, closedBefore: history.filter(entry => entry?.kind === 'closed').length };
      },
      check: async (leadId) => { const { data, error } = await caller.rpc('deal_close_off_check', { _lead_id: leadId }); if (error) throw refusal(error); return data; },
      wording: async (brokerId) => {
        const { data, error } = await caller.from('fact_find_reminders').select('subject,body').eq('broker_id', brokerId).eq('reminder_key', FINAL_KEY).maybeSingle();
        if (error) throw new Error('The saved close-off wording could not be read. Please try again.');
        return data ? { subject: data.subject, body: data.body } : null;
      },
      brokerName: async (brokerId) => (await broker(brokerId)).name,
      sender: async (brokerId) => { const { from, replyTo } = await clientSender(admin, brokerId); return { from, replyTo }; },
      // Goes out as the deal's broker (or Margin Finance) with replies to the broker — the sender the preview showed.
      send: async (email, deal, key) => {
        if (deal.brokerId && await emailOptedOut(admin, deal.brokerId, email.to)) return { sent: false };
        const result = await sendAsBroker('fact-find-reminder', email.to, {
          templateData: { subject: email.subject, subjectLine: email.subject, body: email.body, firstName: deal.firstName, brokerName: '', test: false },
          sender: await clientSender(admin, deal.brokerId), idempotencyKey: key,
        });
        if (result.ok === false) throw new Error(`The email service did not accept it (${result.detail}).`);
        return { sent: true };
      },
      close: async (leadId, email) => { const { data, error } = await caller.rpc('deal_close_off_after_email', { _lead_id: leadId, _sent_to: email.to, _subject: email.subject }); if (error) throw refusal(error); return data; },
    };

    if (parsed.data.mode === 'preview') return reply(await previewCloseOff(deps, parsed.data.lead_id));
    const { lead_id, to, subject, body } = parsed.data;
    return reply(await runCloseOff(deps, lead_id, { to, subject, body }));
  } catch (error) {
    console.error('Deal close-off failed', error instanceof Error ? error.message : 'unknown error');
    return reply({ ok: false, emailed: false, error: 'Something went wrong before anything was sent. The file is still open.' }, 502);
  }
});
