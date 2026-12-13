// Made-up fact finds for sample (preview) mode, one per journey stage. Nothing here is ever saved or sent.
import { documentChecklist } from '../../supabase/functions/_shared/factFindDocuments';
import type { FactFindApplicantRow, FactFindRow } from './factFindBroker';

const iso = (now: number, daysAgo: number) => new Date(now - daysAgo * 86_400_000).toISOString();
const ANSWERS = { jobs: [{ id: 'sample-job', type: 'full_time', employer: 'Sample Employer Pty Ltd', role: 'Sample role' }] } as never;

function person(id: string, name: string, now: number, patch: Partial<FactFindApplicantRow> = {}): FactFindApplicantRow {
  return { id, name, display_order: 0, current_step: 0, revision: 1, answers: ANSWERS, updated_at: iso(now, 1), signed_at: null, signature_name: null, declaration_text: null, signature_ip: null, fact_find_consents: [], fact_find_links: [{ id: `${id}-link`, created_at: iso(now, 6), expires_at: iso(now, -24), revoked_at: null, sent_to: null }], document_requests: [], ...patch };
}
const consent = (name: string, now: number) => [{ typed_name: name, accepted_at: iso(now, 5), ip: null, privacy_version: 'sample', privacy_text: 'Sample consent wording.', user_agent: 'Sample' }];
const signed = (name: string, now: number) => ({ current_step: 6, fact_find_consents: consent(name, now), signed_at: iso(now, 3), signature_name: name, declaration_text: 'Sample declaration.', doc_id_type: 'passport' });
/** A received-and-checked upload for the first `count` checklist items (all of them when omitted). */
function uploads(id: string, now: number, count?: number) {
  const items = (documentChecklist('buying', 'passport', ANSWERS) ?? []).filter(item => !item.placeholder);
  return items.slice(0, count ?? items.length).map((item, i) => ({ id: `${id}-doc-${i}`, name: item.name, fact_find_item: item.key, status: 'approved', reviewed_at: iso(now, 1), document_request_files: [{ id: `${id}-file-${i}`, file_name: `${item.key}.pdf`, uploaded_at: iso(now, 2) }] }));
}
const row = (id: string, name: string, now: number, applicant: FactFindApplicantRow, patch: Partial<FactFindRow> = {}): FactFindRow => ({ id, deal_id: `preview-${id}`, status: '', progress_pct: 0, created_at: iso(now, 7), doc_purpose: null, stage: null, stage_basis: null, stage_history: [], leads: { first_name: name, last_name: '', opportunity_name: name }, fact_find_applicants: [applicant], ...patch });

export const isSampleFactFind = (find: { id: string }) => find.id.startsWith('sample-');
export function sampleFactFinds(now = Date.now()): FactFindRow[] {
  const names = ['Alex Pilot (Sample)', 'Bianca Trial (Sample)', 'Chris Demo (Sample)', 'Dana Example (Sample)', 'Eli Mock (Sample)'];
  return [
    row('sample-1', names[0], now, person('sample-a1', names[0], now)),
    row('sample-2', names[1], now, person('sample-a2', names[1], now, { current_step: 3, fact_find_consents: consent(names[1], now) })),
    row('sample-3', names[2], now, person('sample-a3', names[2], now, { ...signed(names[2], now), document_requests: uploads('sample-a3', now, 2) }), { doc_purpose: 'buying', stage: 'fact_find_completed', stage_basis: 'documents_requested', stage_set_at: iso(now, 1), stage_history: [{ at: iso(now, 3), auto: true, reason: 'signed', from: 'pending_fact_find', to: 'documents_requested' }, { at: iso(now, 1), by_name: 'Sample Broker', from: 'documents_requested', to: 'fact_find_completed' }] }),
    row('sample-4', names[3], now, person('sample-a4', names[3], now, { ...signed(names[3], now), document_requests: uploads('sample-a4', now, 4) }), { doc_purpose: 'buying', stage: 'documents_requested', stage_basis: 'documents_requested', stage_set_at: iso(now, 3), stage_history: [{ at: iso(now, 3), auto: true, reason: 'signed', from: 'pending_fact_find', to: 'documents_requested' }] }),
    row('sample-5', names[4], now, person('sample-a5', names[4], now, { ...signed(names[4], now), document_requests: uploads('sample-a5', now) }), { doc_purpose: 'buying' }),
  ];
}
