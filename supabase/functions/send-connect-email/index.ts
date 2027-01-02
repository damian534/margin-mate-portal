// Sends an email a broker wrote in Connect to a client, through the same Resend account, verified domain and
// sender as the milestone emails. Nothing here sends by itself: every email is one explicit "Confirm send".
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3';
import { sendWorkflowEmail } from '../_shared/workflowEmail.ts';
import { documentUpdates } from '../_shared/documentUpdates.ts';
import { dealDocumentsFor, factFindRecipients, notOnFactFind, sameAddress } from '../_shared/documentRecipients.ts';
import { applicantPortalUrl } from '../_shared/dealDocumentEmail.ts';
import { auditFactFind, handleConnectEmail, type Deps } from './handler.ts';

const PUBLIC_URL = 'https://connect.margin.com.au';
const url = Deno.env.get('SUPABASE_URL')!; const anon = Deno.env.get('SUPABASE_ANON_KEY')!; const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes)).map(b => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (value: string) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
/** The link for one send attempt: unguessable without the server's key, and the same every time that attempt is retried. */
async function attemptToken(applicantId: string, attemptId: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(service), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`connect-email-link:${applicantId}:${attemptId}`)));
}
const Body = z.object({
  action: z.enum(['prepare', 'send', 'update_preview', 'update_send']), applicant_id: z.string().uuid().optional(), lead_id: z.string().uuid().optional(), fact_find_id: z.string().uuid().optional(),
  kind: z.enum(['document_request', 'general']).optional(), to: z.string().max(254).optional(), subject: z.string().max(400).optional(),
  body: z.string().max(10_000).optional(), attempt_id: z.string().uuid().optional(),
  // Joint deals: one message per applicant. `to` is what the broker saw, and is refused if the saved address is different.
  recipients: z.array(z.object({ applicant_id: z.string().uuid(), to: z.string().max(254), body: z.string().max(10_000) }).strict()).max(12).optional(),
  // “Request selected”: only these fact find items and deal documents, in one email to this applicant.
  items: z.array(z.string().max(80)).min(1).max(80).optional(), deal_documents: z.array(z.string().uuid()).max(80).optional(),
  not_emailing: z.array(z.string().uuid()).max(12).optional(),
}).strict();
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
// deno-lint-ignore no-explicit-any
const one = (value: any) => Array.isArray(value) ? value[0] ?? null : value ?? null;

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' });
  try {
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json(400, { error: 'Check the email and try again.', fields: parsed.error.flatten().fieldErrors });
    const auth = req.headers.get('Authorization') ?? '';
    const caller = createClient(url, anon, { global: { headers: { Authorization: auth } } });
    const db = createClient(url, service);
    const deps: Deps = {
      async caller() {
        if (!auth.startsWith('Bearer ')) return null;
        const { data: { user } } = await caller.auth.getUser();
        if (!user) return null;
        const [{ data: roles }, { data: profile }] = await Promise.all([db.from('user_roles').select('role').eq('user_id', user.id), db.from('profiles').select('full_name,email').eq('user_id', user.id).maybeSingle()]);
        return { id: user.id, signInEmail: user.email ?? null, email: profile?.email || user.email || null, name: profile?.full_name || null, roles: (roles ?? []).map(row => String(row.role)) };
      },
      async context(target) {
        // Read through the caller's own access, so a broker only ever reaches their own brokerage's deals.
        let leadId = target.leadId ?? ''; let factFindId: string | null = null;
        if (target.factFindId) {
          const { data: find } = await caller.from('fact_finds').select('id,deal_id').eq('id', target.factFindId).maybeSingle();
          if (!find) return null;
          leadId = find.deal_id; factFindId = find.id;
        }
        const { data: allowed } = await caller.rpc('can_manage_lead', { _lead_id: leadId });
        if (!allowed) return null;
        const { data: lead } = await caller.from('leads').select('id,first_name,last_name,email,co_applicant_contact_id').eq('id', leadId).maybeSingle();
        if (!lead) return null;
        const [findRead, dealRead, contactRead, docsRead] = await Promise.all([
          db.from('fact_finds').select('id,doc_purpose,email_history,fact_find_applicants(id,name,email,display_order,source_applicant_id,signed_at,doc_id_type,doc_mode,doc_request,doc_waived,doc_updates,answers,document_requests(fact_find_item,status,rejection_reason,file_name,removed_at,document_request_files(id)),fact_find_links(id,expires_at,revoked_at))').eq('deal_id', lead.id).maybeSingle(),
          db.from('lead_applicants').select('id,name,email,display_order').eq('lead_id', lead.id),
          lead.co_applicant_contact_id ? db.from('contacts').select('first_name,last_name,email').eq('id', lead.co_applicant_contact_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
          db.from('document_requests').select('id,name,status,rejection_reason,applicant_id').eq('lead_id', lead.id).is('fact_find_applicant_id', null).is('removed_at', null).in('status', ['pending', 'rejected']).order('created_at').order('id'),
        ]);
        // A failed read must stop the send, or an applicant could be left out without anyone knowing.
        if (findRead.error || dealRead.error || contactRead.error || docsRead.error) throw new Error('recipients');
        const find = findRead.data;
        // deno-lint-ignore no-explicit-any
        const people = (find?.fact_find_applicants ?? []) as any[];
        // deno-lint-ignore no-explicit-any
        const expiry = (person: any): string | null => (person?.fact_find_links ?? []).filter((row: any) => !row.revoked_at && new Date(row.expires_at).getTime() > Date.now()).map((row: any) => String(row.expires_at)).sort().at(-1) ?? null;
        const primary = people.find(person => person.display_order === 0);
        // deno-lint-ignore no-explicit-any
        const sentLog = (Array.isArray(find?.email_history) ? find.email_history : []).filter((entry: any) => entry?.kind === 'document_request' && entry.at) as any[];
        const contact = contactRead.data;
        return {
          leadId: lead.id, factFindId: auditFactFind(factFindId, find?.id), clientEmail: (lead.email ?? '').trim() || null, clientFirstName: (lead.first_name ?? '').trim() || null,
          link: find && expiry(primary) ? { factFindId: find.id, applicantId: primary.id, expiresAt: expiry(primary) } : null,
          recipients: find ? factFindRecipients(lead, people, dealRead.data ?? []).map(person => {
            const row = people.find(one => one.id === person.applicantId);
            // deno-lint-ignore no-explicit-any
            const links = new Set((row.fact_find_links ?? []).map((link: any) => link.id));
            const last = sentLog.filter(entry => entry.link_id ? links.has(entry.link_id) : sameAddress(entry.to, person.email)).map(entry => String(entry.at)).sort().at(-1) ?? null;
            return { ...person, link: { factFindId: find.id, applicantId: person.applicantId, expiresAt: expiry(row) }, lastEmailedAt: last, updates: documentUpdates(row, find.doc_purpose), updatesAskingDeclined: documentUpdates(row, find.doc_purpose, true), ...(({ dealApplicantId, documents }) => ({ dealApplicantId, dealDocuments: documents }))(dealDocumentsFor(row, dealRead.data ?? [], docsRead.data ?? [])) };
          }) : [],
          notOnFactFind: find ? notOnFactFind(lead, people, dealRead.data ?? [], contact ? { name: `${contact.first_name ?? ''} ${contact.last_name ?? ''}`.trim(), email: contact.email } : null) : [],
        };
      },
      async mintLink(link, attemptId) {
        // Raw links are never stored, so the client's existing link cannot be read back. This adds one more working
        // link with the same expiry (or the usual one when they hold none); nothing is cancelled or extended, and it happens only on Confirm send.
        const token = await attemptToken(link.applicantId, attemptId); const tokenHash = await sha256(token);
        const made = await db.from('fact_find_links').insert({ applicant_id: link.applicantId, token_hash: tokenHash, ...(link.expiresAt ? { expires_at: link.expiresAt } : {}) }).select('id').single();
        if (made.data) return { id: made.data.id, url: `${PUBLIC_URL}/fact-find/${token}`, created: true };
        if (made.error?.code !== '23505') throw new Error('link');
        const existing = one((await db.from('fact_find_links').select('id,revoked_at').eq('token_hash', tokenHash).eq('applicant_id', link.applicantId).maybeSingle()).data);
        if (!existing || existing.revoked_at) throw new Error('link');
        return { id: existing.id, url: `${PUBLIC_URL}/fact-find/${token}`, created: false };
      },
      async dropLink(id) { await db.from('fact_find_links').delete().eq('id', id); },
      async uploadPage(leadId, dealApplicantId, actor) {
        // The same page and link the deal's own document request uses; one is made only when the deal has none yet.
        const active = await db.from('client_portal_tokens').select('token').eq('lead_id', leadId).eq('is_active', true).maybeSingle();
        if (active.error) throw new Error('page');
        const made = active.data ?? (await db.from('client_portal_tokens').insert({ lead_id: leadId, created_by: actor, is_active: true }).select('token').maybeSingle()).data;
        if (!made?.token) throw new Error('page');
        return applicantPortalUrl(PUBLIC_URL, made.token, dealApplicantId);
      },
      async send(email) {
        const result = await sendWorkflowEmail({ to: email.to, subject: email.subject, html: email.html, text: email.text, from: email.from, replyTo: email.replyTo, idempotencyKey: email.idempotencyKey });
        return result.ok === true ? { ok: true, id: result.id } : { ok: false, status: result.detail === 'Email sending is not configured' ? 500 : result.status, detail: result.status ? `The email service answered: ${result.detail}` : result.detail };
      },
      async markSent(applicantId, entries) {
        const { error } = await db.rpc('fact_find_updates_sent', { _applicant_id: applicantId, _entries: entries });
        if (error) throw new Error('mark');
      },
      async record(entry) {
        const { data, error } = await db.rpc('connect_email_record', { _lead_id: entry.leadId, _fact_find_id: entry.factFindId, _actor: entry.actor, _kind: entry.kind, _to: entry.to, _subject: entry.subject, _resend_id: entry.resendId, _link_id: entry.linkId, _off_file: entry.offFile });
        if (error) { console.error('Connect email record failed', error.code); return false; }
        // The Communications row is filed under the deal's client; on a joint deal say which applicant it actually went to.
        if (entry.recipientName && data?.recorded) await db.from('lead_communications').update({ participant_name: entry.recipientName }).eq('lead_id', entry.leadId).eq('resend_id', entry.resendId);
        return !!data?.recorded || !!data?.duplicate;
      },
    };
    const result = await handleConnectEmail(parsed.data, deps);
    return json(result.status, result.body);
  } catch (error) {
    console.error('send-connect-email failed', error instanceof Error ? error.name : 'error');
    return json(500, { error: 'Something went wrong before the email was sent. Please try again.', sent: false });
  }
});
