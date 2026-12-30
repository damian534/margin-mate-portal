// The internal "Next steps" checklist staff follow once a client has completed their fact find. Pure: the wording,
// the order and what may be ticked. Ticking a step is a record of who did it and when — it never sends anything.
// The database function fact_find_next_step enforces the same order.
import { NEXT_STEP_KEYS, NEXT_STEP_LABEL, type FactFindRow, type StepTick } from './factFindBroker';

export type NextStepKey = typeof NEXT_STEP_KEYS[number];
/** An existing tool a step can open. Opening one never sends or saves anything by itself. */
export type NextStepTool = 'answers' | 'pdf' | 'email' | 'request' | 'request_email' | 'documents';
export interface NextStep { key: NextStepKey; number: number; label: string; /** The few words shown on a board card. */ short: string; /** What to do, in plain words. */ todo: string; /** When the step may be ticked. */ done: string; /** The buttons that open the tools for this step. */ tools: { tool: NextStepTool; label: string }[] }
export const NEXT_STEPS: NextStep[] = [
  { key: 'review', number: 1, label: NEXT_STEP_LABEL.review, short: 'Review fact find', tools: [{ tool: 'answers', label: 'Go to the answers' }],
    todo: 'Read every applicant’s answers on the Fact Find tab: personal details, three years of addresses and jobs, income, dependants, assets and debts. Write down anything missing or unclear.',
    done: 'Done when you have read all of the answers for every applicant.' },
  { key: 'mycrm_pack', number: 2, label: NEXT_STEP_LABEL.mycrm_pack, short: 'MyCRM and Hello Pack', tools: [{ tool: 'pdf', label: 'Download answers (PDF)' }, { tool: 'email', label: 'Open email to client' }],
    todo: 'Enter the fact find in this client’s file in MyCRM (the answers PDF has everything), then send the Hello Pack from MyCRM. It carries the Credit Guide and the privacy consent.',
    done: 'Done when the client is in MyCRM and the Hello Pack has been sent from there.' },
  { key: 'credit_check', number: 3, label: NEXT_STEP_LABEL.credit_check, short: 'Credit check', tools: [],
    todo: 'Once the client accepts the privacy consent, run the Veda credit check and update their liabilities in MyCRM to match the report.',
    done: 'Done when the credit report is in and the liabilities in MyCRM are updated.' },
  { key: 'send_request', number: 4, label: NEXT_STEP_LABEL.send_request, short: 'Approve and send request', tools: [{ tool: 'request', label: 'Open Request documents' }, { tool: 'request_email', label: 'Open document request email' }],
    todo: 'The assistant can propose a draft list, limited to what the credit report doesn’t already cover. Damian checks it in Request documents, changes anything and sets the years, then presses Review and send. The email shows the client’s name, their address and every document, and goes only on Confirm send.',
    done: 'Done when the document request email has been sent to the client.' },
  { key: 'review_documents', number: 5, label: NEXT_STEP_LABEL.review_documents, short: 'Review documents', tools: [{ tool: 'documents', label: 'Open Documents' }],
    todo: 'Check each uploaded document. The assistant can recommend Checked OK or draft a reason to decline; Damian decides on the Documents tab.',
    done: 'Done when every uploaded document has been approved or declined.' },
  { key: 'documents_complete', number: 6, label: NEXT_STEP_LABEL.documents_complete, short: 'Documents complete', tools: [{ tool: 'documents', label: 'Open Documents' }],
    todo: 'Confirm that every requested document is in and Checked OK, with nothing left to re-upload.',
    done: 'Done when every requested document is Checked OK.' },
];
export const ONBOARDING_WAITING = 'Waiting for the fact find to be completed';
export type Ticks = Record<string, StepTick> | null | undefined;
const has = (ticks: Ticks, key: string) => !!ticks && Object.prototype.hasOwnProperty.call(ticks, key);
/** Until 30 Dec 2026 step 2 was two steps. It reads as done from its own tick, or when both earlier ticks are there; one alone is not enough. */
const OLD_HALVES = ['mycrm', 'hello_pack'] as const;
export const isTicked = (ticks: Ticks, key: string) => has(ticks, key) || (key === 'mycrm_pack' && OLD_HALVES.every(half => has(ticks, half)));
/** Who ticked a step and when. Step 2 done through the two earlier ticks reads as finished when the later one was made. */
export function tickOf(ticks: Ticks, key: NextStepKey): StepTick | null {
  if (!isTicked(ticks, key)) return null;
  return ticks![key] ?? OLD_HALVES.map(half => ticks![half]).sort((a, b) => a.at.localeCompare(b.at)).at(-1)!;
}
/** The one earlier half of step 2 that was ticked, when the other never was: shown on the step so it is not lost. */
export function halfDone(ticks: Ticks): { ticked: string; missing: string; tick: StepTick } | null {
  if (isTicked(ticks, 'mycrm_pack')) return null;
  const half = OLD_HALVES.find(key => has(ticks, key));
  return half ? { ticked: NEXT_STEP_LABEL[half], missing: NEXT_STEP_LABEL[OLD_HALVES.find(key => key !== half)!], tick: ticks![half] } : null;
}
/**
 * Choosing the documents was a step of its own until 30 Dec 2026. That tick alone never finishes the merged step, which needs
 * the request approved and sent (`send_request`), so it is shown on the open step and kept in the history.
 */
export const selectedEarlier = (ticks: Ticks): StepTick | null => has(ticks, 'select_documents') && !isTicked(ticks, 'send_request') ? ticks!.select_documents : null;
/** A file whose later steps were ticked before this step existed. The step is still open; no tick is made up for it. */
export const skippedEarlier = (ticks: Ticks, key: NextStepKey) => !isTicked(ticks, key) && NEXT_STEPS.some(later => later.number > NEXT_STEPS.find(s => s.key === key)!.number && isTicked(ticks, later.key));
export const doneCount = (ticks: Ticks) => NEXT_STEPS.filter(step => isTicked(ticks, step.key)).length;
/** The first step not yet ticked, or null when all six are done. */
export const currentStep = (ticks: Ticks): NextStep | null => NEXT_STEPS.find(step => !isTicked(ticks, step.key)) ?? null;
/** One line for a board card, e.g. "Step 3 of 6 · Credit check". Null until every applicant has completed the fact find. */
export function nextStepLine(find: Pick<FactFindRow, 'next_steps' | 'fact_find_applicants'> | null | undefined): string | null {
  if (!find?.fact_find_applicants.length || !find.fact_find_applicants.every(applicant => applicant.signed_at)) return null;
  const step = currentStep(find.next_steps);
  return step ? `Step ${step.number} of ${NEXT_STEPS.length} · ${step.short}` : `All ${NEXT_STEPS.length} steps done`;
}
/** The Summary line uses the same step rule as the board, with a clear waiting state before completion. */
export const onboardingStatusLine = (find: Parameters<typeof nextStepLine>[0]) => nextStepLine(find) ?? ONBOARDING_WAITING;
/** Steps are done in order: a step can be ticked only when every earlier one is. Returns why not, or null. */
export function tickBlocked(ticks: Ticks, key: NextStepKey): string | null {
  const step = NEXT_STEPS.find(s => s.key === key)!; const earlier = NEXT_STEPS.find(s => s.number < step.number && !isTicked(ticks, s.key));
  return earlier ? `Finish step ${earlier.number} first: ${earlier.label}.` : null;
}
/** A step can be unticked only while no later step is ticked. Returns why not, or null. */
export function untickBlocked(ticks: Ticks, key: NextStepKey): string | null {
  const step = NEXT_STEPS.find(s => s.key === key)!; const later = NEXT_STEPS.find(s => s.number > step.number && isTicked(ticks, s.key));
  return later ? `Untick step ${later.number} first: ${later.label}.` : null;
}
/** The ticks as they read straight after one change, mirroring the database function (sample mode uses this on screen only). */
export function applyTick(ticks: Ticks, key: NextStepKey, done: boolean, byName: string, at = new Date().toISOString()): Record<string, StepTick> {
  const next = { ...(ticks ?? {}) };
  if (done) next[key] = { at, by_name: byName };
  else { delete next[key]; if (key === 'mycrm_pack' && OLD_HALVES.every(half => has(next, half))) for (const half of OLD_HALVES) delete next[half]; }
  return next;
}
export const TICK_NOTE = 'Ticking a step only records who did it and when. It never emails, texts or sends anything to the client.';
