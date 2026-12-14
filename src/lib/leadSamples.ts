// Made-up leads and follow-ups for sample (preview) mode, so the Leads dashboard can be looked at and tried
// without a real client on screen. Nothing here is ever saved or sent.
const DAY = 86_400_000;
const iso = (now: number, daysAgo: number) => new Date(now - daysAgo * DAY).toISOString();
const day = (now: number, daysAhead: number) => new Date(now + daysAhead * DAY).toISOString().slice(0, 10);

const BASE = { referral_partner_id: null, broker_id: null, custom_fields: {}, referrer_commission: null, referrer_commission_type: 'percentage', referrer_commission_paid: false, company_commission: null, company_commission_type: 'percentage', company_commission_paid: false, source_contact_id: null, referred_by_contact_id: null, wip_status: null, assigned_to: null, opportunity_name: null };

export const isSampleLead = (lead: { id: string }) => lead.id.startsWith('sample-lead-');

export function sampleLeads(now = Date.now()) {
  const lead = (n: number, first: string, last: string, status: string, source: string, amount: number | null, purpose: string | null, createdDaysAgo: number, patch: Record<string, unknown> = {}) => ({
    ...BASE, id: `sample-lead-${n}`, first_name: first, last_name: `${last} (Sample)`, email: `sample${n}@example.com`, phone: `0400 000 00${n}`, loan_amount: amount, loan_purpose: purpose, status, source,
    created_at: iso(now, createdDaysAgo), updated_at: iso(now, Math.min(createdDaysAgo, 1)), stage_entered_at: iso(now, Math.min(createdDaysAgo, 3)), ...patch,
  });
  return [
    lead(1, 'Alex', 'Pilot', 'new', 'facebook', 650_000, 'Purchase — owner occupied', 1),
    lead(2, 'Bianca', 'Trial', 'contacted', 'google', 480_000, 'Refinance', 9),
    lead(3, 'Chris', 'Demo', 'in_progress', 'client_referral', 920_000, 'Purchase — investment', 6, { opportunity_name: 'Demo family — investment purchase (Sample)' }),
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
