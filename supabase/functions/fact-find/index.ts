import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3';
import { CONSENT_VERSION, consentIntro, consentText, validConsent } from '../_shared/factFindRules.ts';
import { DECLARATION, LAST_STEP, LINK_TOKEN, PARTNER_FIELDS, STEP_TITLES, firstIncompleteStep, stepProblems, sydneyToday } from '../_shared/factFindAnswers.ts';
import { BANKSTATEMENTS_RECEIVED, ID_ITEMS, MAX_FILES_PER_ITEM, SUPERSEDED_SUFFIX, bankStatementsHref, checklistFor, documentCatalogue, documentChecklist, hasRequest, isBankStatementItem, isManualMode } from '../_shared/factFindDocuments.ts';
import { factFindPack, sydneyDateTime } from '../_shared/factFindPack.ts';
import { PENDING_FACT_FIND_STAGE, movesToPendingFactFind } from '../_shared/factFindStage.ts';
import { sendTemplateEmail } from '../_shared/transactional-email-templates/send-email.ts';
import { clientSender, sendAsBroker } from '../_shared/brokerEmail.ts';
import { renderPack } from './pack.ts';
import { MAX_FILE_BYTES, storeClientDocument } from '../_shared/clientDocumentUpload.ts';
import { loadChecklistDuplicates } from '../_shared/dealChecklist.ts';
import { dealItemId, dealPageItems, factFindPersonFor, personDealDocuments } from '../_shared/personDocuments.ts';
import { sameAddress, sameName } from '../_shared/documentRecipients.ts';
import { ASSISTANT_REFUSED, isAssistantEmail } from '../_shared/assistantAccount.ts';

const short = (max: number) => z.string().max(max);
const money = z.number().min(0).max(1_000_000_000).nullable();
const month = z.union([z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), z.literal('')]);
const rowId = z.string().min(1).max(40);
const valued = z.object({ id: rowId, description: short(200), value: money }).strict();
const assetLoan = { has_loan: z.enum(['yes', 'no', '']).optional(), loan_repayment: money.optional(), loan_lender: short(200).optional() };
const answerSchema = z.object({
  privacy: z.boolean().optional(), credit: z.boolean().optional(), typed_name: short(200).optional(),
  first_name: short(100).optional(), last_name: short(100).optional(), email: z.union([z.string().email().max(254), z.literal('')]).optional(), phone: short(30).optional(),
  dob: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal('')]).optional(), marital_status: short(20).optional(),
  title: short(20).optional(), middle_name: short(100).optional(), gender: short(20).optional(), residency: short(20).optional(), postal_same: z.enum(['', 'yes', 'no']).optional(), postal_address: short(300).optional(),
  addresses: z.array(z.object({ id: rowId, address: short(300), living: short(10), from: month, to: month }).strict()).max(15).optional(),
  jobs: z.array(z.object({ id: rowId, type: short(20), employer: short(200), role: short(200), abn: short(20), years_trading: z.number().min(0).max(100).nullable(), from: month, to: month, base_income: money, other_income: money, accountant_firm: short(200).optional(), accountant_contact: short(200).optional(), accountant_details: short(254).optional(), employer_address: short(300).optional(), employer_phone: short(30).optional(), also_other: short(20).optional(), structure: short(20).optional(), bas_registered: short(20).optional() }).strict()).max(15).optional(),
  dependants: z.number().int().min(0).max(15).nullable().optional(), dependant_ages: z.array(z.number().int().min(0).max(99).nullable()).max(15).optional(),
  // Optional, so pages loaded before names and dates of birth were asked (ages only) keep saving.
  dependant_list: z.array(z.object({ name: short(100), dob: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal('')]) }).strict()).max(15).optional(),
  properties: z.array(z.object({ id: rowId, address: short(300), value: money, loan: money, rented: z.enum(['', 'yes', 'no']).optional(), ...assetLoan }).strict()).max(15).optional(),
  super_balance: money.optional(), savings: money.optional(), home_contents: money.optional(),
  accounts: z.array(z.object({ id: rowId, institution: short(200), balance: money, wages: z.boolean().optional() }).strict()).max(20).optional(),
  super_fund: short(200).optional(),
  // `insured` is the estimated value. Insurer and premium remain optional so answers saved before the single-field change still load.
  insurances: z.array(z.object({ id: rowId, insurer: short(200).optional(), insured: money, premium: money.optional() }).strict()).max(10).optional(),
  position_declared: z.object({ super: z.literal('none').optional(), insurance: z.enum(['none', 'shared']).optional(), wages: z.enum(['none', 'shared']).optional(), vehicle: z.enum(['none', 'shared']).optional() }).strict().optional(),
  shares: z.array(valued).max(20).optional(), other_assets: z.array(valued).max(20).optional(),
  asset_types: z.array(z.enum(['super', 'contents'])).max(2).optional(),
  vehicles: z.array(z.object({ id: rowId, description: short(200), value: money, loan: money.optional(), ...assetLoan }).strict()).max(15).optional(),
  liabilities: z.array(z.object({ id: rowId, type: short(30), lender: short(200), balance: money, limit: money, repayment: money }).strict()).max(40).optional(),
  declaration: z.boolean().optional(), signature_name: short(200).optional(),
  joint: z.enum(['none', 'link', 'enter']).optional(), screen: short(20).optional(),
}).strict();
const partnerSchema = answerSchema.pick(Object.fromEntries(PARTNER_FIELDS.map(key => [key, true])) as { [K in typeof PARTNER_FIELDS[number]]: true }).strict();
const person = { name: z.string().trim().min(2).max(200), email: z.string().trim().email().max(254), phone: z.string().trim().min(8).max(30) };
const requestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('load'), token: z.string().regex(LINK_TOKEN) }),
  z.object({ action: z.literal('save'), token: z.string().regex(LINK_TOKEN), revision: z.number().int().nonnegative(), step: z.number().int().min(0).max(LAST_STEP), answers: answerSchema }),
  z.object({ action: z.literal('sign'), token: z.string().regex(LINK_TOKEN), revision: z.number().int().nonnegative(), answers: answerSchema }),
  z.object({ action: z.literal('submit'), token: z.string().regex(LINK_TOKEN), revision: z.number().int().nonnegative(), answers: answerSchema, /** Sent by pages that ask the four mandatory position categories; a page loaded before they existed cannot answer them. */ position_required: z.boolean().optional(), /** 2 on pages that also ask the 29 Dec 2026 basics (title, gender, residency, postal address, super fund name, wages bank). */ rules: z.number().int().min(1).max(99).optional() }),
  z.object({ action: z.literal('consent'), token: z.string().regex(LINK_TOKEN), answers: answerSchema, version: z.string().min(1).max(100) }),
  z.object({ action: z.literal('doc_setup'), token: z.string().regex(LINK_TOKEN), purpose: z.enum(['buying', 'refinancing', 'building', 'investing', 'other']).optional(), id_type: z.enum(['licence', 'passport']).optional() }),
  z.object({ action: z.literal('doc_done'), token: z.string().regex(LINK_TOKEN), item: z.string().max(80) }),
  // An upload link from the deal's own list that names this person. It opens their documents only: never answers, consent or anybody else.
  z.object({ action: z.literal('portal_load'), portal_token: short(200).min(20), applicant: z.string().uuid() }),
  z.object({ action: z.literal('portal_setup'), portal_token: short(200).min(20), applicant: z.string().uuid(), id_type: z.enum(['licence', 'passport']) }),
  z.object({ action: z.literal('portal_done'), portal_token: short(200).min(20), applicant: z.string().uuid(), item: z.string().max(80) }),
  z.object({ action: z.literal('doc_remove'), token: z.string().regex(LINK_TOKEN), file_id: z.string().uuid() }),
  z.object({ action: z.literal('joint'), token: z.string().regex(LINK_TOKEN), choice: z.enum(['none', 'link', 'enter']), name: person.name.optional(), email: person.email.optional(), phone: person.phone.optional() }),
  z.object({ action: z.literal('partner_save'), token: z.string().regex(LINK_TOKEN), revision: z.number().int().nonnegative(), answers: partnerSchema }),
  z.object({ action: z.literal('partner_link'), token: z.string().regex(LINK_TOKEN) }),
  z.object({ action: z.literal('add_applicant'), fact_find_id: z.string().uuid(), ...person }),
  z.object({ action: z.literal('remove_applicant'), applicant_id: z.string().uuid() }),
  z.object({ action: z.literal('create'), deal_id: z.string().uuid() }),
  z.object({ action: z.literal('delete'), fact_find_id: z.string().uuid() }),
  z.object({ action: z.literal('link'), applicant_id: z.string().uuid(), replace: z.boolean().optional() }),
  z.object({ action: z.literal('invite'), applicant_id: z.string().uuid() }),
  z.object({ action: z.literal('pack'), applicant_id: z.string().uuid() }),
  z.object({ action: z.literal('doc_review'), applicant_id: z.string().uuid(), item: z.string().min(1).max(40), state: z.enum(['received', 'checked', 'flagged', 'waived', 'clear']), reason: z.string().trim().max(500).optional() }),
]);
const hash = async (token: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))).map(b => b.toString(16).padStart(2, '0')).join('');
const randomToken = () => Array.from(crypto.getRandomValues(new Uint8Array(32))).map(b => b.toString(16).padStart(2, '0')).join('');
// deno-lint-ignore no-explicit-any
type Db = any;
// deno-lint-ignore no-explicit-any
const one = (value: any) => Array.isArray(value) ? value[0] ?? null : value ?? null;
/** One round trip: the link with its applicant, fact find and consent. Null when the link cannot be used. */
/** Documents can be added once the fact find is submitted, or earlier when the broker has already requested some. */
const canAddDocuments = (applicant: { signed_at?: string | null; doc_request?: unknown }) => !!applicant.signed_at || hasRequest(applicant.doc_request as never);
async function openLink(db: Db, token: string) {
  const { data: link } = await db.from('fact_find_links').select('applicant_id,expires_at,revoked_at,fact_find_applicants(*,fact_finds(*),fact_find_consents(typed_name,accepted_at,privacy_version))').eq('token_hash', await hash(token)).maybeSingle();
  if (!link || link.revoked_at || new Date(link.expires_at).getTime() <= Date.now()) return null;
  const applicant = one(link.fact_find_applicants); const find = applicant ? one(applicant.fact_finds) : null;
  return applicant && find ? { applicant, find, consent: one(applicant.fact_find_consents) } : null;
}
/** The fact find applicant an older upload link names. Undefined: the link cannot be used. Null applicant: they are not on a fact find. */
async function openPortal(db: Db, token: string, dealApplicantId: string) {
  const { data: link } = await db.from('client_portal_tokens').select('lead_id,is_active,expires_at').eq('token', token).maybeSingle();
  if (!link?.is_active || (link.expires_at && new Date(link.expires_at).getTime() <= Date.now())) return undefined;
  const [found, deal] = await Promise.all([db.from('fact_finds').select('*,fact_find_applicants(*)').eq('deal_id', link.lead_id).maybeSingle(), db.from('lead_applicants').select('id,name,email,display_order').eq('lead_id', link.lead_id)]);
  if (found.error || deal.error) throw new Error('Your documents could not be loaded. Please try again.');
  return { find: found.data, applicant: found.data ? factFindPersonFor(found.data.fact_find_applicants ?? [], deal.data ?? [], dealApplicantId) as Db : null };
}
/** This applicant's documents on the deal's own list that the client has been asked for. Throws rather than guess whose they are. */
// deno-lint-ignore no-explicit-any
async function dealDocumentsOf(db: Db, applicant: any, dealId: string) {
  const [docs, deal, isDuplicate] = await Promise.all([
    db.from('document_requests').select('id,name,description,section,status,rejection_reason,file_name,applicant_id,is_mir,fact_find_item,requested_at,document_request_files(id,file_name,uploaded_at)').eq('lead_id', dealId).is('fact_find_applicant_id', null).is('removed_at', null).neq('status', 'waived').not('requested_at', 'is', null).order('created_at').order('id'),
    db.from('lead_applicants').select('id,name,email,display_order').eq('lead_id', dealId), loadChecklistDuplicates(db, [dealId]),
  ]);
  if (docs.error || deal.error) throw new Error('Your documents could not be loaded. Please try again.');
  // deno-lint-ignore no-explicit-any
  return personDealDocuments(applicant, deal.data ?? [], (docs.data ?? []) as any[]).map(doc => ({ ...doc, files: [...(doc.document_request_files ?? [])].sort((x, y) => String(x.uploaded_at).localeCompare(String(y.uploaded_at))) })).filter(doc => !isDuplicate({ ...doc, lead_id: dealId }));
}
const BAD_LINK = 'This link is invalid or has expired. Please ask your broker for a new link.';
/** The applicant's document stage: purpose, ID choice and what they have uploaded per checklist item. */
async function documentsState(db: Db, applicantId: string, purpose: string | null, idType: string | null, door = false) {
  const { data: who } = await db.from('fact_find_applicants').select('id,name,email,display_order,source_applicant_id,answers,signed_at,doc_waived,doc_mode,doc_request,fact_finds(broker_id,deal_id)').eq('id', applicantId).maybeSingle();
  const brokerId = one(who?.fact_finds)?.broker_id;
  const { data: broker } = brokerId ? await db.from('profiles').select('bankstatements_url').eq('user_id', brokerId).maybeSingle() : { data: null };
  const { data } = await db.from('document_requests').select('fact_find_item,status,rejection_reason,file_name,document_request_files(id,file_name,uploaded_at)').eq('fact_find_applicant_id', applicantId).is('removed_at', null);
  // deno-lint-ignore no-explicit-any
  const uploads = (data ?? []).map((row: any) => ({ item: row.fact_find_item, status: row.status, rejection_reason: row.rejection_reason, external: row.file_name === BANKSTATEMENTS_RECEIVED, files: [...(row.document_request_files ?? [])].sort((x, y) => String(x.uploaded_at).localeCompare(String(y.uploaded_at))) }));
  const own = dealPageItems(who ? await dealDocumentsOf(db, who, one(who.fact_finds).deal_id) : []);
  // Before they submit with nothing requested there is no fact find list yet, only what the deal asked for.
  const items = !who || !canAddDocuments(who) ? [] : door ? checklistFor({ purpose, idType, answers: who.answers, mode: who.signed_at ? who.doc_mode : 'manual', request: who.doc_request, uploads }) ?? [] : undefined;
  uploads.push(...own.uploads);
  return { ...(items ? { items } : {}), deal_items: own.items, purpose, id_type: idType, mode: who?.doc_mode ?? null, request: who?.doc_request ? { items: who.doc_request.items ?? null, custom: who.doc_request.custom ?? [], years: who.doc_request.years ?? {}, removed: who.doc_request.removed ?? [] } : null, bank_link: bankStatementsHref(broker?.bankstatements_url), uploads, waived: Object.keys(who?.doc_waived ?? {}) };
}
/**
 * The item a file or review may be saved against. Automatic records: their tailored checklist. Manual records: any
 * template or broker-added item, so a file is never refused because the request changed while the client's page was open.
 */
// deno-lint-ignore no-explicit-any
const checklistItem = (find: any, applicant: any, key: string) => (isManualMode(applicant.doc_mode)
  ? documentCatalogue(applicant.doc_id_type, applicant.answers, applicant.doc_request)
  : documentChecklist(find.doc_purpose, applicant.doc_id_type, applicant.answers))?.find(entry => entry.key === key && !entry.placeholder);
/** The document request for one checklist item, created the first time it is needed (an upload, or the broker marking it received). */
// deno-lint-ignore no-explicit-any
async function ensureRequest(db: Db, find: { deal_id: string }, applicant: { id: string; name: string; display_order: number; source_applicant_id?: string | null }, item: { key: string; name: string; hint: string; section: string }): Promise<any> {
  const findRequest = () => db.from('document_requests').select('id,status,file_name').eq('fact_find_applicant_id', applicant.id).eq('fact_find_item', item.key).maybeSingle();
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
    if (!leadApplicantId) {
      await db.rpc('sync_deal_applicants', { _deal_id: find.deal_id });
      leadApplicantId = (await db.from('fact_find_applicants').select('source_applicant_id').eq('id', applicant.id).maybeSingle()).data?.source_applicant_id ?? null;
    }
    // Never created as pending: an upload cut off half-way must not leave a request that reminder emails would chase.
    const created = await db.from('document_requests').insert({ lead_id: find.deal_id, name: item.name, description: item.hint, section: item.section, applicant_id: leadApplicantId, requested_at: new Date().toISOString(), fact_find_applicant_id: applicant.id, fact_find_item: item.key, status: 'uploaded' }).select('id,status,file_name').single();
    if (created.error?.code === '23505') request = (await findRequest()).data; else { if (created.error) throw new Error('Could not save your information. Please try again.'); request = created.data; }
  }
  return request;
}
/** Deletes stored files and their records; removes the request itself once it holds no files. */
async function removeFiles(db: Db, requestId: string, files: { id: string; file_path: string }[]) {
  if (!files.length) return;
  await db.storage.from('client-documents').remove(files.map(f => f.file_path));
  await db.from('document_request_files').delete().in('id', files.map(f => f.id));
  const { data: left } = await db.from('document_request_files').select('file_path,file_name,file_size,uploaded_at').eq('document_request_id', requestId).order('uploaded_at', { ascending: false }).limit(1);
  // A request the broker marked received through BankStatements stays even with no files.
  if (!left?.length) await db.from('document_requests').delete().eq('id', requestId).or(`file_name.is.null,file_name.neq."${BANKSTATEMENTS_RECEIVED}"`);
  else await db.from('document_requests').update({ file_path: left[0].file_path, file_name: left[0].file_name, file_size: left[0].file_size, uploaded_at: left[0].uploaded_at }).eq('id', requestId);
}
// deno-lint-ignore no-explicit-any
/** The brokerage's trading name for the consent wording; no documents or approval are involved. */
async function businessName(db: any, brokerId: string) {
  const { data: tenantId } = await db.rpc('get_my_tenant_id', { _user_id: brokerId });
  const { data } = tenantId ? await db.from('tenants').select('legal_name,name').eq('id', tenantId).maybeSingle() : { data: null };
  return data?.name?.trim() || data?.legal_name?.trim() || 'Margin Finance';
}
const PUBLIC_URL = 'https://connect.margin.com.au';
/** Places a deal still on the Leads board into Onboarding / Pending Fact Find, through the broker's own access. Never fails the request. */
// deno-lint-ignore no-explicit-any
async function placeInOnboarding(caller: any, dealId: string) {
  try {
    const [lead, leadStatuses, wipStatuses] = await Promise.all([caller.from('leads').select('status,wip_status').eq('id', dealId).maybeSingle(), caller.from('lead_statuses').select('name,label,dashboard'), caller.from('wip_statuses').select('name,label,dashboard')]);
    if (!lead.data || leadStatuses.error || wipStatuses.error || !movesToPendingFactFind(lead.data, leadStatuses.data ?? [], wipStatuses.data ?? [])) return false;
    const { error } = await caller.from('leads').update({ wip_status: PENDING_FACT_FIND_STAGE }).eq('id', dealId);
    return !error;
  } catch (error) { console.error('Could not place deal in onboarding', error); return false; }
}
/** Who clients should contact, and who is told when a client signs: always the broker who owns the deal. */
async function brokerContact(db: Db, brokerId: string) {
  const { data } = await db.from('profiles').select('full_name,email,phone').eq('user_id', brokerId).maybeSingle();
  return { name: data?.full_name?.trim() || '', email: data?.email?.trim() || '', phone: data?.phone?.trim() || '' };
}
/** Builds the signed applicant's answer pack, stores it with the deal's documents and records where it is. */
async function generatePack(db: Db, applicantId: string): Promise<string> {
  const { data: row } = await db.from('fact_find_applicants').select('id,name,display_order,answers,signed_at,signature_name,declaration_text,fact_finds(id,deal_id,broker_id),fact_find_consents(typed_name,accepted_at,privacy_version,privacy_text)').eq('id', applicantId).single();
  const find = one(row?.fact_finds);
  if (!row?.signed_at || !find) throw new Error('The answer pack is available once this applicant has completed their fact find.');
  const { data: lead } = await db.from('leads').select('first_name,last_name,opportunity_name').eq('id', find.deal_id).maybeSingle();
  const dealName = lead?.opportunity_name?.trim() || `${lead?.first_name ?? ''} ${lead?.last_name ?? ''}`.trim();
  const sections = factFindPack(row.answers ?? {}, { consent: one(row.fact_find_consents), signature: { name: row.signature_name, at: row.signed_at, declaration: row.declaration_text } });
  const bytes = await renderPack({ business: await businessName(db, find.broker_id), applicantName: row.name, dealName, role: row.display_order === 0 ? 'Primary applicant' : 'Co-applicant', sections });
  const path = `${find.deal_id}/fact-find-pack/${row.id}.pdf`;
  const { error } = await db.storage.from('client-documents').upload(path, bytes, { contentType: 'application/pdf', upsert: true });
  if (error) throw new Error('Could not store the answer pack.');
  await db.from('fact_find_applicants').update({ pack_path: path, pack_generated_at: new Date().toISOString() }).eq('id', row.id);
  return path;
}
/** After a signature: make the answer pack and tell the broker. Neither may ever undo or fail the signature itself. */
async function afterSigning(db: Db, applicant: { id: string; name: string }, find: { id: string; deal_id: string; broker_id: string }, signedAt: string | null) {
  try { await generatePack(db, applicant.id); } catch (error) { console.error('Fact find pack failed', error); }
  try {
    const broker = await brokerContact(db, find.broker_id);
    if (!broker.email) return;
    const { data: all } = await db.from('fact_find_applicants').select('signed_at').eq('fact_find_id', find.id);
    const signed = (all ?? []).filter((a: { signed_at: string | null }) => a.signed_at).length; const total = all?.length ?? 1;
    const { data: lead } = await db.from('leads').select('first_name,last_name,opportunity_name').eq('id', find.deal_id).maybeSingle();
    await sendTemplateEmail('fact-find-signed', broker.email, {
      idempotencyKey: `fact-find-signed-${applicant.id}`,
      templateData: { brokerName: broker.name.split(' ')[0], clientName: applicant.name, dealName: lead?.opportunity_name?.trim() || `${lead?.first_name ?? ''} ${lead?.last_name ?? ''}`.trim(), signedAt: sydneyDateTime(signedAt), progress: total > 1 ? (signed === total ? `All ${total} applicants have now completed their fact find.` : `${signed} of ${total} applicants completed.`) : '', url: `${PUBLIC_URL}/fact-find` },
    });
  } catch (error) { console.error('Fact find signed alert failed', error); }
}
/** When the client changes photo ID type, the other type's files are kept but marked superseded; switching back restores them. */
async function markSupersededId(db: Db, applicantId: string, idType: string) {
  for (const [type, items] of Object.entries(ID_ITEMS)) for (const entry of items) {
    const rows = db.from('document_requests');
    if (type === idType) await rows.update({ superseded_at: null, name: entry.name }).eq('fact_find_applicant_id', applicantId).eq('fact_find_item', entry.key).not('superseded_at', 'is', null);
    else await rows.update({ superseded_at: new Date().toISOString(), name: `${entry.name}${SUPERSEDED_SUFFIX}` }).eq('fact_find_applicant_id', applicantId).eq('fact_find_item', entry.key).is('superseded_at', null);
  }
}
/** A file for a document on the deal's own list. Only ever one of this person's. */
// deno-lint-ignore no-explicit-any
async function uploadDealDocument(db: Db, applicant: any, dealId: string, id: string, file: File, checks: unknown) {
  const doc = (await dealDocumentsOf(db, applicant, dealId)).find(row => row.id === id);
  if (!doc) return 'This document is not on your list.';
  if (doc.status === 'approved') return 'Your broker has already accepted this document.';
  if (doc.files.length >= MAX_FILES_PER_ITEM) return `You can add up to ${MAX_FILES_PER_ITEM} files here.`;
  return (await storeClientDocument(db, { leadId: dealId, documentId: id, file, checks })).error ? 'Upload failed. Please try again.' : null;
}
/** The client says statements went through the secure link, exactly as on the earlier upload page. */
// deno-lint-ignore no-explicit-any
async function markDealDocumentDone(db: Db, applicant: any, dealId: string, item: string) {
  const id = dealItemId(item); const doc = id ? (await dealDocumentsOf(db, applicant, dealId)).find(row => row.id === id) : null;
  if (!doc || doc.status === 'approved') return false;
  const { error } = await db.from('document_requests').update({ status: 'uploaded', file_name: 'Completed via external link (bankstatements.com.au)', uploaded_at: new Date().toISOString() }).eq('id', doc.id);
  if (error) throw new Error('Could not save this. Please try again.');
  await db.from('notes').insert({ lead_id: dealId, content: `✅ Client marked "${doc.name}" as completed via external link.` });
  return true;
}
const hasConsent = (row: any) => Array.isArray(row?.fact_find_consents) ? row.fact_find_consents.length > 0 : !!row?.fact_find_consents;
async function mintLink(db: Db, applicantId: string) {
  const token = randomToken();
  const { error } = await db.from('fact_find_links').insert({ applicant_id: applicantId, token_hash: await hash(token) });
  if (error) throw new Error('Could not create the link. Please try again.');
  return token;
}
/** Everyone on the fact find, as one applicant is allowed to see them. */
// deno-lint-ignore no-explicit-any
async function teamState(db: Db, findId: string, self: any) {
  const { data } = await db.from('fact_find_applicants').select('id,name,email,phone,display_order,answers,revision,signed_at,source_applicant_id,added_by_applicant_id,entered_by_applicant_id,partner_entered_at,fact_find_consents(accepted_at)').eq('fact_find_id', findId).order('display_order');
  // deno-lint-ignore no-explicit-any
  const all: any[] = data ?? []; const others = all.filter(row => row.id !== self.id);
  const co = self.display_order === 0 ? others[0] ?? null : null;
  const editable = !!co && co.entered_by_applicant_id === self.id && !co.signed_at && !hasConsent(co);
  const mine = all.find(row => row.id === self.id);
  return {
    co,
    view: {
      primary: self.display_order === 0,
      team: all.map(row => ({ name: row.name, primary: row.display_order === 0, self: row.id === self.id, signed_at: row.signed_at, awaiting_review: !row.signed_at && !!row.entered_by_applicant_id && !!row.partner_entered_at })),
      // Joint applicants see each other's assets and debts so nothing is entered (or counted) twice.
      shared: others.map(row => ({ name: row.name, properties: row.answers?.properties ?? [], super_balance: row.answers?.super_balance ?? null, savings: row.answers?.savings ?? null, vehicles: row.answers?.vehicles ?? [], liabilities: row.answers?.liabilities ?? [], accounts: row.answers?.accounts, insurances: row.answers?.insurances ?? [], shares: row.answers?.shares ?? [], home_contents: row.answers?.home_contents ?? null, other_assets: row.answers?.other_assets ?? [] })),
      partner: co ? { id: co.id, name: co.name, email: co.email, phone: co.phone, mode: co.entered_by_applicant_id === self.id ? 'enter' : 'link', editable, started: hasConsent(co) || !!co.signed_at, signed: !!co.signed_at, revision: co.revision, answers: editable ? Object.fromEntries(PARTNER_FIELDS.filter(key => co.answers?.[key] !== undefined).map(key => [key, co.answers[key]])) : null } : null,
      entered_by: mine?.entered_by_applicant_id && mine?.partner_entered_at ? all.find(row => row.id === mine.entered_by_applicant_id)?.name ?? 'your partner' : null,
    },
  };
}
/** The deal's fact find is Signed only while every applicant has personally signed. */
async function syncStatus(db: Db, findId: string) {
  const { data } = await db.from('fact_find_applicants').select('signed_at').eq('fact_find_id', findId);
  // deno-lint-ignore no-explicit-any
  const all = !!data?.length && data.every((row: any) => row.signed_at);
  if (all) await db.from('fact_finds').update({ status: 'signed', progress_pct: 100, submitted_at: new Date().toISOString() }).eq('id', findId).neq('status', 'signed');
  else await db.from('fact_finds').update({ status: 'in_progress', submitted_at: null }).eq('id', findId).in('status', ['signed', 'submitted']);
}
/**
 * Adds a co-applicant to the fact find. The database's own sync (sync_deal_applicants) then puts them on the deal, its card and
 * its documents, reusing anyone already there, so every path does it the same way. Adding the same person again returns them.
 */
async function addCoApplicant(db: Db, find: { id: string; deal_id: string }, who: { name: string; email: string; phone: string }, addedBy: string | null, enteredBy: string | null) {
  const { data: rows, error: unread } = await db.from('fact_find_applicants').select('id,name,email,display_order').eq('fact_find_id', find.id);
  if (unread) throw new Error('Could not add the co-applicant. Please try again.');
  // deno-lint-ignore no-explicit-any
  const already = (rows ?? []).find((row: any) => row.display_order > 0 && sameName(row.name, who.name) && sameAddress(row.email, who.email));
  if (already) return already.id as string;
  // deno-lint-ignore no-explicit-any
  const next = Math.max(0, ...(rows ?? []).map((row: any) => row.display_order)) + 1;
  const { data: created, error } = await db.from('fact_find_applicants').insert({ fact_find_id: find.id, name: who.name, email: who.email, phone: who.phone, display_order: next, added_by_applicant_id: addedBy, entered_by_applicant_id: enteredBy, answers: { first_name: who.name.split(' ')[0] ?? '', last_name: who.name.split(' ').slice(1).join(' '), email: who.email, phone: who.phone } }).select('id').single();
  if (error || !created) throw new Error('Could not add the co-applicant. Please try again.');
  // Normally done already by the save itself; this only repeats it if that could not finish.
  const { error: unlinked } = await db.rpc('sync_deal_applicants', { _deal_id: find.deal_id });
  if (unlinked) console.error('Co-applicant not linked to the deal yet; it is retried when the deal is opened', unlinked.message);
  await syncStatus(db, find.id);
  return created.id as string;
}
/** Removes a co-applicant who has not started; refuses once they have consented, signed or uploaded. */
// deno-lint-ignore no-explicit-any
async function removeCoApplicant(db: Db, findId: string, co: any) {
  const { count } = await db.from('document_requests').select('id', { count: 'exact', head: true }).eq('fact_find_applicant_id', co.id);
  if (co.display_order === 0 || co.signed_at || hasConsent(co) || (count ?? 0) > 0) return false;
  await db.from('fact_find_applicants').delete().eq('id', co.id);
  if (co.source_applicant_id) {
    const used = await db.from('document_requests').select('id', { count: 'exact', head: true }).eq('applicant_id', co.source_applicant_id);
    if ((used.count ?? 0) === 0) await db.from('lead_applicants').delete().eq('id', co.source_applicant_id).gt('display_order', 0);
  }
  await syncStatus(db, findId);
  return true;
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
      const form = await req.formData(); const token = form.get('token'); const itemKey = form.get('item'); const file = form.get('file'); const portal = form.get('portal_token'); const named = form.get('applicant');
      const door = typeof portal === 'string' && portal.length >= 20 && portal.length <= 200 && typeof named === 'string' && z.string().uuid().safeParse(named).success;
      if ((!door && (typeof token !== 'string' || !LINK_TOKEN.test(token))) || typeof itemKey !== 'string' || itemKey.length > 80 || !(file instanceof File) || file.size === 0) return reply({ error: 'Missing required fields' }, 400);
      if (file.size > MAX_FILE_BYTES) return reply({ error: 'File too large (max 20MB)' }, 400);
      const opened = door ? await openPortal(db, portal as string, named as string) : await openLink(db, token as string);
      if (!opened?.applicant || !opened.find) return reply({ error: BAD_LINK }, 403);
      const { applicant, find } = opened; const dealDoc = dealItemId(itemKey);
      if (dealDoc) {
        const problem = await uploadDealDocument(db, applicant, find.deal_id, dealDoc, file, form.get('checks')); if (problem) return reply({ error: problem }, 400);
        return reply({ ok: true, documents: await documentsState(db, applicant.id, find.doc_purpose, applicant.doc_id_type, door) });
      }
      if (!canAddDocuments(applicant)) return reply({ error: 'No documents have been requested yet. Your broker can request them before you complete your fact find.' }, 409);
      const item = checklistItem(find, applicant, itemKey);
      if (!item) return reply({ error: 'This document is not on your checklist.' }, 400);
      const request = await ensureRequest(db, find, applicant, item);
      if (!request) throw new Error('Could not save your document. Please try again.');
      if (request.status === 'approved') return reply({ error: 'Your broker has already accepted this document.' }, 409);
      const { data: existing } = await db.from('document_request_files').select('id,file_path').eq('document_request_id', request.id);
      if (item.multiple && (existing?.length ?? 0) >= MAX_FILES_PER_ITEM) return reply({ error: `You can add up to ${MAX_FILES_PER_ITEM} files here. Remove one first.` }, 400);
      const stored = await storeClientDocument(db, { leadId: find.deal_id, documentId: request.id, file, checks: form.get('checks') });
      if (stored.error) { if (!existing?.length && request.file_name !== BANKSTATEMENTS_RECEIVED) await db.from('document_requests').delete().eq('id', request.id); return reply({ error: 'Upload failed. Please try again.' }, 500); }
      // A single-file item is replaced only after the new file is safely stored. An older upload link could never delete a file, so it still cannot.
      if (!door && !item.multiple && existing?.length) await removeFiles(db, request.id, existing);
      return reply({ ok: true, documents: await documentsState(db, applicant.id, find.doc_purpose, applicant.doc_id_type, door) });
    }
    const parsed = requestSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return reply({ error: 'Please check your answers.' }, 400);
    const body = parsed.data;
    if ('portal_token' in body) {
      const opened = await openPortal(db, body.portal_token, body.applicant);
      if (!opened) return reply({ error: BAD_LINK }, 403);
      const { applicant, find } = opened;
      // Not on a fact find: the deal's own upload page already lists everything asked of them.
      if (!applicant) return body.action === 'portal_load' ? reply({ documents: null }) : reply({ error: BAD_LINK }, 403);
      let idType = applicant.doc_id_type;
      if (body.action === 'portal_setup') {
        if (!canAddDocuments(applicant)) return reply({ error: 'Your photo ID has not been requested yet.' }, 409);
        check(await db.from('fact_find_applicants').update({ doc_id_type: body.id_type }).eq('id', applicant.id)); idType = body.id_type; await markSupersededId(db, applicant.id, body.id_type);
      }
      if (body.action === 'portal_done' && !(await markDealDocumentDone(db, applicant, find.deal_id, body.item))) return reply({ error: 'This document is not on your list.' }, 404);
      return reply({ ok: true, name: applicant.name, business: await businessName(db, find.broker_id), documents: await documentsState(db, applicant.id, find.doc_purpose, idType, true) });
    }
    if ('token' in body) {
      const opened = await openLink(db, body.token);
      if (!opened) return reply({ error: BAD_LINK }, 403);
      const { applicant, find, consent } = opened;
      const business = body.action === 'load' || body.action === 'consent' ? await businessName(db, find.broker_id) : '';
      const isPrimary = applicant.display_order === 0;
      if (body.action === 'doc_done') {
        if (!(await markDealDocumentDone(db, applicant, find.deal_id, body.item))) return reply({ error: 'This document is not on your list.' }, 404);
        return reply({ ok: true, documents: await documentsState(db, applicant.id, find.doc_purpose, applicant.doc_id_type) });
      }
      const listed = body.action === 'load' ? await documentsState(db, applicant.id, find.doc_purpose, applicant.doc_id_type) : null;
      if (body.action === 'load') return reply({ ...(await teamState(db, find.id, applicant)).view, applicant: { id: applicant.id, name: applicant.name, answers: applicant.answers, current_step: applicant.current_step, revision: applicant.revision }, business, consent_version: CONSENT_VERSION, consent, status: find.status, signed: applicant.signed_at ? { name: applicant.signature_name, at: applicant.signed_at } : null, documents: canAddDocuments(applicant) || listed?.deal_items.length ? listed : null });
      if (body.action === 'doc_setup' || body.action === 'doc_remove') {
        if (!canAddDocuments(applicant)) return reply({ error: 'No documents have been requested yet. Your broker can request them before you complete your fact find.' }, 409);
        let purpose = find.doc_purpose; let idType = applicant.doc_id_type;
        if (body.action === 'doc_setup') {
          if (body.purpose) { check(await db.from('fact_finds').update({ doc_purpose: body.purpose }).eq('id', find.id)); purpose = body.purpose; }
          if (body.id_type) { check(await db.from('fact_find_applicants').update({ doc_id_type: body.id_type }).eq('id', applicant.id)); idType = body.id_type; await markSupersededId(db, applicant.id, body.id_type); }
        } else {
          const { data: target } = await db.from('document_request_files').select('id,file_path,document_request_id,document_requests!inner(status,fact_find_applicant_id)').eq('id', body.file_id).eq('document_requests.fact_find_applicant_id', applicant.id).is('document_requests.removed_at', null).maybeSingle();
          if (!target) return reply({ error: 'File not found.' }, 404);
          if (one(target.document_requests)?.status === 'approved') return reply({ error: 'Your broker has already accepted this document.' }, 409);
          await removeFiles(db, target.document_request_id, [{ id: target.id, file_path: target.file_path }]);
        }
        return reply({ ok: true, documents: await documentsState(db, applicant.id, purpose, idType) });
      }
      if (body.action === 'joint' || body.action === 'partner_save' || body.action === 'partner_link') {
        if (!isPrimary) return reply({ error: 'Only the main applicant can do this.' }, 403);
        const { co } = await teamState(db, find.id, applicant);
        if (body.action === 'partner_link') {
          if (!co) return reply({ error: 'Add your co-applicant first.' }, 404);
          if (co.signed_at) return reply({ error: `${co.name} has already completed their fact find.` }, 409);
          return reply({ ok: true, link: await mintLink(db, co.id) });
        }
        if (applicant.signed_at) return reply({ error: 'This fact find has been submitted and can no longer be changed.' }, 409);
        if (!consent) return reply({ error: 'Consent is required before continuing.' }, 400);
        if (body.action === 'partner_save') {
          // Only while the other person has not taken over with their own link.
          if (!co || co.entered_by_applicant_id !== applicant.id || co.signed_at || hasConsent(co)) return reply({ error: `Only ${co?.name ?? 'your co-applicant'} can change their details now.` }, 409);
          const { data: saved } = await db.from('fact_find_applicants').update({ answers: { ...(co.answers ?? {}), ...body.answers }, revision: co.revision + 1, partner_entered_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', co.id).eq('revision', body.revision).is('signed_at', null).select('id');
          if (!saved?.length) return reply({ error: 'These details changed on another device. Reload to get the latest.' }, 409);
          return reply({ ok: true, revision: body.revision + 1 });
        }
        let link: string | null = null;
        if (body.choice === 'none') {
          if (co && !(co.added_by_applicant_id === applicant.id && await removeCoApplicant(db, find.id, co))) return reply({ error: `${co.name} is already part of this application. Ask your broker if that needs to change.` }, 409);
        } else {
          const started = !!co && (hasConsent(co) || !!co.signed_at);
          if (!co) {
            if (!body.name || !body.email || !body.phone) return reply({ error: 'Enter their full name, email and mobile.' }, 400);
            link = await mintLink(db, await addCoApplicant(db, find, { name: body.name, email: body.email, phone: body.phone }, applicant.id, body.choice === 'enter' ? applicant.id : null));
          } else {
            if (started && body.choice === 'enter' && co.entered_by_applicant_id !== applicant.id) return reply({ error: `${co.name} has already started their own fact find, so only they can enter their details.` }, 409);
            if (!started) {
              // Details a partner has already entered stay flagged even if the main applicant switches to sending a link.
              const enteredBy = body.choice === 'enter' ? applicant.id : co.partner_entered_at ? co.entered_by_applicant_id : null;
              const contact = body.name && body.email && body.phone && co.added_by_applicant_id === applicant.id ? { name: body.name, email: body.email, phone: body.phone } : {};
              check(await db.from('fact_find_applicants').update({ ...contact, entered_by_applicant_id: enteredBy }).eq('id', co.id));
            }
            link = await mintLink(db, co.id);
          }
        }
        return reply({ ok: true, link, ...(await teamState(db, find.id, applicant)).view });
      }
      if (applicant.signed_at || find.status === 'submitted') return reply({ error: 'This fact find has been submitted and can no longer be changed.' }, 409);
      if (body.action === 'consent') {
        if (!validConsent(body.answers)) return reply({ error: 'Tick the box and enter your full name.' }, 400);
        if (body.version !== CONSENT_VERSION) return reply({ error: 'The consent wording changed. Please reload and read it again.' }, 409);
        if (!consent) {
          const result = await db.from('fact_find_consents').insert({ applicant_id: applicant.id, typed_name: body.answers.typed_name?.trim(), privacy_version: CONSENT_VERSION, privacy_text: `${consentIntro(business)}\n${consentText(business)}`, privacy_url: '', credit_guide_url: '', privacy_accepted: true, credit_accepted: false, ip: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('cf-connecting-ip') || null, user_agent: (req.headers.get('user-agent') ?? '').slice(0, 2000) });
          if (result.error && result.error.code !== '23505') check(result);
        }
        check(await db.from('fact_finds').update({ status: 'in_progress', progress_pct: 5 }).eq('id', find.id).eq('status', 'not_started'));
        return reply({ ok: true });
      }
      if (body.action === 'sign') {
        if (!consent) return reply({ error: 'Consent is required before signing.' }, 400);
        // A client still on the earlier version of the page, which ended with a declaration and a typed name.
        const missing = firstIncompleteStep(body.answers, sydneyToday(), { primary: isPrimary, signature: true, skipRequired: true });
        if (missing !== null) return reply({ error: 'Some answers are still missing. Please review each section before signing.', step: missing }, 400);
        const { data: signed, error } = await db.rpc('fact_find_sign', { _applicant_id: applicant.id, _revision: body.revision, _answers: body.answers, _name: body.answers.signature_name!.trim(), _declaration: DECLARATION, _ip: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('cf-connecting-ip') || null, _user_agent: (req.headers.get('user-agent') ?? '').slice(0, 2000) });
        check({ error });
        if (!signed) return reply({ error: 'This link was edited on another device. Reload to get the latest answers.' }, 409);
        const { data: done } = await db.from('fact_find_applicants').select('signature_name,signed_at').eq('id', applicant.id).single();
        // The pack and the alert run after the reply, so a slow email or PDF can never hold up or fail the client's signature.
        const followUp = afterSigning(db, applicant, find, done?.signed_at ?? null);
        // deno-lint-ignore no-explicit-any
        const runtime = (globalThis as any).EdgeRuntime;
        if (runtime?.waitUntil) runtime.waitUntil(followUp); else await followUp;
        return reply({ ok: true, team: (await teamState(db, find.id, applicant)).view.team, signed: { name: done?.signature_name, at: done?.signed_at }, documents: await documentsState(db, applicant.id, find.doc_purpose, applicant.doc_id_type) });
      }
      if (body.action === 'submit') {
        // The fact find ends with a review and a Submit button: no declaration tick and no typed signature.
        if (!consent) return reply({ error: 'Consent is required before submitting.' }, 400);
        const who = { primary: isPrimary, skipRequired: body.position_required !== true, skipBasic: (body.rules ?? 1) < 2, skipDependants: (body.rules ?? 1) < 3 };
        const missing = firstIncompleteStep(body.answers, sydneyToday(), who);
        if (missing !== null) return reply({ error: missing >= 1 && missing <= 5 ? `${STEP_TITLES[missing]} still needs an answer. ${stepProblems(missing, body.answers, sydneyToday(), who)[0]}` : 'Some answers are still missing. Please review each section before submitting.', step: missing }, 400);
        const { data: done, error } = await db.rpc('fact_find_submit', { _applicant_id: applicant.id, _revision: body.revision, _answers: body.answers, _ip: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('cf-connecting-ip') || null, _user_agent: (req.headers.get('user-agent') ?? '').slice(0, 2000) });
        check({ error });
        if (!done) return reply({ error: 'This link was edited on another device. Reload to get the latest answers.' }, 409);
        const { data: row } = await db.from('fact_find_applicants').select('signed_at').eq('id', applicant.id).single();
        // The answer pack and the broker alert run after the reply, so they can never hold up or fail the submission.
        const followUp = afterSigning(db, applicant, find, row?.signed_at ?? null);
        // deno-lint-ignore no-explicit-any
        const runtime = (globalThis as any).EdgeRuntime;
        if (runtime?.waitUntil) runtime.waitUntil(followUp); else await followUp;
        return reply({ ok: true, team: (await teamState(db, find.id, applicant)).view.team, signed: { name: null, at: row?.signed_at }, documents: await documentsState(db, applicant.id, find.doc_purpose, applicant.doc_id_type) });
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
    // The assistant's account may only download the answers PDF: links, invitations, applicants, reviews and deletion are a person's.
    if (isAssistantEmail(user.email) && body.action !== 'pack') return reply({ error: ASSISTANT_REFUSED }, 403);
    const { data: brokerId } = await caller.rpc('get_my_broker_id', { _user_id: user.id });
    if (!brokerId) return reply({ error: 'Brokerage not found.' }, 403);
    if (body.action === 'add_applicant') {
      const { data: find } = await caller.from('fact_finds').select('id,deal_id').eq('id', body.fact_find_id).maybeSingle();
      if (!find) return reply({ error: 'You cannot access this fact find.' }, 403);
      const id = await addCoApplicant(db, find, { name: body.name, email: body.email, phone: body.phone }, null, null);
      return reply({ ok: true, applicant_id: id, token: await mintLink(db, id) });
    }
    if (body.action === 'remove_applicant') {
      const { data: target } = await caller.from('fact_find_applicants').select('id,fact_find_id,display_order,signed_at,source_applicant_id,fact_find_consents(accepted_at)').eq('id', body.applicant_id).maybeSingle();
      if (!target) return reply({ error: 'You cannot access this applicant.' }, 403);
      if (!(await removeCoApplicant(db, target.fact_find_id, target))) return reply({ error: 'This applicant has already started, completed their fact find or uploaded documents, so they can’t be removed here.' }, 409);
      return reply({ ok: true });
    }
    if (body.action === 'doc_review') {
      // Read through the caller's own access, so a broker can only review documents on their own deals.
      const { data: row } = await caller.from('fact_find_applicants').select('id,name,display_order,source_applicant_id,answers,doc_id_type,doc_mode,doc_request,doc_waived,signed_at,fact_finds(id,deal_id,doc_purpose)').eq('id', body.applicant_id).maybeSingle();
      const find = one(row?.fact_finds);
      if (!row || !find) return reply({ error: 'You cannot access this applicant.' }, 403);
      const item = checklistItem(find, row, body.item);
      if (!item) return reply({ error: 'This document is not on their checklist.' }, 400);
      const waived = { ...(row.doc_waived ?? {}) } as Record<string, unknown>;
      const { data: request } = await db.from('document_requests').select('id,status,file_name,document_request_files(id)').eq('fact_find_applicant_id', row.id).eq('fact_find_item', item.key).maybeSingle();
      const hasFiles = (request?.document_request_files ?? []).length > 0; const external = request?.file_name === BANKSTATEMENTS_RECEIVED;
      if (body.state === 'waived') waived[item.key] = { at: new Date().toISOString(), by: user.id };
      else if (body.state === 'received') {
        // Statements sent through the brokerage's BankStatements link never reach Connect, so the broker records their arrival by hand.
        if (!isBankStatementItem(item)) return reply({ error: 'Only bank statements can be marked received without a file.' }, 400);
        delete waived[item.key];
        if (!hasFiles && !external) {
          const made = await ensureRequest(db, find, row, item);
          if (!made) throw new Error('Could not save this. Please try again.');
          check(await db.from('document_requests').update({ status: 'uploaded', file_name: BANKSTATEMENTS_RECEIVED, uploaded_at: new Date().toISOString(), reviewed_by: null, reviewed_at: null, rejection_reason: null }).eq('id', made.id));
        }
      } else {
        delete waived[item.key];
        if (body.state !== 'clear' && !hasFiles && !external) return reply({ error: 'There is no file to review yet. You can waive this item instead.' }, 409);
        // Undo steps back one state: Checked OK or Flagged returns to Received; a received mark that holds no file is removed, so the item is waited on again.
        if (request && body.state === 'clear' && external && !hasFiles && request.status === 'uploaded') check(await db.from('document_requests').delete().eq('id', request.id));
        else if (request && (hasFiles || external)) check(await db.from('document_requests').update(body.state === 'clear'
          ? { status: 'uploaded', reviewed_by: null, reviewed_at: null, rejection_reason: null }
          : { status: body.state === 'checked' ? 'approved' : 'rejected', reviewed_by: user.id, reviewed_at: new Date().toISOString(), rejection_reason: body.state === 'flagged' ? (body.reason || null) : null }).eq('id', request.id));
      }
      check(await db.from('fact_find_applicants').update({ doc_waived: waived }).eq('id', row.id));
      return reply({ ok: true });
    }
    if (body.action === 'invite' || body.action === 'pack') {
      // Read through the caller's own access, so a broker can only reach applicants on their own deals.
      const { data: row } = await caller.from('fact_find_applicants').select('id,name,email,display_order,signed_at,pack_path,fact_finds(id,deal_id,broker_id)').eq('id', body.applicant_id).maybeSingle();
      const find = one(row?.fact_finds);
      if (!row || !find) return reply({ error: 'You cannot access this applicant.' }, 403);
      if (body.action === 'pack') {
        if (!row.signed_at) return reply({ error: 'The answer pack is available once this applicant has completed their fact find.' }, 409);
        const path = row.pack_path || await generatePack(db, row.id);
        const { data: signedUrl, error } = await db.storage.from('client-documents').createSignedUrl(path, 120, { download: `Fact find - ${row.name.replace(/[^A-Za-z0-9 '._-]/g, '').trim() || 'client'}.pdf` });
        if (error || !signedUrl?.signedUrl) return reply({ error: 'Could not open the answer pack. Please try again.' }, 500);
        return reply({ ok: true, url: signedUrl.signedUrl });
      }
      // The address is never taken from the browser: the main applicant uses the deal's email, a co-applicant the one saved for them.
      const { data: lead } = await caller.from('leads').select('email,first_name').eq('id', find.deal_id).maybeSingle();
      const to = ((row.display_order === 0 ? lead?.email : row.email) ?? '').trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return reply({ error: `There’s no email saved ${row.display_order === 0 ? 'on this deal' : 'for this co-applicant'}. Add one${row.display_order === 0 ? ' to the deal' : ''}, or copy the link instead.` }, 400);
      const token = randomToken();
      const link = await db.from('fact_find_links').insert({ applicant_id: row.id, token_hash: await hash(token) }).select('id').single();
      check(link);
      const broker = await brokerContact(db, find.broker_id);
      let result;
      try {
        const invitation = { firstName: (row.display_order === 0 ? lead?.first_name : '') || row.name.split(' ')[0], business: await businessName(db, find.broker_id), link: `${PUBLIC_URL}/fact-find/${token}`, brokerName: broker.name, brokerEmail: broker.email, brokerPhone: broker.phone };
        const key = `fact-find-invitation-${link.data.id}`;
        // Sent as the deal's broker (or Margin Finance) per the brokerage's “Send as” choice, replies to the broker.
        // If that is not accepted for any reason, the invitation still goes from the Connect notification address as before.
        let direct = false;
        try {
          const sent = await sendAsBroker('fact-find-invitation', to, { templateData: invitation, sender: await clientSender(db, find.broker_id), idempotencyKey: key });
          direct = sent.ok;
          if (sent.ok === false) console.error('Fact find invitation not accepted as the broker; using the Connect address', sent.detail);
        } catch (error) { console.error('Fact find invitation sender could not be read; using the Connect address', error instanceof Error ? error.message : 'unknown error'); }
        result = direct ? { sent: true as const } : await sendTemplateEmail('fact-find-invitation', to, { idempotencyKey: key, replyTo: broker.email || undefined, templateData: invitation });
      } catch (error) {
        console.error('Fact find invitation failed', error);
        await db.from('fact_find_links').delete().eq('id', link.data.id);
        return reply({ error: 'The invitation could not be sent. Please try again, or copy the link instead.' }, 502);
      }
      if (!result.sent) { await db.from('fact_find_links').delete().eq('id', link.data.id); return reply({ error: `${to} has unsubscribed from or bounced our emails, so the invitation was not sent. Copy the link or the SMS text instead.` }, 409); }
      const invitedAt = new Date().toISOString();
      check(await db.from('fact_find_applicants').update({ invited_at: invitedAt, invited_to: to }).eq('id', row.id));
      // Kept on the link itself so every invitation, not just the latest, shows in the fact find's history.
      await db.from('fact_find_links').update({ sent_to: to }).eq('id', link.data.id);
      await placeInOnboarding(caller, find.deal_id);
      return reply({ ok: true, sent_to: to, invited_at: invitedAt });
    }
    if (body.action === 'delete') {
      // One all-or-nothing database step, run as the caller so only someone who can manage the deal can delete its fact find.
      // It removes the fact find, its applicants, consents, links and checklist items, never the client or deal.
      const { data: removed, error } = await caller.rpc('fact_find_delete', { _fact_find_id: body.fact_find_id });
      if (error || !removed?.deleted) return error?.code === '42501' ? reply({ error: 'You cannot access this fact find.' }, 403) : reply({ error: 'Could not delete this fact find. Nothing was removed.' }, 500);
      // Stored files go after the records; a file left behind is unreachable and never undoes the deletion.
      const paths: string[] = Array.isArray(removed.paths) ? removed.paths.filter((path: unknown) => typeof path === 'string' && path.startsWith(`${removed.deal_id}/`)) : [];
      let filesLeft = 0;
      if (paths.length) { const { error: storageError } = await db.storage.from('client-documents').remove(paths); if (storageError) { filesLeft = paths.length; console.error('Fact find files could not be removed', storageError.message); } }
      return reply({ ok: true, applicants: removed.applicants, links: removed.links, items: removed.items, files: removed.files, files_left: filesLeft });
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
      return reply({ ok: true, id: find.id, moved_to_onboarding: await placeInOnboarding(caller, lead.id) });
    } else {
      const { data: applicant } = await caller.from('fact_find_applicants').select('id').eq('id', body.applicant_id).maybeSingle();
      if (!applicant) return reply({ error: 'You cannot access this applicant.' }, 403);
      applicantId = applicant.id;
      if (body.replace) check(await db.from('fact_find_links').update({ revoked_at: new Date().toISOString() }).eq('applicant_id', applicantId).is('revoked_at', null));
    }
    const token = randomToken();
    check(await db.from('fact_find_links').insert({ applicant_id: applicantId, token_hash: await hash(token) }));
    return reply({ ok: true, token, business: await businessName(db, brokerId) });
  } catch (error) { return reply({ error: error instanceof Error ? error.message : 'Please try again.' }, 500); }
});