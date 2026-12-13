export const NO_SHOW_STAGE = 'no_show';

/**
 * The single lead update made when a broker marks a booked call as a no-show:
 * the time is recorded (other saved details are kept) and the lead moves to the No Show stage,
 * which is what starts a switched-on No Show workflow.
 */
export function noShowUpdate(metadata: unknown, now: Date = new Date()): { metadata: Record<string, unknown>; wip_status: typeof NO_SHOW_STAGE } {
  const current = metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? (metadata as Record<string, unknown>) : {};
  return { metadata: { ...current, calendly_no_show_at: now.toISOString() }, wip_status: NO_SHOW_STAGE };
}
