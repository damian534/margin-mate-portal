// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { PENDING_FACT_FIND_STAGE, movesToPendingFactFind } from '../../supabase/functions/_shared/factFindStage';
import { getDealDashboard } from './crmDashboardGroups';

const leadStatuses = [{ name: 'new', label: 'New', dashboard: 'leads' }, { name: 'parked', label: 'Parked', dashboard: 'parked' }, { name: 'lost/archived', label: 'Lost/Archived', dashboard: 'lost' }];
const wipStatuses = [{ name: 'pending_fact_find', label: 'Pending Fact Find', dashboard: 'onboarding' }, { name: 'pending_documents', label: 'Pending Documents', dashboard: 'onboarding' }, { name: 'meeting_booked', label: 'Meeting Booked', dashboard: 'leads' }, { name: 'lodged', label: 'Lodged', dashboard: 'wip' }, { name: 'settled', label: 'Settled', dashboard: 'settled' }];
const moves = (lead: { status: string; wip_status?: string | null }) => movesToPendingFactFind(lead, leadStatuses, wipStatuses);

describe('fact find places the deal in Onboarding / Pending Fact Find', () => {
  it('moves a deal from the Leads board into the Onboarding dashboard', () => {
    const lead = { status: 'new', wip_status: null };
    expect(getDealDashboard(lead, leadStatuses, wipStatuses)).toBe('leads');
    expect(moves(lead)).toBe(true);
    expect(getDealDashboard({ ...lead, wip_status: PENDING_FACT_FIND_STAGE }, leadStatuses, wipStatuses)).toBe('onboarding');
  });
  it('moves a deal sitting in a processing column shown on the Leads board', () => expect(moves({ status: 'new', wip_status: 'meeting_booked' })).toBe(true));
  it('leaves a deal already in Onboarding in its column', () => expect(moves({ status: 'new', wip_status: 'pending_documents' })).toBe(false));
  it('never moves a deal that is further along', () => { expect(moves({ status: 'in_progress', wip_status: 'lodged' })).toBe(false); expect(moves({ status: 'in_progress', wip_status: 'settled' })).toBe(false); });
  it('never moves parked or lost deals', () => { expect(moves({ status: 'parked', wip_status: null })).toBe(false); expect(moves({ status: 'lost/archived', wip_status: null })).toBe(false); });
  it('does nothing when the brokerage has no Pending Fact Find stage', () => expect(movesToPendingFactFind({ status: 'new' }, leadStatuses, wipStatuses.slice(1))).toBe(false));
});
