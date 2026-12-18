// The internal "Next steps" checklist staff follow once a client has completed their fact find. Pure: the wording,
// the order and what may be ticked. Ticking a step is a record of who did it and when — it never sends anything.
// The database function fact_find_next_step enforces the same order.
import { NEXT_STEP_KEYS, NEXT_STEP_LABEL, type StepTick } from './factFindBroker';

export type NextStepKey = typeof NEXT_STEP_KEYS[number];
export interface NextStep { key: NextStepKey; number: number; label: string; /** What to do, in plain words. */ todo: string; /** When the step may be ticked. */ done: string; /** The button that opens the tool for this step. */ action: string }
export const NEXT_STEPS: NextStep[] = [
  { key: 'review', number: 1, label: NEXT_STEP_LABEL.review, action: 'Go to the answers',
    todo: 'Read every applicant’s answers on this page: personal details, three years of addresses and jobs, income, dependants, assets and debts. Write down anything missing or unclear for the broker.',
    done: 'Done when you have read all of the answers for every applicant.' },
  { key: 'mycrm', number: 2, label: NEXT_STEP_LABEL.mycrm, action: 'Download answers (PDF)',
    todo: 'Download the answers PDF for each applicant, then upload it to this client’s file in MyCRM (or enter the details there).',
    done: 'Done when the fact find is saved against this client in MyCRM.' },
  { key: 'hello_pack', number: 3, label: NEXT_STEP_LABEL.hello_pack, action: 'Open email to client',
    todo: 'Send the client the Hello Pack, which explains the next steps and that a document request is coming. Connect does not store the Hello Pack: send it the way your team normally does, or write it with the email button here. Nothing goes until you check the client’s name and email address and press Confirm send.',
    done: 'Done when the Hello Pack has been sent to the client.' },
  { key: 'select_documents', number: 4, label: NEXT_STEP_LABEL.select_documents, action: 'Open Request documents',
    todo: 'Open Request documents. Tick the documents this client needs and set the year on income statement, tax return, NOA and BAS items. Pressing Request documents saves the list only — it does not email the client.',
    done: 'Done when the request is confirmed and this fact find shows “Documents requested”.' },
  { key: 'send_request', number: 5, label: NEXT_STEP_LABEL.send_request, action: 'Open document request email',
    todo: 'Send the document request email. Before it goes you see the client’s name, their email address and the exact list of documents; it is sent only when you press Confirm send.',
    done: 'Done when the document request email has been sent to the client.' },
];
export type Ticks = Record<string, StepTick> | null | undefined;
export const isTicked = (ticks: Ticks, key: string) => !!ticks && Object.prototype.hasOwnProperty.call(ticks, key);
/** The first step not yet ticked, or null when all five are done. */
export const currentStep = (ticks: Ticks): NextStep | null => NEXT_STEPS.find(step => !isTicked(ticks, step.key)) ?? null;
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
  if (done) next[key] = { at, by_name: byName }; else delete next[key];
  return next;
}
export const TICK_NOTE = 'Ticking a step only records who did it and when. It never emails, texts or sends anything to the client.';
