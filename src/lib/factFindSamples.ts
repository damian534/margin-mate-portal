// Made-up fact finds for sample (preview) mode: one per journey stage, plus a completed pair awaiting review so the
// Request documents flow can be tried. Nothing here is ever saved or sent.
import { documentChecklist, type DocState } from '../../supabase/functions/_shared/factFindDocuments';
import type { FactFindApplicantRow, FactFindRow } from './factFindBroker';

const iso = (now: number, daysAgo: number) => new Date(now - daysAgo * 86_400_000).toISOString();
const ANSWERS = { jobs: [{ id: 'sample-job', type: 'full_time', employer: 'Sample Employer Pty Ltd', role: 'Sample role' }] } as never;

/** Frankie answered the four mandatory position categories; the insurance and the vehicle are saved the older way (insurer and premium; year, loan question, repayment and lender) to show they still read sensibly. Gia completed before they were asked. Frankie's dependants have a name and date of birth; Gia's were saved with ages only. */
const POSITION_ANSWERS = { dependants: 2, dependant_ages: [7, 3], dependant_list: [{ name: 'Mia Sample', dob: '2019-04-02' }, { name: 'Leo Sample', dob: '2023-11-20' }], title: 'ms', middle_name: 'Sample', gender: 'female', residency: 'citizen', postal_same: 'yes', jobs: [{ id: 'sample-job', type: 'full_time', employer: 'Sample Employer Pty Ltd', role: 'Sample role' }], asset_types: ['super'], super_fund: 'Sample Super', super_balance: 85000, insurances: [{ id: 'sample-insurance', insurer: 'Sample Mutual', insured: 600000, premium: 1800 }], accounts: [{ id: 'sample-acc', institution: 'Sample Bank everyday', balance: 3200, wages: true }], vehicles: [{ id: 'sample-vehicle', description: '2021 Toyota Hilux', value: 40000, has_loan: 'yes', loan: 15000, loan_repayment: 600, loan_lender: 'Sample Car Finance' }] } as never;
function person(id: string, name: string, now: number, patch: Partial<FactFindApplicantRow> = {}): FactFindApplicantRow {
  return { id, name, display_order: 0, current_step: 0, revision: 1, answers: ANSWERS, updated_at: iso(now, 1), signed_at: null, signature_name: null, declaration_text: null, signature_ip: null, fact_find_consents: [], fact_find_links: [{ id: `${id}-link`, created_at: iso(now, 6), expires_at: iso(now, -24), revoked_at: null, sent_to: null }], document_requests: [], ...patch };
}
const consent = (name: string, now: number) => [{ typed_name: name, accepted_at: iso(now, 5), ip: null, privacy_version: 'sample', privacy_text: 'Sample consent wording.', user_agent: 'Sample' }];
/** Completed as fact finds are now: submitted by the client, with no signature. */
const signed = (name: string, now: number) => ({ current_step: 6, fact_find_consents: consent(name, now), signed_at: iso(now, 3), signature_name: null, declaration_text: null, doc_id_type: 'passport' });
/** A received-and-checked upload for the first `count` checklist items (all of them when omitted). */
function uploads(id: string, now: number, count?: number) {
  const items = (documentChecklist('buying', 'passport', ANSWERS) ?? []).filter(item => !item.placeholder);
  return items.slice(0, count ?? items.length).map((item, i) => ({ id: `${id}-doc-${i}`, name: item.name, fact_find_item: item.key, status: 'approved', reviewed_at: iso(now, 1), document_request_files: [{ id: `${id}-file-${i}`, file_name: `${item.key}.pdf`, uploaded_at: iso(now, 2) }] }));
}
/** Ticks for the Next steps, a few hours apart. */
const ticks = (now: number, ...keys: string[]) => Object.fromEntries(keys.map((key, i) => [key, { at: iso(now, 2 - i / 10), by_name: 'Sample Broker' }]));
const row = (id: string, name: string, now: number, applicant: FactFindApplicantRow, patch: Partial<FactFindRow> = {}): FactFindRow => ({ id, deal_id: `preview-${id}`, status: '', progress_pct: 0, created_at: iso(now, 7), doc_purpose: null, stage: null, stage_basis: null, stage_history: [], leads: { first_name: name, last_name: '', opportunity_name: name }, fact_find_applicants: [applicant], ...patch });

export const isSampleFactFind = (find: { id: string }) => find.id.startsWith('sample-');
export function sampleFactFinds(now = Date.now()): FactFindRow[] {
  const names = ['Alex Pilot (Sample)', 'Bianca Trial (Sample)', 'Chris Demo (Sample)', 'Dana Example (Sample)', 'Eli Mock (Sample)', 'Frankie Review (Sample)', 'Gia Review (Sample)'];
  return [
    row('sample-1', names[0], now, person('sample-a1', names[0], now)),
    row('sample-2', names[1], now, person('sample-a2', names[1], now, { current_step: 3, fact_find_consents: consent(names[1], now) })),
    row('sample-3', names[2], now, person('sample-a3', names[2], now, { ...signed(names[2], now), document_requests: uploads('sample-a3', now, 2) }), { doc_purpose: 'buying', next_steps: ticks(now, 'review', 'mycrm_pack'), fact_find_assistant_requests: [{ id: 'sample-ask-3', step: 'credit_check', status: 'waiting_client', reason: 'Hello Pack sent; consent not accepted yet', created_at: iso(now, 1), updated_at: iso(now, 0.2) }], stage: 'fact_find_completed', stage_basis: 'documents_requested', stage_set_at: iso(now, 1), stage_history: [{ at: iso(now, 3), auto: true, reason: 'submitted', from: 'pending_fact_find', to: 'documents_requested' }, { at: iso(now, 1), by_name: 'Sample Broker', from: 'documents_requested', to: 'fact_find_completed' }] }),
    // Worked through the earlier five steps, so the credit check step is still open behind later ticks.
    row('sample-4', names[3], now, person('sample-a4', names[3], now, { ...signed(names[3], now), document_requests: uploads('sample-a4', now, 4).map((row, i) => i < 2 ? row : { ...row, status: 'uploaded', reviewed_at: null }) }), { doc_purpose: 'buying', next_steps: ticks(now, 'review', 'mycrm', 'hello_pack', 'select_documents', 'send_request'), stage: 'documents_requested', stage_basis: 'documents_requested', stage_set_at: iso(now, 3), stage_history: [{ at: iso(now, 3), auto: true, reason: 'submitted', from: 'pending_fact_find', to: 'documents_requested' }] }),
    row('sample-5', names[4], now, person('sample-a5', names[4], now, { ...signed(names[4], now), document_requests: uploads('sample-a5', now) }), { doc_purpose: 'buying', next_steps: ticks(now, 'review', 'mycrm_pack', 'credit_check', 'select_documents', 'send_request', 'review_documents', 'documents_complete') }),
    // Signed under the manual flow and waiting for review: nothing requested yet. Frankie earns a wage and has already
    // sent a passport photo (so that item is kept whatever is ticked); Gia runs a GST-registered sole-trader business.
    { ...row('sample-6', names[5], now, person('sample-a6', names[5], now, { ...signed(names[5], now), signed_at: iso(now, 1), doc_mode: 'manual', document_requests: [{ id: 'sample-a6-doc-0', name: 'Passport photo page', fact_find_item: 'passport', status: 'uploaded', document_request_files: [{ id: 'sample-a6-file-0', file_name: 'passport.jpg', uploaded_at: iso(now, 1) }] }] }),
      { doc_purpose: 'buying', next_steps: ticks(now, 'review', 'mycrm_pack', 'credit_check'), fact_find_assistant_requests: [{ id: 'sample-ask-6', step: 'select_documents', status: 'needs_damian', reason: 'Three documents the credit report doesn’t cover', proposal_status: 'draft', proposal: { applicants: [{ applicant_id: 'sample-a6', items: ['payslip_recent'], custom: [{ key: 'custom_giftletter', name: 'Gift letter' }] }, { applicant_id: 'sample-a7', items: ['tax_returns'], custom: [] }] }, created_at: iso(now, 0.5), updated_at: iso(now, 0.2) }], stage: 'fact_find_completed', stage_basis: 'documents_requested', stage_set_at: iso(now, 1), stage_history: [{ at: iso(now, 1), auto: true, reason: 'submitted', from: 'pending_fact_find', to: 'fact_find_completed' }] }),
      fact_find_applicants: [
        person('sample-a6', names[5], now, { ...signed(names[5], now), signed_at: iso(now, 1), doc_mode: 'manual', answers: POSITION_ANSWERS, document_requests: [{ id: 'sample-a6-doc-0', name: 'Passport photo page', fact_find_item: 'passport', status: 'uploaded', document_request_files: [{ id: 'sample-a6-file-0', file_name: 'passport.jpg', uploaded_at: iso(now, 1) }] }] }),
        person('sample-a7', names[6], now, { ...signed(names[6], now), signed_at: iso(now, 1), display_order: 1, doc_mode: 'manual', doc_id_type: 'licence', answers: { dependants: 2, dependant_ages: [4, 9], jobs: [{ id: 'sample-job-2', type: 'self_employed', structure: 'sole_trader', bas_registered: 'yes', employer: 'Sample Trading', role: 'Owner' }] } as never }),
      ] },
    // A couple part-way through their documents, one of Jordan's and one of Riley's sent back. Their deal also has its own requests (sampleDealDocuments).
    jointSample(now),
  ];
}
const JORDAN = 'Jordan Joint (Sample)'; const RILEY = 'Riley Joint (Sample)';
function jointSample(now: number): FactFindRow {
  const doc = (who: string, key: string, name: string, status: string, reason?: string) => ({ id: `${who}-${key}`, name, fact_find_item: key, status, rejection_reason: reason ?? null, reviewed_at: status === 'uploaded' ? null : iso(now, 1), uploaded_at: iso(now, 2), document_request_files: [{ id: `${who}-${key}-file`, file_name: `${key.replace(/_/g, '-')}.pdf`, uploaded_at: iso(now, 2) }] });
  const asked = { doc_mode: 'manual', doc_request: { requested_at: iso(now, 2.5), items: ['photo_id', 'medicare', 'payslip_recent', 'payslip_previous', 'bank_statements'], custom: [] } };
  return { ...row('sample-11', JORDAN, now, person('sample-a11', JORDAN, now), { doc_purpose: 'buying', next_steps: ticks(now, 'review', 'mycrm_pack', 'credit_check', 'send_request'), stage: 'documents_requested', stage_basis: 'documents_requested', stage_set_at: iso(now, 2), stage_history: [{ at: iso(now, 2), by_name: 'Sample Broker', from: 'fact_find_completed', to: 'documents_requested' }] }),
    fact_find_applicants: [
      person('sample-a11', JORDAN, now, { ...signed(JORDAN, now), ...asked, email: 'sample.ob11@example.com', document_requests: [doc('sample-a11', 'passport', 'Passport photo page', 'approved'), doc('sample-a11', 'medicare', 'Medicare card', 'approved'), doc('sample-a11', 'payslip_recent', 'Most recent payslip', 'rejected', 'The year-to-date figure is cut off. Please send the whole page.'), doc('sample-a11', 'payslip_previous', 'Previous payslip', 'uploaded')] }),
      person('sample-a12', RILEY, now, { ...signed(RILEY, now), ...asked, display_order: 1, email: 'riley.sample@example.com', document_requests: [doc('sample-a12', 'passport', 'Passport photo page', 'rejected', 'The photo is blurry and we can’t read the number. Please take it again in good light.'), doc('sample-a12', 'medicare', 'Medicare card', 'approved')] }),
    ] };
}
/** The made-up documents requested on the joint sample deal itself: one of Jordan's sent back, one of Riley's to come, one saved against nobody (shown under Jordan, as older Shared ones are), and two lender requests for the MIR tab. */
export function sampleDealDocuments(leadId: string, now = Date.now()) {
  if (leadId !== 'sample-lead-ob-11') return { applicants: [], documents: [], mir: { requests: [], documents: [] } };
  const doc = (id: string, applicant_id: string | null, section: string, name: string, description: string, status: string, reason: string | null = null) => { const held = status !== 'pending';
    return { id: `sample-deal-${id}`, lead_id: leadId, name, description, status, file_path: held ? `sample/${id}.pdf` : null, file_name: held ? `${id}.pdf` : null, file_size: null, uploaded_at: held ? iso(now, 1) : null, rejection_reason: reason, created_at: iso(now, 2), applicant_id, section, requested_at: iso(now, 2), files: held ? [{ id: `sample-deal-${id}-file`, document_request_id: `sample-deal-${id}`, file_path: `sample/${id}.pdf`, file_name: `${id}.pdf`, file_size: null, uploaded_at: iso(now, 1) }] : [] }; };
  const mir = (batch: string, days: number, row: ReturnType<typeof doc>) => ({ ...row, is_mir: true, mir_batch_id: batch, mir_requested_at: iso(now, days), requested_at: iso(now, days) }); const jordan = 'contact-card-primary-applicant';
  return { mir: { requests: [{ id: 'sample-mir-1', lender: 'Sample Bank', message: 'The lender needs these before they can finish assessing your loan.', requested_at: iso(now, 2), due_date: iso(now, -3) }, { id: 'sample-mir-2', lender: 'Sample Building Society', message: null, requested_at: iso(now, 9) }],
      documents: [mir('sample-mir-1', 2, doc('mir-payslip', jordan, 'Bank MIR', 'Updated payslip (last 4 weeks)', '', 'uploaded')), mir('sample-mir-1', 2, doc('mir-deposit', jordan, 'Bank MIR', 'Letter explaining the $12,000 deposit in March', '', 'pending')), mir('sample-mir-2', 9, doc('mir-card', 'sample-deal-riley', 'Bank MIR', 'Credit card closure letter', '', 'approved'))] },
    applicants: [{ id: 'sample-deal-riley', lead_id: leadId, name: RILEY, employment_type: 'PAYG', display_order: 1, email: 'riley.sample@example.com', phone: null }],
    documents: [doc('car-loan-statement', 'contact-card-primary-applicant', 'Additional', 'Car loan statement', 'Your latest statement, showing what you still owe.', 'rejected', 'This one is from 2025. Please send your latest statement.'), doc('gift-letter', 'sample-deal-riley', 'Additional', 'Gift letter', 'A short signed letter from the person giving you the money.', 'pending'), doc('rates-notice', null, 'Other', 'Council rates notice', 'The latest notice for your current home.', 'uploaded')] };
}
/** The client test preview's made-up list part-way through: one checked, one waiting for a check and two sent back. */
export const SAMPLE_ANSWERS = { first_name: 'Jordan', last_name: 'Sample', jobs: [{ id: 'sample-job', type: 'full_time', employer: 'Sample Employer Pty Ltd', role: 'Sample role' }] } as never;
export function sampleSentBack(now = Date.now()): DocState {
  const doc = (item: string, status: string, rejection_reason: string | null = null) => ({ item, status, rejection_reason, files: [{ id: `sample-${item}`, file_name: `${item.replace(/_/g, '-')}.pdf`, uploaded_at: iso(now, 1), test: true }] });
  return { purpose: null, id_type: 'passport', mode: 'manual', request: { items: ['photo_id', 'medicare', 'payslip_recent', 'payslip_previous', 'bank_statements', 'noa'], custom: [] }, uploads: [doc('passport', 'rejected', 'The photo is blurry and we can’t read the number. Please take it again in good light.'), doc('medicare', 'approved'), doc('payslip_recent', 'rejected', 'The year-to-date figure is cut off. Please send the whole page.'), doc('payslip_previous', 'uploaded')] } as DocState;
}
/** /client-portal/preview: the upload page with made-up documents. Nothing is loaded, uploaded or saved. */
export const samplePortal = () => ({ lead_id: 'sample', lead_name: 'Jordan Sample', applicant_name: 'Jordan Sample', bank_link: null, documents: [
  { id: 'p1', name: 'Car loan statement', description: 'Your latest statement, showing what you still owe.', status: 'rejected', file_name: 'car-loan.pdf', rejection_reason: 'This one is from 2025. Please send your latest statement.', section: 'Additional', files: [{ id: 'f1', file_name: 'car-loan.pdf', uploaded_at: new Date().toISOString() }] },
  { id: 'p2', name: 'Most recent payslip', description: 'The full page, including the year-to-date figures.', status: 'approved', file_name: 'payslip.pdf', rejection_reason: null, section: 'Income', files: [{ id: 'f2', file_name: 'payslip.pdf', uploaded_at: new Date().toISOString() }] },
  { id: 'p3', name: 'Previous payslip', description: null, status: 'uploaded', file_name: 'payslip-2.pdf', rejection_reason: null, section: 'Income', files: [{ id: 'f3', file_name: 'payslip-2.pdf', uploaded_at: new Date().toISOString() }] },
  { id: 'p4', name: 'Gift letter', description: 'A short signed letter from the person giving you the money.', status: 'pending', file_name: null, rejection_reason: null, section: 'Additional', files: [] },
] });
