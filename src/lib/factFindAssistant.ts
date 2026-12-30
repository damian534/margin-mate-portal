// "Ask Assistant" on the Next steps: what a request looks like, what it says on screen, and who may ask. Pure, apart
// from the three calls at the end. The server checks every one of these rules again.
import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { isApproverEmail } from '../../supabase/functions/_shared/assistantAccount';
import type { CustomDoc } from '../../supabase/functions/_shared/factFindDocuments';
import type { FactFindRow, StepTick } from './factFindBroker';
import { isTicked, tickBlocked, type NextStepKey } from './factFindNextSteps';
import { normalise, requestOptions, startingSelection, type Selection } from './factFindRequest';
import { hasRequest } from '../../supabase/functions/_shared/factFindDocuments';

export type AssistantStatus = 'requested' | 'in_progress' | 'waiting_client' | 'needs_damian' | 'done' | 'failed';
/** Documents the assistant suggests asking one applicant for. A draft: nothing is requested until a person saves it. */
export type ProposedDocuments = { applicant_id: string; items: string[]; custom: CustomDoc[] };
export type ProposedReview = { document_request_id: string; name: string; recommend: 'checked' | 'decline'; reason: string | null };
export type AssistantRequest = { id: string; step: string; status: AssistantStatus; reason: string | null; proposal?: { applicants?: ProposedDocuments[]; reviews?: ProposedReview[] } | null; proposal_status?: 'draft' | 'approved' | 'dismissed' | null; created_at: string; updated_at: string };

export const ASSISTANT_STEPS = ['mycrm_pack', 'credit_check', 'select_documents', 'review_documents'] as const;
export type AssistantStep = typeof ASSISTANT_STEPS[number];
/** What the assistant can be asked on a step: on “Approve and send” it proposes the list, still asked for as `select_documents`. */
export const assistantStepOn = (step: NextStepKey): AssistantStep | null => step === 'send_request' ? 'select_documents' : isAssistantStep(step) ? step : null;
/** The step an assistant request belongs to. */
export const stepOf = (step: string): NextStepKey => step === 'select_documents' ? 'send_request' : step as NextStepKey;
export const isAssistantStep = (key: string): key is AssistantStep => (ASSISTANT_STEPS as readonly string[]).includes(key);
export const STATUS_WORDS: Record<AssistantStatus, string> = { requested: 'Requested', in_progress: 'In progress', waiting_client: 'Waiting for client', needs_damian: 'Needs Damian', done: 'Done', failed: 'Failed' };
export const isActive = (request?: AssistantRequest | null) => !!request && request.status !== 'done' && request.status !== 'failed';
export const NOT_CONNECTED = 'Assistant not connected yet';
export const WAITING_CONSENT = 'Waiting for privacy consent';

/** The latest request for a step. */
export const latestRequest = (find: FactFindRow, step: string): AssistantRequest | null =>
  (find.fact_find_assistant_requests ?? []).filter(request => request.step === step).sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null;
/** Why the assistant cannot be asked right now, or null. A ticked step has nothing left to ask. */
export function askBlocked(find: FactFindRow, step: AssistantStep, who: { email?: string | null; closed: boolean }): string | null {
  if (!isApproverEmail(who.email)) return 'Only Damian can ask the assistant.';
  if (who.closed) return 'This deal is closed.';
  if (isTicked(find.next_steps, stepOf(step))) return 'This step is already ticked.';
  if (isActive(latestRequest(find, step))) return 'The assistant already has this step.';
  return tickBlocked(find.next_steps, stepOf(step));
}
/**
 * Step 3 waits on the client accepting the privacy consent in MyCRM, which Connect cannot see. It reads as waiting until
 * the assistant reports that work has moved on, or someone ticks the step.
 */
export function waitingForConsent(find: FactFindRow) {
  if (isTicked(find.next_steps, 'credit_check') || tickBlocked(find.next_steps, 'credit_check')) return false;
  const status = latestRequest(find, 'credit_check')?.status;
  return status !== 'in_progress' && status !== 'needs_damian';
}
/** The proposed list to show on step 4, until the step is ticked: a draft to decide on, or an approved one to open again. */
export function proposedDocuments(find: FactFindRow): { request: AssistantRequest; people: { id: string; name: string; documents: string[] }[]; approved: boolean } | null {
  const request = latestRequest(find, 'select_documents'); const approved = request?.proposal_status === 'approved';
  if (!request?.proposal?.applicants || isTicked(find.next_steps, stepOf('select_documents')) || !(approved || (request.proposal_status === 'draft' && isActive(request)))) return null;
  const people = request.proposal.applicants.flatMap(entry => {
    const applicant = find.fact_find_applicants.find(person => person.id === entry.applicant_id);
    if (!applicant) return [];
    const wanted = new Set([...entry.items, ...entry.custom.map(doc => doc.key)]);
    return [{ id: applicant.id, name: applicant.name, documents: requestOptions(applicant, find.doc_purpose, entry.custom).filter(option => wanted.has(option.key)).map(option => option.name) }];
  });
  return { request, people, approved };
}
/** The Request documents window opened from a proposal: what is already requested or held, plus the proposed items. Unsaved. */
export function selectionFrom(applicant: FactFindRow['fact_find_applicants'][number], purpose: string | null | undefined, proposal: ProposedDocuments[]): Selection {
  const start = startingSelection(applicant, purpose); const entry = proposal.find(item => item.applicant_id === applicant.id);
  return normalise(applicant, { ...start, items: [...(hasRequest(applicant.doc_request) ? start.items : []), ...(entry?.items ?? []), ...(entry?.custom ?? []).map(doc => doc.key)], custom: [...start.custom, ...(entry?.custom ?? []).filter(doc => !start.custom.some(own => own.key === doc.key))] }, purpose);
}
/** Sample mode, on screen only: a new request, one decision, or a tick that closes what was open. */
export const withSampleRequest = (find: FactFindRow, step: AssistantStep, at = new Date().toISOString()): FactFindRow => ({ ...find, fact_find_assistant_requests: [...(find.fact_find_assistant_requests ?? []), { id: `sample-request-${step}-${at}`, step, status: 'requested', reason: null, created_at: at, updated_at: at }] });
export const withDecision = (find: FactFindRow, id: string, decision: Decision): FactFindRow => ({ ...find, fact_find_assistant_requests: (find.fact_find_assistant_requests ?? []).map(request => request.id !== id ? request : decision === 'cancel' ? { ...request, status: 'failed', reason: 'Cancelled by Damian' } : { ...request, status: 'done', proposal_status: decision === 'approve' ? 'approved' : 'dismissed', reason: `Draft list ${decision === 'approve' ? 'approved' : 'dismissed'} by Damian` }) });
export const withTicks = (find: FactFindRow, ticks: Record<string, StepTick>): FactFindRow => ({ ...find, next_steps: ticks, fact_find_assistant_requests: (find.fact_find_assistant_requests ?? []).map(request => isActive(request) && isTicked(ticks, stepOf(request.step)) ? { ...request, status: 'done', reason: 'Step ticked by Sample Broker' } : request) });

export class AssistantError extends Error { constructor(message: string, public code = '') { super(message); } }
/** Asks the assistant to do one step. The server decides whether it may be asked and sends the notice; nothing goes to the client. */
export async function askAssistant(findId: string, step: AssistantStep) {
  const { error } = await supabase.functions.invoke('fact-find-assistant', { body: { fact_find_id: findId, step } });
  if (!error) return;
  const details = error instanceof FunctionsHttpError ? await error.context.json().catch(() => null) : null;
  throw new AssistantError(details?.error ?? 'Could not reach the server. Please check your connection and try again.', details?.code);
}
export type Decision = 'approve' | 'dismiss' | 'cancel';
/** Damian's decision on a request: approve or dismiss a draft list, or cancel. Never requests a document or sends anything. */
export async function decideRequest(requestId: string, decision: Decision) {
  const { error } = await supabase.rpc('fact_find_assistant_decide', { _request_id: requestId, _decision: decision });
  if (error) throw new AssistantError(error.code === '42501' || error.code === '22023' ? error.message : 'Could not save this. Please try again.');
}
