import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3';

const shell = (body: string) => `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Margin Finance — Message preferences</title></head><body style="font-family:Poppins,Arial,sans-serif;max-width:480px;margin:48px auto;padding:0 24px;color:#1a1a1a">${body}</body></html>`;
const page = (text: string, status = 200) => new Response(shell(`<main><h1 style="font-size:22px">Message preferences</h1><p>${text}</p></main>`), { status, headers: { ...corsHeaders, 'Content-Type': 'text/html; charset=utf-8' } });

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const token = z.string().uuid().safeParse(new URL(req.url).searchParams.get('t'));
  if (!token.success) return page('This link is invalid.', 400);
  const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
  const { data: record } = await db.from('client_workflow_unsubscribe').select('broker_id,lead_id,channel,recipient').eq('token', token.data).maybeSingle();
  if (!record) return page('This link is no longer available.', 404);
  if (req.method === 'GET') {
    return new Response(shell('<h1 style="font-size:22px">Stop automated follow-ups?</h1><p>You will no longer receive automated follow-up messages from Margin Finance.</p><form method="post"><button type="submit" style="font:inherit;padding:10px 18px;border:0;border-radius:6px;background:#c8102e;color:#fff;cursor:pointer">Stop automated messages</button></form>'), { headers: { ...corsHeaders, 'Content-Type': 'text/html; charset=utf-8' } });
  }
  if (req.method !== 'POST') return page('Method not allowed.', 405);
  const recipient = record.channel === 'email' ? record.recipient.trim().toLowerCase() : record.recipient;
  const { error } = await db.from('client_workflow_optouts')
    .upsert({ broker_id: record.broker_id, channel: record.channel, recipient }, { onConflict: 'broker_id,channel,recipient' });
  if (error) return page('We could not save your preference. Please try again.', 500);
  if (record.channel === 'email') {
    // Stop every running workflow for this person straight away: this lead, and any other lead of the brokerage with the same address.
    const { data: sameAddress } = await db.from('leads').select('id').eq('broker_id', record.broker_id)
      .ilike('email', recipient.replace(/[\\%_]/g, c => `\\${c}`)).limit(200);
    const leadIds = [...new Set([record.lead_id, ...(sameAddress ?? []).map(lead => lead.id)])];
    const { error: exitError } = await db.from('workflow_enrollments')
      .update({ status: 'exited', exit_reason: 'opted_out', finished_at: new Date().toISOString(), recheck: false })
      .eq('broker_id', record.broker_id).eq('status', 'active').in('lead_id', leadIds);
    // The worker also checks the opt-out before every step, so a failure here cannot lead to another email.
    if (exitError) console.error('Could not end workflows after opt-out', exitError.code);
  }
  return page('You will no longer receive automated follow-ups on this channel from this brokerage.');
});
