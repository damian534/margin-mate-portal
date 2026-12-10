import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3';
import { validLegal, validConsent, creditText } from '../_shared/factFindRules.ts';
import { DECLARATION, LAST_STEP, firstIncompleteStep, sydneyToday } from '../_shared/factFindAnswers.ts';
import { MAX_FILES_PER_ITEM, documentChecklist } from '../_shared/factFindDocuments.ts';
import { MAX_FILE_BYTES, storeClientDocument } from '../_shared/clientDocumentUpload.ts';

const short = (max: number) => z.string().max(max);
const money = z.number().min(0).max(1_000_000_000).nullable();
const month = z.union([z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), z.literal('')]);
const rowId = z.string().min(1).max(40);
const answerSchema = z.object({
  privacy: z.boolean().optional(), credit: z.boolean().optional(), typed_name: short(200).optional(),
  first_name: short(100).optional(), last_name: short(100).optional(), email: z.union([z.string().email().max(254), z.literal('')]).optional(), phone: short(30).optional(),
  dob: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal('')]).optional(), marital_status: short(20).optional(),
  addresses: z.array(z.object({ id: rowId, address: short(300), living: short(10), from: month, to: month }).strict()).max(15).optional(),
  jobs: z.array(z.object({ id: rowId, type: short(20), employer: short(200), role: short(200), abn: short(20), years_trading: z.number().min(0).max(100).nullable(), from: month, to: month, base_income: money, other_income: money }).strict()).max(15).optional(),
  dependants: z.number().int().min(0).max(15).nullable().optional(), dependant_ages: z.array(z.number().int().min(0).max(99).nullable()).max(15).optional(),
  properties: z.array(z.object({ id: rowId, address: short(300), value: money, loan: money }).strict()).max(15).optional(),
  super_balance: money.optional(), savings: money.optional(),
  vehicles: z.array(z.object({ id: rowId, description: short(200), value: money }).strict()).max(15).optional(),
  liabilities: z.array(z.object({ id: rowId, type: short(20), lender: short(200), balance: money, limit: money, repayment: money }).strict()).max(20).optional(),
  declaration: z.boolean().optional(), signature_name: short(200).optional(),
}).strict();
const requestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('load'), token: z.string().regex(/^[a-f0-9]{64}$/) }),
  z.object({ action: z.literal('save'), token: z.string().regex(/^[a-f0-9]{64}$/), revision: z.number().int().nonnegative(), step: z.number().int().min(0).max(LAST_STEP), answers: answerSchema }),
  z.object({ action: z.literal('sign'), token: z.string().regex(/^[a-f0-9]{64}$/), revision: z.number().int().nonnegative(), answers: answerSchema }),
  z.object({ action: z.literal('consent'), token: z.string().regex(/^[a-f0-9]{64}$/), answers: answerSchema, version: z.string().min(1).max(100) }),
  z.object({ action: z.literal('doc_setup'), token: z.string().regex(/^[a-f0-9]{64}$/), purpose: z.enum(['buying', 'refinancing', 'building', 'investing', 'other']).optional(), id_type: z.enum(['licence', 'passport']).optional() }),
  z.object({ action: z.literal('doc_remove'), token: z.string().regex(/^[a-f0-9]{64}$/), file_id: z.string().uuid() }),
  z.object({ action: z.literal('create'), deal_id: z.string().uuid() }),
  z.object({ action: z.literal('link'), applicant_id: z.string().uuid(), replace: z.boolean().optional() }),
  z.object({ action: z.literal('settings'), business_name: z.string().trim().min(1).max(200), privacy_url: z.string().url().max(2000).startsWith('https://'), credit_guide_url: z.string().url().max(2000).startsWith('https://'), privacy_version: z.string().trim().min(1).max(100), privacy_summary: z.string().trim().min(20).max(5000), approved: z.boolean() }),
]);
const hash = async (token: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))).map(b => b.toString(16).padStart(2, '0')).join('');
const randomToken = () => Array.from(crypto.getRandomValues(new Uint8Array(32))).map(b => b.toString(16).padStart(2, '0')).join('');
// deno-lint-ignore no-explicit-any
type Db = any;
// deno-lint-ignore no-explicit-any
const one = (value: any) => Array.isArray(value) ? value[0] ?? null : value ?? null;
/** One round trip: the link with its applicant, fact find and consent. Null when the link cannot be used. */
async function openLink(db: Db, token: string) {
  const { data: link } = await db.from('fact_find_links').select('applicant_id,expires_at,revoked_at,fact_find_applicants(*,fact_finds(*),fact_find_consents(typed_name,accepted_at,privacy_version))').eq('token_hash', await hash(token)).maybeSingle();
  if (!link || link.revoked_at || new Date(link.expires_at).getTime() <= Date.now()) return null;
  const applicant = one(link.fact_find_applicants); const find = applicant ? one(applicant.fact_finds) : null;
  return applicant && find ? { applicant, find, consent: one(applicant.fact_find_consents) } : null;
}
const BAD_LINK = 'This link is invalid or has expired. Please ask your broker for a new link.';
/** The applicant's document stage: purpose, ID choice and what they have uploaded per checklist item. */
async function documentsState(db: Db, applicantId: string, purpose: string | null, idType: string | null) {
  const { data } = await db.from('document_requests').select('fact_find_item,status,rejection_reason,document_request_files(id,file_name,uploaded_at)').eq('fact_find_applicant_id', applicantId);
  // deno-lint-ignore no-explicit-any
  const uploads = (data ?? []).map((row: any) => ({ item: row.fact_find_item, status: row.status, rejection_reason: row.rejection_reason, files: [...(row.document_request_files ?? [])].sort((x, y) => String(x.uploaded_at).localeCompare(String(y.uploaded_at))) }));
  return { purpose, id_type: idType, uploads };
}
/** Deletes stored files and their records; removes the request itself once it holds no files. */
async function removeFiles(db: Db, requestId: string, files: { id: string; file_path: string }[]) {
  if (!files.length) return;
  await db.storage.from('client-documents').remove(files.map(f => f.file_path));
  await db.from('document_request_files').delete().in('id', files.map(f => f.id));
  const { data: left } = await db.from('document_request_files').select('file_path,file_name,file_size,uploaded_at').eq('document_request_id', requestId).order('uploaded_at', { ascending: false }).limit(1);
  if (!left?.length) await db.from('document_requests').delete().eq('id', requestId);
  else await db.from('document_requests').update({ file_path: left[0].file_path, file_name: left[0].file_name, file_size: left[0].file_size, uploaded_at: left[0].uploaded_at }).eq('id', requestId);
}
Deno.serve(async req => {
  const headers = { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return reply({ error: 'Use POST' }, 405);
  try {
    const url = Deno.env.get('SUPABASE_URL'); const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'); const anon = Deno.env.get('SUPABASE_ANON_KEY');
    if (!url || !key || !anon) return reply({ error: 'Service unavailable' }, 503);
    const db = createClient(url, key);
    const check = (result: { error: unknown }) => { if (result.error) throw new Error('Could not save your information. Please try again.'); };
    // Document upload for a signed applicant: same bucket, records and file rules as the client portal.
    if ((req.headers.get('content-type') ?? '').toLowerCase().startsWith('multipart/form-data')) {
      const form = await req.formData(); const token = form.get('token'); const itemKey = form.get('item'); const file = form.get('file');
      if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token) || typeof itemKey !== 'string' || itemKey.length > 40 || !(file instanceof File) || file.size === 0) return reply({ error: 'Missing required fields' }, 400);
      if (file.size > MAX_FILE_BYTES) return reply({ error: 'File too large (max 20MB)' }, 400);
      const opened = await openLink(db, token);
      if (!opened) return reply({ error: BAD_LINK }, 403);
      const { applicant, find } = opened;
      if (!applicant.signed_at) return reply({ error: 'Please sign your fact find before uploading documents.' }, 409);
      const item = documentChecklist(find.doc_purpose, applicant.doc_id_type, applicant.answers)?.find(entry => entry.key === itemKey && !entry.placeholder);
      if (!item) return reply({ error: 'This document is not on your checklist.' }, 400);
      const findRequest = () => db.from('document_requests').select('id,status').eq('fact_find_applicant_id', applicant.id).eq('fact_find_item', item.key).maybeSingle();
      let { data: request } = await findRequest();
      if (!request) {
        let leadApplicantId = applicant.source_applicant_id;
        if (!leadApplicantId && applicant.display_order === 0) {
          // Same as the Documents panel: the main applicant is saved from the contact card the first time a document needs them.
          const primary = () => db.from('lead_applicants').select('id').eq('lead_id', find.deal_id).eq('display_order', 0).limit(1).maybeSingle();
          leadApplicantId = (await primary()).data?.id ?? null;
          if (!leadApplicantId) {
            const { data: lead } = await db.from('leads').select('first_name,last_name,email,phone').eq('id', find.deal_id).maybeSingle();
            const name = `${lead?.first_name ?? ''} ${lead?.last_name ?? ''}`.trim() || applicant.name;
            leadApplicantId = (await db.from('lead_applicants').insert({ lead_id: find.deal_id, name, employment_type: 'PAYG', display_order: 0, email: lead?.email ?? null, phone: lead?.phone ?? null }).select('id').single()).data?.id ?? (await primary()).data?.id ?? null;
          }
        }
        const created = await db.from('document_requests').insert({ lead_id: find.deal_id, name: item.name, description: item.hint, section: item.section, applicant_id: leadApplicantId, requested_at: new Date().toISOString(), fact_find_applicant_id: applicant.id, fact_find_item: item.key }).select('id,status').single();
        if (created.error?.code === '23505') request = (await findRequest()).data; else { check(created); request = created.data; }
      }
      if (!request) throw new Error('Could not save your document. Please try again.');
      if (request.status === 'approved') return reply({ error: 'Your broker has already accepted this document.' }, 409);
      const { data: existing } = await db.from('document_request_files').select('id,file_path').eq('document_request_id', request.id);
      if (item.multiple && (existing?.length ?? 0) >= MAX_FILES_PER_ITEM) return reply({ error: `You can add up to ${MAX_FILES_PER_ITEM} files here. Remove one first.` }, 400);
      const stored = await storeClientDocument(db, { leadId: find.deal_id, documentId: request.id, file });
      if (stored.error) { if (!existing?.length) await db.from('document_requests').delete().eq('id', request.id); return reply({ error: 'Upload failed. Please try again.' }, 500); }
      // A single-file item is replaced only after the new file is safely stored.
      if (!item.multiple && existing?.length) await removeFiles(db, request.id, existing);
      return reply({ ok: true, documents: await documentsState(db, applicant.id, find.doc_purpose, applicant.doc_id_type) });
    }
    const parsed = requestSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return reply({ error: 'Please check your answers.' }, 400);
    const body = parsed.data;
    if ('token' in body) {
      const opened = await openLink(db, body.token);
      if (!opened) return reply({ error: BAD_LINK }, 403);
      const { applicant, find, consent } = opened;
      const legal = body.action === 'load' || body.action === 'consent' ? (await db.from('fact_find_settings').select('*').eq('broker_id', find.broker_id).maybeSingle()).data : null;
      if (body.action === 'load') return reply({ applicant: { id: applicant.id, name: applicant.name, answers: applicant.answers, current_step: applicant.current_step, revision: applicant.revision }, legal, consent, ready: validLegal(legal), status: find.status, signed: applicant.signed_at ? { name: applicant.signature_name, at: applicant.signed_at } : null, documents: applicant.signed_at ? await documentsState(db, applicant.id, find.doc_purpose, applicant.doc_id_type) : null });
      if (body.action === 'doc_setup' || body.action === 'doc_remove') {
        if (!applicant.signed_at) return reply({ error: 'Please sign your fact find before adding documents.' }, 409);
        let purpose = find.doc_purpose; let idType = applicant.doc_id_type;
        if (body.action === 'doc_setup') {
          if (body.purpose) { check(await db.from('fact_finds').update({ doc_purpose: body.purpose }).eq('id', find.id)); purpose = body.purpose; }
          if (body.id_type) { check(await db.from('fact_find_applicants').update({ doc_id_type: body.id_type }).eq('id', applicant.id)); idType = body.id_type; }
        } else {
          const { data: target } = await db.from('document_request_files').select('id,file_path,document_request_id,document_requests!inner(status,fact_find_applicant_id)').eq('id', body.file_id).eq('document_requests.fact_find_applicant_id', applicant.id).maybeSingle();
          if (!target) return reply({ error: 'File not found.' }, 404);
          if (one(target.document_requests)?.status === 'approved') return reply({ error: 'Your broker has already accepted this document.' }, 409);
          await removeFiles(db, target.document_request_id, [{ id: target.id, file_path: target.file_path }]);
        }
        return reply({ ok: true, documents: await documentsState(db, applicant.id, purpose, idType) });
      }
      if (applicant.signed_at || find.status === 'submitted') return reply({ error: 'This fact find has been signed and can no longer be changed.' }, 409);
      if (body.action === 'consent') {
        if (!validLegal(legal)) return reply({ error: 'Your broker needs to confirm the privacy documents first.' }, 409);
        if (!validConsent(body.answers)) return reply({ error: 'Tick both boxes and enter your full name.' }, 400);
        if (body.version !== legal.privacy_version) return reply({ error: 'The privacy documents changed. Please reload and review them.' }, 409);
        if (!consent) {
          const result = await db.from('fact_find_consents').insert({ applicant_id: applicant.id, typed_name: body.answers.typed_name?.trim(), privacy_version: legal.privacy_version, privacy_text: `${legal.privacy_summary}\nI’ve read and accept the Privacy Policy and Credit Guide.\n${creditText(legal.business_name)}`, privacy_url: legal.privacy_url, credit_guide_url: legal.credit_guide_url, privacy_accepted: true, credit_accepted: true, ip: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('cf-connecting-ip') || null, user_agent: (req.headers.get('user-agent') ?? '').slice(0, 2000) });
          if (result.error && result.error.code !== '23505') check(result);
        }
        check(await db.from('fact_finds').update({ status: 'in_progress', progress_pct: 5 }).eq('id', find.id).eq('status', 'not_started'));
        return reply({ ok: true });
      }
      if (body.action === 'sign') {
        if (!consent) return reply({ error: 'Consent is required before signing.' }, 400);
        const missing = firstIncompleteStep(body.answers, sydneyToday());
        if (missing !== null) return reply({ error: 'Some answers are still missing. Please review each section before signing.', step: missing }, 400);
        const { data: signed, error } = await db.rpc('fact_find_sign', { _applicant_id: applicant.id, _revision: body.revision, _answers: body.answers, _name: body.answers.signature_name!.trim(), _declaration: DECLARATION, _ip: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('cf-connecting-ip') || null, _user_agent: (req.headers.get('user-agent') ?? '').slice(0, 2000) });
        check({ error });
        if (!signed) return reply({ error: 'This link was edited on another device. Reload to get the latest answers.' }, 409);
        const { data: done } = await db.from('fact_find_applicants').select('signature_name,signed_at').eq('id', applicant.id).single();
        return reply({ ok: true, signed: { name: done?.signature_name, at: done?.signed_at }, documents: await documentsState(db, applicant.id, find.doc_purpose, applicant.doc_id_type) });
      }
      if (body.step > 0 && !consent) return reply({ error: 'Consent is required before continuing.' }, 400);
      // Accepted evidence is immutable; draft checkbox changes cannot change it.
      const { data: saved, error } = await db.rpc('fact_find_save_draft', { _applicant_id: applicant.id, _revision: body.revision, _answers: body.answers, _step: body.step });
      check({ error });
      if (!saved) return reply({ error: 'This link was edited on another device. Reload to get the latest answers.' }, 409);
      return reply({ ok: true, revision: body.revision + 1 });
    }
    const auth = req.headers.get('Authorization');
    if (!auth) return reply({ error: 'Please sign in.' }, 401);
    const caller = createClient(url, anon, { global: { headers: { Authorization: auth } } });
    const { data: { user } } = await caller.auth.getUser();
    if (!user) return reply({ error: 'Please sign in.' }, 401);
    const { data: roles } = await caller.from('user_roles').select('role').eq('user_id', user.id);
    if (!roles?.some(r => ['broker', 'broker_staff', 'super_admin'].includes(r.role))) return reply({ error: 'Broker access required.' }, 403);
    const { data: brokerId } = await caller.rpc('get_my_broker_id', { _user_id: user.id });
    if (!brokerId) return reply({ error: 'Brokerage not found.' }, 403);
    if (body.action === 'settings') {
      if (!roles.some(r => ['broker', 'super_admin'].includes(r.role))) return reply({ error: 'Only the broker can approve legal documents.' }, 403);
      const { action, ...settings } = body;
      check(await db.from('fact_find_settings').upsert({ ...settings, broker_id: brokerId, updated_at: new Date().toISOString() }));
      return reply({ ok: true });
    }
    let applicantId: string;
    if (body.action === 'create') {
      const { data: allowed } = await caller.rpc('can_manage_lead', { _lead_id: body.deal_id });
      if (!allowed) return reply({ error: 'You cannot access this deal.' }, 403);
      const { data: lead } = await caller.from('leads').select('id,broker_id,first_name,last_name,email,phone').eq('id', body.deal_id).single();
      if (!lead) return reply({ error: 'Deal not found.' }, 404);
      let { data: find } = await db.from('fact_finds').select('id').eq('deal_id', lead.id).maybeSingle();
      if (!find) { const result = await db.from('fact_finds').upsert({ deal_id: lead.id, broker_id: lead.broker_id }, { onConflict: 'deal_id', ignoreDuplicates: true }); check(result); const loaded = await db.from('fact_finds').select('id').eq('deal_id', lead.id).single(); find = loaded.data; }
      if (!find) throw new Error('Could not create fact find.');
      const { data: existing } = await db.from('fact_find_applicants').select('id').eq('fact_find_id', find.id).order('display_order');
      if (!existing?.length) {
        const { data: savedApplicants } = await caller.from('lead_applicants').select('id,name,email,phone').eq('lead_id', lead.id).order('display_order');
        const people = [{ id: null, name: `${lead.first_name} ${lead.last_name}`.trim(), email: lead.email ?? '', phone: lead.phone ?? '' }, ...(savedApplicants ?? [])];
        const seen = new Set<string>(); const unique = people.filter(person => { const identity = person.name.trim().toLowerCase(); if (seen.has(identity)) return false; seen.add(identity); return true; });
        check(await db.from('fact_find_applicants').upsert(unique.map((person, index) => ({ fact_find_id: find.id, source_applicant_id: person.id, name: person.name, email: person.email ?? '', phone: person.phone ?? '', display_order: index, answers: { first_name: person.name.split(' ')[0] ?? '', last_name: person.name.split(' ').slice(1).join(' '), email: person.email ?? '', phone: person.phone ?? '' } })), { onConflict: 'fact_find_id,display_order', ignoreDuplicates: true }));
      }
      return reply({ ok: true, id: find.id });
    } else {
      const { data: applicant } = await caller.from('fact_find_applicants').select('id').eq('id', body.applicant_id).maybeSingle();
      if (!applicant) return reply({ error: 'You cannot access this applicant.' }, 403);
      applicantId = applicant.id;
      if (body.replace) check(await db.from('fact_find_links').update({ revoked_at: new Date().toISOString() }).eq('applicant_id', applicantId).is('revoked_at', null));
    }
    const token = randomToken();
    check(await db.from('fact_find_links').insert({ applicant_id: applicantId, token_hash: await hash(token) }));
    return reply({ ok: true, token });
  } catch (error) { return reply({ error: error instanceof Error ? error.message : 'Please try again.' }, 500); }
});