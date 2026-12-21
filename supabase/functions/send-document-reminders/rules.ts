// Which files the daily documents reminder leaves alone. Kept pure so a test can hold it.
const CLOSED_STATUSES = new Set(["lost", "lost/archived", "archived", "parked", "withdrawn", "declined", "settled"]);

/** True when a file is closed, parked, settled or paused, so its clients are never chased for documents. */
export function reminderStopped(lead: { status?: string | null; wip_status?: string | null; doc_reminders_paused?: boolean | null }): boolean {
  if (lead.doc_reminders_paused) return true;
  if (String(lead.wip_status || "").toLowerCase() === "settled") return true;
  return CLOSED_STATUSES.has(String(lead.status || "").trim().toLowerCase());
}
