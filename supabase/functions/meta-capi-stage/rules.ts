// Pure rules for reporting CRM stage moves to Meta. No Deno or database access here,
// so the browser test suite can exercise them directly.
import type { MetaCustomData, MetaEventInput, MetaEventName } from "../_shared/metaCapi.ts";

export const ACQUIRE_SOURCE = "Margin Acquire landing page";
export const SETTLED = "settled";
/** Upfront commission assumed on the loan amount when valuing a settled deal. */
export const UPFRONT_RATE = 0.0065;

export type StageEventName = Extract<MetaEventName, "CompleteRegistration" | "SubmitApplication" | "Purchase">;

/**
 * Stage -> Meta event. Keys are public.wip_statuses.name; the trigger
 * public.queue_meta_capi_stage() holds the same mapping and must change with it.
 *
 *   lite_onboard, pending_fact_find, sent_for_onboarding -> CompleteRegistration
 *       (the lead became an onboarding client; one event per lead, whichever comes first)
 *   lodged                                               -> SubmitApplication
 *   settled (as the WIP stage or as leads.status)        -> Purchase, with currency and value
 *
 * Every other stage reports nothing: meeting_booked is already reported as Schedule by
 * calendly-webhook, and pre-approval, proposal and approval stages are not Meta events.
 */
export const STAGE_EVENTS: Readonly<Record<string, StageEventName>> = {
  lite_onboard: "CompleteRegistration",
  pending_fact_find: "CompleteRegistration",
  sent_for_onboarding: "CompleteRegistration",
  lodged: "SubmitApplication",
  settled: "Purchase",
};

export interface StageEvent { stage: string; event: StageEventName }

/** The Meta event for a lead's stage, or null. A settled status wins over any WIP stage. */
export function stageEvent(wipStatus?: string | null, status?: string | null): StageEvent | null {
  if (status === SETTLED || wipStatus === SETTLED) return { stage: SETTLED, event: "Purchase" };
  if (!wipStatus || !Object.prototype.hasOwnProperty.call(STAGE_EVENTS, wipStatus)) return null;
  return { stage: wipStatus, event: STAGE_EVENTS[wipStatus] };
}

export function isStageEventName(value: unknown): value is StageEventName {
  return value === "CompleteRegistration" || value === "SubmitApplication" || value === "Purchase";
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown) => typeof value === "string" && value.trim() ? value.trim() : undefined;

export interface StageLead {
  id: string;
  source?: string | null;
  email?: string | null;
  phone?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  loan_amount?: number | string | null;
  mandate_fee?: number | string | null;
  metadata?: unknown;
}

/** Only leads from the Meta-ad landing page are ever reported to Meta. */
export function isEligible(lead: Pick<StageLead, "source" | "metadata">): boolean {
  return lead.source === ACQUIRE_SOURCE || "meta_tracking" in record(lead.metadata);
}

export function stageEventId(leadId: string, stage: string): string {
  return `stage_${leadId}_${stage}`;
}

/** Mandate fee plus the upfront commission on the loan; 0 when neither is known. */
export function purchaseValue(lead: Pick<StageLead, "loan_amount" | "mandate_fee">): number {
  const amount = (value: unknown) => {
    const number = typeof value === "string" ? Number(value) : value;
    return typeof number === "number" && Number.isFinite(number) ? number : 0;
  };
  return Math.round((amount(lead.mandate_fee) + UPFRONT_RATE * amount(lead.loan_amount)) * 100) / 100;
}

export function customDataFor(event: StageEventName, lead: Pick<StageLead, "loan_amount" | "mandate_fee">): MetaCustomData | undefined {
  return event === "Purchase" ? { currency: "AUD", value: purchaseValue(lead) } : undefined;
}

export interface SentEntry { event_id: string; stage: string; sent_at: string }

/** True once metadata.meta_capi_events_sent already holds this Meta event. */
export function alreadySent(metadata: unknown, event: string): boolean {
  return Object.prototype.hasOwnProperty.call(record(record(metadata).meta_capi_events_sent), event);
}

/** Metadata with this event recorded as sent; every other key and event is kept. */
export function markSent(metadata: unknown, event: string, entry: SentEntry): Record<string, unknown> {
  const current = record(metadata);
  return { ...current, meta_capi_events_sent: { ...record(current.meta_capi_events_sent), [event]: entry } };
}

export function stageCapiInput(lead: StageLead, job: { meta_event: StageEventName; event_id: string }): MetaEventInput {
  const tracking = record(record(lead.metadata).meta_tracking);
  const customData = customDataFor(job.meta_event, lead);
  return {
    eventName: job.meta_event,
    eventId: job.event_id,
    email: text(lead.email),
    phone: text(lead.phone),
    first_name: text(lead.first_name),
    last_name: text(lead.last_name),
    fbp: text(tracking.fbp),
    fbc: text(tracking.fbc),
    actionSource: "system_generated",
    ...(customData ? { customData } : {}),
  };
}
