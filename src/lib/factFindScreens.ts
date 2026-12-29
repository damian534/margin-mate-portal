import { jointProblems, stepIssues, sydneyToday, type FactFindAnswers } from '../../supabase/functions/_shared/factFindAnswers';
import { consentProblems } from '../../supabase/functions/_shared/factFindRules';

/** Something the client still has to do; `field` is the control to highlight and scroll to. */
export type Problem = { field?: string; text: string };
/** The saved step each screen belongs to. Several screens can share a step: "About you" and "Is anyone applying with you?" are both step 1. */
export const SCREEN_STEP: Record<string, number> = { privacy: 0, about: 1, joint: 1, address: 2, employment: 3, dependants: 4, p_about: 4, p_address: 4, p_employment: 4, p_dependants: 4, position: 5, review: 6 };

type Context = { today?: string; /** First name used in the position messages when there are co-applicants. */ name?: string; consented?: boolean; hasPartner?: boolean };
/**
 * What Continue checks on one screen: only questions that screen shows.
 * The whole step, including the co-applicant question, is still checked at Submit and by the service.
 */
export function screenProblems(screen: string, a: FactFindAnswers, { today = sydneyToday(), name, consented = false, hasPartner = false }: Context = {}): Problem[] {
  if (screen === 'privacy') return consented ? [] : consentProblems(a);
  if (screen === 'joint') return [...jointProblems(a).map(text => ({ field: 'joint', text })), ...(a.joint && a.joint !== 'none' && !hasPartner ? [{ field: 'co-name', text: 'Add their details and create their link.' }] : [])];
  if (screen.startsWith('p_')) return []; // a partner's details are checked when that person reviews them
  // `primary` is left out on purpose: it adds the co-applicant question, which has its own screen after "About you".
  return stepIssues(SCREEN_STEP[screen], a, today, { name });
}

/** Where the main button leads. Editing "About you" from Review stops at the co-applicant question first when it was never answered, as no Edit button leads to it. */
export function nextScreen(screens: string[], screen: string, backToReview: boolean, a: FactFindAnswers) {
  const following = screens[screens.indexOf(screen) + 1];
  if (!backToReview || screen === 'privacy') return following;
  return screen === 'about' && following === 'joint' && jointProblems(a).length ? 'joint' : 'review';
}
