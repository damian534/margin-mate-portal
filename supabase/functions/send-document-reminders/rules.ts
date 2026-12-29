// Which files the daily documents reminder leaves alone. Kept pure so a test can hold it.
const CLOSED_STATUSES = new Set(["lost", "lost/archived", "archived", "parked", "withdrawn", "declined", "settled"]);

/** True when a file is closed, parked, settled or paused, so its clients are never chased for documents. */
export function reminderStopped(lead: { status?: string | null; wip_status?: string | null; doc_reminders_paused?: boolean | null }): boolean {
  if (lead.doc_reminders_paused) return true;
  if (String(lead.wip_status || "").toLowerCase() === "settled") return true;
  return CLOSED_STATUSES.has(String(lead.status || "").trim().toLowerCase());
}

// Declined deal documents requested before 21 Dec 2026 Melbourne time are not chased.
// Pending deal documents keep their existing behaviour regardless of request date.
const DECLINED_DEAL_DOCUMENT_CUTOFF = Date.parse('2026-12-20T13:00:00Z');

export function declinedDealDocumentChaseable(row: { status: string; requested_at: string }): boolean {
  return row.status !== 'rejected' || Date.parse(row.requested_at) >= DECLINED_DEAL_DOCUMENT_CUTOFF;
}
