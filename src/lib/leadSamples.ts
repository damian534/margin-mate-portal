// Made-up leads and follow-ups for sample (preview) mode, so the Leads dashboard can be looked at and tried
// without a real client on screen. Nothing here is ever saved or sent.
const DAY = 86_400_000;
const iso = (now: number, daysAgo: number) => new Date(now - daysAgo * DAY).toISOString();
const day = (now: number, daysAhead: number) => new Date(now + daysAhead * DAY).toISOString().slice(0, 10);

const BASE = { referral_partner_id: null, broker_id: null, custom_fields: {}, referrer_commission: null, referrer_commission_type: 'percentage', referrer_commission_paid: false, company_commission: null, company_commission_type: 'percentage', company_commission_paid: false, source_contact_id: null, referred_by_contact_id: null, wip_status: null, assigned_to: null, opportunity_name: null };

/** A made-up referrer, so a deal's referral source can be seen in sample mode. Never saved; has no login. */
export const SAMPLE_REFERRER_ID = 'sample-referrer-1';
export const sampleReferrers = () => [{ id: SAMPLE_REFERRER_ID, user_id: SAMPLE_REFERRER_ID, full_name: 'Riley Agent (Sample)', email: null, phone: null, company_name: 'Sample Realty', company_id: null, date_of_birth: null, spouse_name: null, interests: null, address: null, license_number: null, custom_fields: {}, broker_notes: null, created_at: new Date(0).toISOString() }];

export const isSampleLead = (lead: { id: string }) => lead.id.startsWith('sample-lead-');

export function sampleLeads(now = Date.now()) {
  const lead = (n: number, first: string, last: string, status: string, source: string, amount: number | null, purpose: string | null, createdDaysAgo: number, patch: Record<string, unknown> = {}) => ({
    ...BASE, id: `sample-lead-${n}`, first_name: first, last_name: `${last} (Sample)`, email: `sample${n}@example.com`, phone: `0400 000 00${n}`, loan_amount: amount, loan_purpose: purpose, status, source,
    created_at: iso(now, createdDaysAgo), updated_at: iso(now, Math.min(createdDaysAgo, 1)), stage_entered_at: iso(now, Math.min(createdDaysAgo, 3)), ...patch,
  });
  return [
    lead(1, 'Alex', 'Pilot', 'new', 'facebook', 650_000, 'Purchase — owner occupied', 1),
    lead(2, 'Bianca', 'Trial', 'contacted', 'google', 480_000, 'Refinance', 9),
    lead(3, 'Chris', 'Demo', 'in_progress', 'referral_partner', 920_000, 'Purchase — investment', 6, { opportunity_name: 'Demo family — investment purchase (Sample)', referral_partner_id: SAMPLE_REFERRER_ID }),
    lead(4, 'Dana', 'Example', 'qualified', 'instagram', 1_250_000, 'Purchase — owner occupied', 12),
    lead(5, 'Eli', 'Mock', 'contacted', 'direct_call', null, null, 20, { email: null }),
    lead(6, 'Frankie', 'Review', 'new', 'existing_client', 310_000, 'Top up', 2, { phone: null }),
  ];
}

export function sampleLeadTasks(now = Date.now()) {
  return [
    { id: 'sample-task-1', lead_id: 'sample-lead-2', due_date: day(now, -2), completed: false },
    { id: 'sample-task-2', lead_id: 'sample-lead-3', due_date: day(now, 0), completed: false },
    { id: 'sample-task-3', lead_id: 'sample-lead-4', due_date: day(now, 3), completed: false },
  ];
}

/** The made-up deal a sample fact find belongs to on the Onboarding board. */
export const sampleOnboardingDealId = (factFindId: string) => `sample-lead-ob-${factFindId.replace('sample-', '')}`;
/** The made-up second applicants of the two joint sample deals, as contacts. Never saved. */
export const SAMPLE_PARTNERS = [
  { id: 'sample-contact-riley', first_name: 'Riley', last_name: 'Joint (Sample)', email: 'riley.sample@example.com', phone: '0400 000 012' },
  { id: 'sample-contact-casey', first_name: 'Casey', last_name: 'Later (Sample)', email: 'casey.sample@example.com', phone: '0400 000 013' },
];
/**
 * Made-up Onboarding deals for sample mode: seven carry the sample fact finds (one per journey stage, plus two awaiting
 * review) and four have no fact find, so every merged column has a card to look at and move.
 */
export function sampleOnboardingLeads(now = Date.now()) {
  const deal = (n: number, first: string, last: string, wip: string, amount: number | null, daysAgo: number) => ({
    ...BASE, id: `sample-lead-ob-${n}`, first_name: first, last_name: `${last} (Sample)`, email: `sample.ob${n}@example.com`, phone: null, loan_amount: amount, loan_purpose: null, status: 'in_progress', source: 'client_referral',
    wip_status: wip, created_at: iso(now, daysAgo + 4), updated_at: iso(now, 1), stage_entered_at: iso(now, daysAgo),
  });
  return [
    deal(1, 'Alex', 'Pilot', 'pending_fact_find', 650_000, 6), deal(2, 'Bianca', 'Trial', 'pending_fact_find', 480_000, 5),
    deal(3, 'Chris', 'Demo', 'pending_fact_find', 920_000, 3), deal(6, 'Frankie', 'Review', 'pending_fact_find', 310_000, 1),
    deal(4, 'Dana', 'Example', 'pending_documents', 1_250_000, 3), deal(5, 'Eli', 'Mock', 'pending_documents', 540_000, 2),
    deal(7, 'Harper', 'NoFactFind', 'pending_documents', 700_000, 8), deal(8, 'Indi', 'Extras', 'pending_additional_docs', 830_000, 4),
    deal(9, 'Jules', 'Handover', 'sent_for_onboarding', 415_000, 2), deal(10, 'Kai', 'Starter', 'onboarding', null, 1),
    { ...deal(11, 'Jordan', 'Joint', 'pending_documents', 780_000, 2), co_applicant_contact_id: SAMPLE_PARTNERS[0].id },
    { ...deal(12, 'Morgan', 'Later', 'pending_documents', 690_000, 1), opportunity_name: 'Later family — purchase (Sample)', co_applicant_contact_id: SAMPLE_PARTNERS[1].id },
  ];
}

/** Made-up deals for the WIP, Pre-approved, Settled, Parked and Lost dashboards in sample mode. Never saved. */
export function sampleStageLeads(now = Date.now()) {
  const deal = (n: number, first: string, last: string, status: string, wip: string | null, amount: number | null, daysAgo: number, patch: Record<string, unknown> = {}) => ({
    ...BASE, id: `sample-lead-st-${n}`, first_name: first, last_name: `${last} (Sample)`, email: `sample.st${n}@example.com`, phone: `0400 000 1${String(n).padStart(2, '0')}`, loan_amount: amount, loan_purpose: 'Purchase — owner occupied', status, source: 'client_referral',
    wip_status: wip, created_at: iso(now, daysAgo + 10), updated_at: iso(now, 1), stage_entered_at: iso(now, daysAgo), ...patch,
  });
  return [
    deal(1, 'Lena', 'Research', 'in_progress', 'researching', 610_000, 1), deal(2, 'Milo', 'Proposal', 'in_progress', 'proposal_sent', 880_000, 5),
    deal(3, 'Nora', 'Lodged', 'in_progress', 'lodged', 1_100_000, 9, { opportunity_name: 'Lodged family — refinance (Sample)' }), deal(4, 'Omar', 'Conditional', 'in_progress', 'conditional_approval', 540_000, 2),
    deal(5, 'Priya', 'Preapproved', 'in_progress', 'preapproved', 760_000, 12), deal(6, 'Quinn', 'Preapproved', 'in_progress', 'preapproved', 495_000, 3),
    deal(7, 'Rosa', 'Settled', 'in_progress', 'settled', 930_000, 20, { settled_date: day(now, -20) }), deal(8, 'Sam', 'Settled', 'in_progress', 'settled', 415_000, 40, { settled_date: day(now, -40) }),
    deal(9, 'Tess', 'Parked', 'parked', null, 700_000, 15), deal(10, 'Uma', 'Parked', 'parked', null, null, 30),
    deal(11, 'Vic', 'Lost', 'lost', null, 350_000, 25), deal(12, 'Wren', 'Lost', 'lost', null, 520_000, 60),
  ];
}
