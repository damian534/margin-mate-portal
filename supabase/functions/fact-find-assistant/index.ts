// "Ask Assistant" on the Next steps: records the request and sends one signed notice to the assistant's own address.
// Nothing here emails or messages a client.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { callerIsStaff } from '../_shared/staffOnly.ts';
import { handleAssistant, type AssistantDeps } from './handler.ts';

const url = Deno.env.get('SUPABASE_URL')!; const anon = Deno.env.get('SUPABASE_ANON_KEY')!; const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const TIMEOUT_MS = 10_000;

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' });
  try {
    const auth = req.headers.get('Authorization') ?? '';
    const caller = createClient(url, anon, { global: { headers: { Authorization: auth } } });
    const db = createClient(url, service);
    const run = async (factFindId: string, step: string, callerId: string, checkOnly: boolean) => {
      const { data, error } = await db.rpc('fact_find_assistant_create', { _fact_find_id: factFindId, _step: step, _requested_by: callerId, _check_only: checkOnly });
      if (!error) return { data, error: null };
      // The database's own plain-English refusals are safe to show; anything else is not.
      return { data: null, error: error.code === '22023' || error.code === '42501' ? error.message : error.code === '23505' ? 'The assistant already has this step.' : 'Could not ask the assistant. Please try again.' };
    };
    const deps: AssistantDeps = {
      async caller() {
        if (!auth.startsWith('Bearer ')) return null;
        const { data: { user } } = await caller.auth.getUser();
        return user ? { id: user.id, email: user.email ?? null, confirmed: !!user.email_confirmed_at, staff: await callerIsStaff(caller, user.id) } : null;
      },
      async canAccess(factFindId) {
        const { data: find } = await caller.from('fact_finds').select('deal_id').eq('id', factFindId).maybeSingle();
        if (!find) return false;
        const { data } = await caller.rpc('can_manage_lead', { _lead_id: find.deal_id });
        return data === true;
      },
      async ready(factFindId, step, callerId) { const { error } = await run(factFindId, step, callerId, true); return error ? { ok: false, error } : { ok: true, value: null }; },
      async create(factFindId, step, callerId) {
        const { data, error } = await run(factFindId, step, callerId, false);
        return error ? { ok: false, error } : { ok: true, value: { id: data.id, clientName: data.client_name ?? '', createdAt: data.created_at } };
      },
      config() {
        const target = Deno.env.get('ASSISTANT_WEBHOOK_URL')?.trim(); const secret = Deno.env.get('ASSISTANT_WEBHOOK_SECRET')?.trim();
        if (!target || !secret) return null;
        try { return new URL(target).protocol === 'https:' ? { url: target, secret } : null; } catch { return null; }
      },
      async post(target, headers, body) {
        // A redirect is not followed: the signed notice goes to the saved address and nowhere else.
        const response = await fetch(target, { method: 'POST', headers, body, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
        await response.body?.cancel();
        return response.ok;
      },
      // Only while it still reads Requested: if the assistant did pick it up, its own status stands.
      async fail(requestId, reason) { await db.from('fact_find_assistant_requests').update({ status: 'failed', reason }).eq('id', requestId).eq('status', 'requested'); },
    };
    const result = await handleAssistant(await req.json().catch(() => null), deps);
    return json(result.status, result.body);
  } catch (error) {
    console.error('fact-find-assistant failed', error instanceof Error ? error.name : 'error');
    return json(500, { error: 'Could not ask the assistant. Please try again.' });
  }
});
