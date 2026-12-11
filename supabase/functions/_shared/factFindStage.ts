// Where a deal sits while its fact find is outstanding. Dependency-free so the function and the browser tests share it.
export const PENDING_FACT_FIND_STAGE = 'pending_fact_find';
type Stage = { name: string; label?: string | null; dashboard?: string | null };
const normalise = (value: string) => value.trim().toLowerCase().replace(/[\s/-]+/g, '_');
const CLOSED = ['parked', 'lost', 'settled'];

/**
 * True when creating or sending a fact find should place the deal in the Pending Fact Find stage: only deals still on
 * the Leads board move. Deals already in Onboarding, WIP, Pre-approved, Settled, Parked or Lost are never moved.
 */
export function movesToPendingFactFind(lead: { status: string; wip_status?: string | null }, leadStatuses: Stage[], wipStatuses: Stage[]) {
  if (!wipStatuses.some(stage => stage.name === PENDING_FACT_FIND_STAGE)) return false;
  const status = leadStatuses.find(stage => stage.name === lead.status);
  const closed = status?.dashboard ?? CLOSED.find(board => [normalise(lead.status), normalise(status?.label ?? '')].some(key => key.split('_').includes(board)));
  if (closed && CLOSED.includes(closed)) return false;
  if (!lead.wip_status) return true;
  return wipStatuses.find(stage => stage.name === lead.wip_status)?.dashboard === 'leads';
}
